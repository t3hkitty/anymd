"""On-demand native job runner for AnyMD (1 GB VPS / Local PC).

Supports allowlisted native subprocesses with zero Docker and zero persistent daemon bloat:
- rclone
- pandoc
- libreoffice (falls back to soffice)
- rnote-cli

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
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any

ALLOWED_TOOLS = ("rclone", "pandoc", "libreoffice", "rnote-cli")
DEFAULT_LOG_PATH = Path(os.environ.get("ANYMD_RUNNER_LOG", ".anymd/runner_jobs.jsonl"))


def _resolve_tool_binary(tool: str) -> str | None:
    if tool == "libreoffice":
        return shutil.which("libreoffice") or shutil.which("soffice")
    return shutil.which(tool)


def probe_capabilities() -> dict[str, Any]:
    """Check availability of allowlisted native tools on PATH."""
    tools: dict[str, dict[str, Any]] = {}
    for tool in ALLOWED_TOOLS:
        bin_path = _resolve_tool_binary(tool)
        tools[tool] = {
            "available": bin_path is not None,
            "path": bin_path,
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


def build_safe_argv(tool: str, args: list[str]) -> list[str]:
    if tool not in ALLOWED_TOOLS:
        raise ValueError(f"Unsupported tool {tool!r}. Allowed: {', '.join(ALLOWED_TOOLS)}")
    safe_args = _validate_args(args)
    bin_path = _resolve_tool_binary(tool) or tool
    return [bin_path, *safe_args]


def run_job(
    tool: str,
    args: list[str],
    output_path: str | None = None,
    cwd: str | None = None,
    timeout_s: int = 120,
    log_path: Path = DEFAULT_LOG_PATH,
) -> dict[str, Any]:
    """Execute one allowlisted native subprocess on demand and log the outcome."""
    job_id = f"job-{uuid.uuid4().hex[:10]}"
    started_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    if tool not in ALLOWED_TOOLS:
        raise ValueError(f"Unsupported tool {tool!r}. Allowed: {', '.join(ALLOWED_TOOLS)}")

    safe_args = _validate_args(args)
    bin_path = _resolve_tool_binary(tool)
    bak_path: str | None = None

    if output_path:
        out_p = Path(output_path)
        if ".." in out_p.parts:
            raise ValueError(f"Path traversal rejected in output_path: {output_path!r}")
        bak_path = _snapshot_bak_atomic(out_p)

    if bin_path is None:
        record: dict[str, Any] = {
            "id": job_id,
            "tool": tool,
            "args": safe_args,
            "status": "tool_missing",
            "returncode": 127,
            "stdout": "",
            "stderr": f"Native binary {tool!r} is not installed on PATH.",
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
            "tool": tool,
            "args": safe_args,
            "status": "ok" if proc.returncode == 0 else "error",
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
            "tool": tool,
            "args": safe_args,
            "status": "timeout",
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
    parser.add_argument("--tool", choices=ALLOWED_TOOLS, help="Allowlisted tool to execute live")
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
