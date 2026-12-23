"""Unit tests for Python atomic .bak snapshots and on-demand Runner Queue."""

import tempfile
import unittest
from pathlib import Path

from scripts.runner_queue import (
    ALLOWED_TOOLS,
    build_safe_argv,
    list_jobs,
    probe_capabilities,
    run_job,
)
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

    def test_runner_capabilities_and_guards(self) -> None:
        caps = probe_capabilities()
        self.assertEqual(set(caps["tools"].keys()), set(ALLOWED_TOOLS))

        argv = build_safe_argv("pandoc", ["input.md", "-o", "output.docx"])
        self.assertEqual(argv[1:], ["input.md", "-o", "output.docx"])

        with self.assertRaises(ValueError):
            build_safe_argv("docker", ["ps"])

        with self.assertRaises(ValueError):
            build_safe_argv("rclone", ["sync", "a", "b", "--dry-run"])

        with self.assertRaises(ValueError):
            build_safe_argv("pandoc", ["../secret.md", "-o", "out.pdf"])

    def test_runner_job_snapshots_existing_output_and_logs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_file = Path(tmp) / "book.docx"
            out_file.write_text("old-content", encoding="utf-8")
            log_file = Path(tmp) / "jobs.jsonl"

            res = run_job(
                tool="rnote-cli",
                args=["export", "doc", "sketch.rnote"],
                output_path=str(out_file),
                log_path=log_file,
            )
            self.assertIn(res["status"], ("tool_missing", "ok", "error"))
            bak = out_file.with_name("book.docx.bak")
            self.assertTrue(bak.exists())
            self.assertEqual(bak.read_text(encoding="utf-8"), "old-content")

            jobs = list_jobs(log_path=log_file)
            self.assertEqual(len(jobs), 1)
            self.assertEqual(jobs[0]["id"], res["id"])


if __name__ == "__main__":
    unittest.main()
