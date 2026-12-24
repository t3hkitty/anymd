"""On-demand native job runner for AnyMD (1 GB VPS / Local PC).

Supports allowlisted native subprocesses with zero Docker and zero persistent daemon bloat:
- rclone / rclone.exe
- pandoc / pandoc.exe
- libreoffice / soffice / soffice.exe (with Windows Program Files fallback)
- rnote-cli (gracefully skipped/unavailable on native Windows)

Enforces:
- shell=False strict argv execution
- no --dry-run flags
- path traversal rejection
- atomic .bak snapshot before overwriting any target output file
- append-only flat-file JSONL job log
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any

ALLOWED_TOOLS = ("rclone", "pandoc", "libreoffice", "rnote-cli")
TOOL_ALIASES: dict[str, str] = {
    "libreoffice": "libreoffice",
    "libreoffice.exe": "libreoffice",
    "soffice": "libreoffice",
    "soffice.exe": "libreoffice",
    "pandoc": "pandoc",
    "pandoc.exe": "pandoc",
    "rclone": "rclone",
    "rclone.exe": "rclone",
    "rnote-cli": "rnote-cli",
    "rnote-cli.exe": "rnote-cli",
}
WINDOWS_SOFFICE_FALLBACK_PATHS = (
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
)
WINDOWS_RNOTE_UNAVAILABLE_NOTE = (
    "rnote-cli is unavailable on native Windows (skipped; optional workaround: "
    "install Rnote inside WSL2 via Flatpak)."
)
DEFAULT_LOG_PATH = Path(os.environ.get("ANYMD_RUNNER_LOG", ".anymd/runner_jobs.jsonl"))


def normalize_tool_name(tool: str) -> str:
    """Normalize tool aliases (e.g. soffice.exe -> libreoffice) and validate allowlist."""
    key = str(tool).strip().lower()
    if key not in TOOL_ALIASES:
        raise ValueError(
            f"Unsupported tool {tool!r}. Allowed: {', '.join(ALLOWED_TOOLS)} "
            f"(aliases: {', '.join(sorted(TOOL_ALIASES))})"
        )
    return TOOL_ALIASES[key]


def _windows_soffice_candidates() -> list[str]:
    candidates: list[str] = list(WINDOWS_SOFFICE_FALLBACK_PATHS)
    for env_key in ("PROGRAMFILES", "PROGRAMFILES(X86)"):
        base = os.environ.get(env_key)
        if base:
            candidates.append(str(Path(base) / "LibreOffice" / "program" / "soffice.exe"))
    # Preserve order while deduplicating
    seen: set[str] = set()
    unique: list[str] = []
    for path_str in candidates:
        norm = path_str.lower()
        if norm not in seen:
            seen.add(norm)
            unique.append(path_str)
    return unique


def _resolve_tool_binary(tool: str, *, platform: str | None = None) -> str | None:
    canonical = normalize_tool_name(tool)
    is_win = (platform or sys.platform).lower().startswith("win")

    if canonical == "libreoffice":
        names = (
            ("soffice.exe", "soffice", "libreoffice.exe", "libreoffice")
            if is_win
            else ("libreoffice", "soffice", "soffice.exe")
        )
        for name in names:
            found = shutil.which(name)
            if found:
                return found
        if is_win:
            for candidate in _windows_soffice_candidates():
                if os.path.isfile(candidate):
                    return candidate
        return None

    if canonical == "rnote-cli":
        if is_win:
            return shutil.which("rnote-cli.exe") or shutil.which("rnote-cli")
        return shutil.which("rnote-cli")

    # pandoc / rclone
    names = (f"{canonical}.exe", canonical) if is_win else (canonical, f"{canonical}.exe")
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return None


def probe_capabilities(*, platform: str | None = None) -> dict[str, Any]:
    """Check availability of allowlisted native tools on PATH (and Windows fallbacks)."""
    is_win = (platform or sys.platform).lower().startswith("win")
    tools: dict[str, dict[str, Any]] = {}
    for tool in ALLOWED_TOOLS:
        bin_path = _resolve_tool_binary(tool, platform=platform)
        available = bin_path is not None
        note = (
            WINDOWS_RNOTE_UNAVAILABLE_NOTE
            if (not available and tool == "rnote-cli" and is_win)
            else None
        )
        tools[tool] = {
            "available": available,
            "path": bin_path,
            "status": "available" if available else "unavailable",
            "note": note,
        }
    return {"tools": tools, "checked_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}


def _validate_args(args: list[str]) -> list[str]:
    cleaned: list[str] = []
    for raw in args:
        arg = str(raw)
        if arg == "--dry-run":
            raise ValueError("Dry-run flags are forbidden; execute live only.")
        parts = arg.replace("\\", "/").split("/")
        if ".." in parts:
            raise ValueError(f"Path traversal rejected in runner argument: {arg!r}")
        cleaned.append(arg)
    return cleaned


def _snapshot_bak_atomic(target: Path) -> str | None:
    if not target.exists() or not target.is_file():
        return None
    target.parent.mkdir(parents=True, exist_ok=True)
    bak_path = target.with_name(f"{target.name}.bak")
    fd, tmp_name = tempfile.mkstemp(dir=target.parent, prefix=".tmp-runner-bak-")
    try:
        with open(target, "rb") as src_f, os.fdopen(fd, "wb") as dst_f:
            shutil.copyfileobj(src_f, dst_f)
        os.replace(tmp_name, bak_path)
        return str(bak_path)
    except Exception:
        if os.path.exists(tmp_name):
            os.remove(tmp_name)
        raise


def _append_job_record(record: dict[str, Any], log_path: Path = DEFAULT_LOG_PATH) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    existing = ""
    if log_path.exists():
        existing = log_path.read_text(encoding="utf-8")
        _snapshot_bak_atomic(log_path)
    next_text = f"{existing}{json.dumps(record)}\n"
    fd, tmp_name = tempfile.mkstemp(dir=log_path.parent, prefix=".tmp-runner-log-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(next_text)
        os.replace(tmp_name, log_path)
    except Exception:
        if os.path.exists(tmp_name):
            os.remove(tmp_name)
        raise


def list_jobs(limit: int = 50, log_path: Path = DEFAULT_LOG_PATH) -> list[dict[str, Any]]:
    if not log_path.exists():
        return []
    lines = [ln.strip() for ln in log_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    parsed: list[dict[str, Any]] = []
    for ln in lines[-max(1, limit):]:
        try:
            parsed.append(json.loads(ln))
        except json.JSONDecodeError:
            continue
    return list(reversed(parsed))


def build_safe_argv(tool: str, args: list[str], *, platform: str | None = None) -> list[str]:
    canonical = normalize_tool_name(tool)
    safe_args = _validate_args(args)
    bin_path = _resolve_tool_binary(canonical, platform=platform) or canonical
    return [bin_path, *safe_args]


def run_job(
    tool: str,
    args: list[str],
    output_path: str | None = None,
    cwd: str | None = None,
    timeout_s: int = 120,
    log_path: Path = DEFAULT_LOG_PATH,
    *,
    platform: str | None = None,
) -> dict[str, Any]:
    """Execute one allowlisted native subprocess on demand and log the outcome."""
    job_id = f"job-{uuid.uuid4().hex[:10]}"
    started_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    canonical = normalize_tool_name(tool)
    is_win = (platform or sys.platform).lower().startswith("win")
    safe_args = _validate_args(args)
    bin_path = _resolve_tool_binary(canonical, platform=platform)
    bak_path: str | None = None

    if output_path:
        out_p = Path(output_path)
        if ".." in out_p.parts:
            raise ValueError(f"Path traversal rejected in output_path: {output_path!r}")
        bak_path = _snapshot_bak_atomic(out_p)

    if bin_path is None:
        if canonical == "rnote-cli" and is_win:
            record: dict[str, Any] = {
                "id": job_id,
                "tool": canonical,
                "args": safe_args,
                "status": "skipped",
                "availability": "unavailable",
                "skipped": True,
                "returncode": 0,
                "stdout": "",
                "stderr": (
                    "rnote-cli is unavailable on native Windows; job skipped "
                    "(optional workaround: install Rnote inside WSL2 via Flatpak)."
                ),
                "output_path": output_path,
                "bak_path": bak_path,
                "started_at": started_at,
                "duration_ms": 0,
            }
        else:
            record = {
                "id": job_id,
                "tool": canonical,
                "args": safe_args,
                "status": "unavailable",
                "availability": "unavailable",
                "skipped": False,
                "returncode": 127,
                "stdout": "",
                "stderr": f"Native binary {canonical!r} is unavailable (not found on PATH).",
                "output_path": output_path,
                "bak_path": bak_path,
                "started_at": started_at,
                "duration_ms": 0,
            }
        _append_job_record(record, log_path)
        return record

    t0 = time.monotonic()
    try:
        proc = subprocess.run(
            [bin_path, *safe_args],
            cwd=cwd or None,
            shell=False,
            capture_output=True,
            text=True,
            timeout=max(1, min(600, timeout_s)),
            check=False,
        )
        duration_ms = int((time.monotonic() - t0) * 1000)
        record = {
            "id": job_id,
            "tool": canonical,
            "binary": bin_path,
            "args": safe_args,
            "status": "ok" if proc.returncode == 0 else "error",
            "availability": "available",
            "skipped": False,
            "returncode": proc.returncode,
            "stdout": (proc.stdout or "")[-4000:],
            "stderr": (proc.stderr or "")[-4000:],
            "output_path": output_path,
            "bak_path": bak_path,
            "started_at": started_at,
            "duration_ms": duration_ms,
        }
    except subprocess.TimeoutExpired:
        duration_ms = int((time.monotonic() - t0) * 1000)
        record = {
            "id": job_id,
            "tool": canonical,
            "binary": bin_path,
            "args": safe_args,
            "status": "timeout",
            "availability": "available",
            "skipped": False,
            "returncode": 124,
            "stdout": "",
            "stderr": f"Timed out after {timeout_s}s.",
            "output_path": output_path,
            "bak_path": bak_path,
            "started_at": started_at,
            "duration_ms": duration_ms,
        }

    _append_job_record(record, log_path)
    return record


def main() -> int:
    parser = argparse.ArgumentParser(description="AnyMD on-demand native job runner")
    parser.add_argument("--capabilities", action="store_true", help="Print installed tool status as JSON")
    parser.add_argument("--list-jobs", action="store_true", help="Print recent runner jobs as JSON")
    parser.add_argument(
        "--tool",
        choices=sorted(TOOL_ALIASES.keys()),
        help="Allowlisted tool or alias to execute live",
    )
    parser.add_argument("--output", help="Optional target output path (snapshotted to .bak before run)")
    parser.add_argument("--timeout", type=int, default=120, help="Subprocess timeout in seconds")
    parser.add_argument("args", nargs="*", help="Arguments passed directly to the native tool (use -- before flags)")
    ns = parser.parse_args()

    if ns.capabilities:
        print(json.dumps(probe_capabilities(), indent=2))
        return 0
    if ns.list_jobs:
        print(json.dumps({"jobs": list_jobs()}, indent=2))
        return 0
    if ns.tool:
        result = run_job(ns.tool, ns.args, output_path=ns.output, timeout_s=ns.timeout)
        print(json.dumps(result, indent=2))
        return 0 if result["returncode"] == 0 else 1

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
