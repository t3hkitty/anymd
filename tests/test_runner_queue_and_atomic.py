"""Unit tests for Python atomic .bak snapshots and on-demand Runner Queue."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.runner_queue import (
    ALLOWED_TOOLS,
    WINDOWS_SOFFICE_FALLBACK_PATHS,
    build_safe_argv,
    list_jobs,
    normalize_tool_name,
    probe_capabilities,
    run_job,
)
from src.core import sidecar_engine
from src.core.sidecar_engine import SidecarEngine


class TestRunnerQueueAndAtomic(unittest.TestCase):
    def test_sidecar_engine_atomic_write_creates_bak_snapshot(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            engine = SidecarEngine(vault_root=tmp, mode="side-by-side")
            target = Path(tmp) / "note.yaml"
            engine.atomic_write_yaml(target, {"title": "v1"})
            self.assertTrue(target.exists())
            bak = target.with_name("note.yaml.bak")
            self.assertFalse(bak.exists())

            engine.atomic_write_yaml(target, {"title": "v2"})
            self.assertTrue(bak.exists())
            self.assertIn("v1", bak.read_text(encoding="utf-8"))
            self.assertIn("v2", target.read_text(encoding="utf-8"))

            loaded = engine.read_yaml(target)
            self.assertEqual(loaded, {"title": "v2"})

            sample = Path(tmp) / "blob.txt"
            sample.write_text("hello-hash", encoding="utf-8")
            digest = engine.compute_xxhash(sample)
            self.assertEqual(len(digest), 16)
            int(digest, 16)

    def test_sidecar_engine_uses_installed_pyyaml_and_xxhash(self) -> None:
        if sidecar_engine.yaml is not None:
            self.assertIn(
                sidecar_engine.YAML_LOADER.__name__,
                ("CSafeLoader", "SafeLoader"),
            )
            self.assertIn(
                sidecar_engine.YAML_DUMPER.__name__,
                ("CSafeDumper", "SafeDumper"),
            )
        if sidecar_engine.xxhash is not None:
            with tempfile.TemporaryDirectory() as tmp:
                sample = Path(tmp) / "data.bin"
                sample.write_bytes(b"anymd")
                expected = sidecar_engine.xxhash.xxh64(b"anymd").hexdigest()
                self.assertEqual(SidecarEngine(vault_root=tmp).compute_xxhash(sample), expected)

    def test_runner_capabilities_and_guards(self) -> None:
        caps = probe_capabilities()
        self.assertEqual(set(caps["tools"].keys()), set(ALLOWED_TOOLS))
        for info in caps["tools"].values():
            self.assertIn(info["status"], ("available", "unavailable"))

        argv = build_safe_argv("pandoc", ["input.md", "-o", "output.docx"])
        self.assertEqual(argv[1:], ["input.md", "-o", "output.docx"])

        self.assertEqual(normalize_tool_name("soffice.exe"), "libreoffice")
        self.assertEqual(normalize_tool_name("SOFFICE"), "libreoffice")
        self.assertEqual(normalize_tool_name("pandoc.exe"), "pandoc")
        self.assertEqual(normalize_tool_name("rclone.exe"), "rclone")

        with self.assertRaises(ValueError):
            build_safe_argv("docker", ["ps"])

        with self.assertRaises(ValueError):
            build_safe_argv("rclone", ["sync", "a", "b", "--dry-run"])

        with self.assertRaises(ValueError):
            build_safe_argv("pandoc", ["../secret.md", "-o", "out.pdf"])

    def test_windows_soffice_path_and_fallback_resolution(self) -> None:
        win_soffice_on_path = r"C:\Tools\LibreOffice\soffice.exe"
        with patch("scripts.runner_queue.shutil.which") as mock_which:
            mock_which.side_effect = lambda name: (
                win_soffice_on_path if name == "soffice.exe" else None
            )
            argv = build_safe_argv("libreoffice", ["--headless", "--version"], platform="win32")
            self.assertEqual(argv[0], win_soffice_on_path)

            argv_alias = build_safe_argv("soffice.exe", ["--headless", "--version"], platform="win32")
            self.assertEqual(argv_alias[0], win_soffice_on_path)

        fallback = WINDOWS_SOFFICE_FALLBACK_PATHS[0]
        with (
            patch("scripts.runner_queue.shutil.which", return_value=None),
            patch("scripts.runner_queue.os.path.isfile") as mock_isfile,
        ):
            mock_isfile.side_effect = lambda p: p == fallback
            caps = probe_capabilities(platform="win32")
            self.assertTrue(caps["tools"]["libreoffice"]["available"])
            self.assertEqual(caps["tools"]["libreoffice"]["status"], "available")
            self.assertEqual(caps["tools"]["libreoffice"]["path"], fallback)

    def test_rnote_cli_missing_statuses_on_windows_and_linux(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            log_file = Path(tmp) / "jobs.jsonl"
            with patch("scripts.runner_queue.shutil.which", return_value=None):
                win_caps = probe_capabilities(platform="win32")
                self.assertFalse(win_caps["tools"]["rnote-cli"]["available"])
                self.assertEqual(win_caps["tools"]["rnote-cli"]["status"], "unavailable")
                self.assertIn("WSL2", win_caps["tools"]["rnote-cli"]["note"] or "")

                win_res = run_job(
                    tool="rnote-cli",
                    args=["export", "doc", "sketch.rnote"],
                    log_path=log_file,
                    platform="win32",
                )
                self.assertEqual(win_res["status"], "skipped")
                self.assertEqual(win_res["availability"], "unavailable")
                self.assertTrue(win_res["skipped"])
                self.assertEqual(win_res["returncode"], 0)
                self.assertIn("native Windows", win_res["stderr"])

                linux_res = run_job(
                    tool="rnote-cli",
                    args=["export", "doc", "sketch.rnote"],
                    log_path=log_file,
                    platform="linux",
                )
                self.assertEqual(linux_res["status"], "unavailable")
                self.assertEqual(linux_res["availability"], "unavailable")
                self.assertFalse(linux_res["skipped"])
                self.assertEqual(linux_res["returncode"], 127)

    def test_runner_job_snapshots_existing_output_and_logs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_file = Path(tmp) / "book.docx"
            out_file.write_text("old-content", encoding="utf-8")
            log_file = Path(tmp) / "jobs.jsonl"

            with patch("scripts.runner_queue.shutil.which", return_value=None):
                res = run_job(
                    tool="rnote-cli",
                    args=["export", "doc", "sketch.rnote"],
                    output_path=str(out_file),
                    log_path=log_file,
                    platform="linux",
                )
            self.assertEqual(res["status"], "unavailable")
            bak = out_file.with_name("book.docx.bak")
            self.assertTrue(bak.exists())
            self.assertEqual(bak.read_text(encoding="utf-8"), "old-content")

            jobs = list_jobs(log_path=log_file)
            self.assertEqual(len(jobs), 1)
            self.assertEqual(jobs[0]["id"], res["id"])


if __name__ == "__main__":
    unittest.main()
