"""
AnyMD High-Performance Python Sidecar & Sharded Index Engine (`sidecar_engine.py`)
Uses os.scandir, C-backed PyYAML (CSafeLoader/CSafeDumper), xxhash, and atomic os.replace.
"""

import hashlib
import json
import os
import shutil
import tempfile
from pathlib import Path
from typing import Any

try:
    import xxhash
except ImportError:
    xxhash = None  # type: ignore[assignment]

try:
    import yaml
    # Use C-backed CSafeLoader / CSafeDumper if available for maximum speed
    YAML_LOADER = getattr(yaml, 'CSafeLoader', yaml.SafeLoader)
    YAML_DUMPER = getattr(yaml, 'CSafeDumper', yaml.SafeDumper)
except ImportError:
    yaml = None  # type: ignore[assignment]
    YAML_LOADER = None
    YAML_DUMPER = None


def _fallback_dump_yaml(data: dict[str, Any]) -> str:
    lines: list[str] = []
    for k, v in data.items():
        lines.append(f"{k}: {json.dumps(v)}")
    return "\n".join(lines) + "\n"


def _fallback_load_yaml(text: str) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or ':' not in line:
            continue
        k, v = line.split(':', 1)
        val = v.strip()
        try:
            out[k.strip()] = json.loads(val)
        except json.JSONDecodeError:
            out[k.strip()] = val
    return out


class SidecarEngine:
    def __init__(self, vault_root: str = "./sandbox_vault", mode: str = "anymd-subfolder"):
        self.vault_root = Path(vault_root)
        self.mode = mode # 'side-by-side' or 'anymd-subfolder'

    def compute_xxhash(self, file_path: Path) -> str:
        """Compute fast xxhash64 (or blake2b fallback) for file drift detection"""
        h = xxhash.xxh64() if xxhash is not None else hashlib.blake2b(digest_size=8)
        try:
            with open(file_path, "rb") as f:
                while chunk := f.read(8192):
                    h.update(chunk)
            return h.hexdigest()
        except OSError:
            return "error-hash"

    def get_sidecar_path(self, target_file: Path) -> Path:
        """Determine sidecar path based on placement mode"""
        if self.mode == 'side-by-side':
            return target_file.with_suffix(target_file.suffix + '.md')
        else:
            anymd_dir = target_file.parent / '.anymd'
            return anymd_dir / f"{target_file.name}.md"

    def atomic_write_yaml(self, file_path: Path, data: dict[str, Any]) -> None:
        """Atomic write with .bak snapshot + tempfile + os.replace to prevent cloud sync corruption"""
        file_path.parent.mkdir(parents=True, exist_ok=True)
        if file_path.exists():
            bak_path = file_path.with_name(f"{file_path.name}.bak")
            bak_fd, bak_tmp = tempfile.mkstemp(dir=file_path.parent, prefix=".tmp-anymd-bak-")
            try:
                with open(file_path, 'rb') as src_f, os.fdopen(bak_fd, 'wb') as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
                os.replace(bak_tmp, bak_path)
            except Exception:
                if os.path.exists(bak_tmp):
                    os.remove(bak_tmp)
                raise

        fd, tmp_path = tempfile.mkstemp(dir=file_path.parent, prefix=".tmp-anymd-")
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                if yaml is not None:
                    yaml.dump(data, f, Dumper=YAML_DUMPER, default_flow_style=False)
                else:
                    f.write(_fallback_dump_yaml(data))
            os.replace(tmp_path, file_path)
        except Exception:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            raise

    def read_yaml(self, file_path: Path) -> dict[str, Any] | None:
        """Read YAML sidecar with C-backed loader (or stdlib fallback)"""
        if not file_path.exists():
            return None
        try:
            parse_errors: tuple[type[BaseException], ...] = (
                (OSError, ValueError, yaml.YAMLError) if yaml is not None else (OSError, ValueError)
            )
            with open(file_path, 'r', encoding='utf-8') as f:
                if yaml is not None:
                    return yaml.load(f, Loader=YAML_LOADER)
                return _fallback_load_yaml(f.read())
        except parse_errors:
            return None

    def scan_and_index_directory(self, dir_path: Path | None = None) -> list[dict[str, Any]]:
        """High-performance directory scanner using os.scandir"""
        target_dir = dir_path or self.vault_root
        results = []

        if not target_dir.exists():
            return results

        # Non-recursive or recursive scan using os.scandir
        with os.scandir(target_dir) as it:
            for entry in it:
                if entry.name.startswith('.'):
                    continue # Skip hidden folders like .anymd during raw file scan
                if entry.is_file():
                    p = Path(entry.path)
                    file_hash = self.compute_xxhash(p)
                    stat = entry.stat()
                    record = {
                        "path": str(p.relative_to(self.vault_root)),
                        "size": stat.st_size,
                        "mtime": stat.st_mtime,
                        "xxhash": file_hash
                    }
                    results.append(record)
                elif entry.is_dir():
                    results.extend(self.scan_and_index_directory(Path(entry.path)))

        return results
