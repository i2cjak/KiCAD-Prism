from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.git_service import checkout_branch, get_branch_status  # noqa: E402


class GitBranchServiceTests(unittest.TestCase):
    def _git(self, cwd: Path, *args: str) -> str:
        result = subprocess.run(
            ["git", *args],
            cwd=cwd,
            check=True,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        return result.stdout.strip()

    def _make_remote_with_feature_branch(self, root: Path) -> tuple[Path, Path]:
        source = root / "source"
        remote = root / "remote.git"
        clone = root / "clone"

        source.mkdir()
        self._git(source, "init")
        self._git(source, "config", "user.email", "tests@example.com")
        self._git(source, "config", "user.name", "Tests")
        self._git(source, "branch", "-M", "main")
        (source / "board.kicad_pro").write_text("main\n", encoding="utf-8")
        self._git(source, "add", "board.kicad_pro")
        self._git(source, "commit", "-m", "main")
        self._git(source, "checkout", "-b", "feature/branch-picker")
        (source / "board.kicad_pro").write_text("feature\n", encoding="utf-8")
        self._git(source, "commit", "-am", "feature")
        self._git(source, "checkout", "main")

        self._git(root, "init", "--bare", str(remote))
        self._git(source, "remote", "add", "origin", str(remote))
        self._git(source, "push", "-u", "origin", "main")
        self._git(source, "push", "-u", "origin", "feature/branch-picker")
        self._git(remote, "symbolic-ref", "HEAD", "refs/heads/main")

        self._git(root, "clone", str(remote), str(clone))
        return remote, clone

    def test_remote_branch_can_be_listed_and_checked_out(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            _, clone = self._make_remote_with_feature_branch(Path(tmp))

            status = get_branch_status(str(clone), fetch_remote=True)
            names = {branch["name"] for branch in status["branches"]}

            self.assertEqual(status["current_branch"], "main")
            self.assertIn("feature/branch-picker", names)
            self.assertFalse(
                next(branch for branch in status["branches"] if branch["name"] == "feature/branch-picker")["local"]
            )

            result = checkout_branch(str(clone), "feature/branch-picker")

            self.assertTrue(result["switched"])
            self.assertEqual(result["current_branch"], "feature/branch-picker")
            self.assertEqual((clone / "board.kicad_pro").read_text(encoding="utf-8"), "feature\n")

    def test_checkout_refuses_dirty_worktree(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            _, clone = self._make_remote_with_feature_branch(Path(tmp))
            (clone / "scratch.txt").write_text("dirty\n", encoding="utf-8")

            with self.assertRaises(HTTPException) as ctx:
                checkout_branch(str(clone), "feature/branch-picker")

            self.assertEqual(ctx.exception.status_code, 409)


if __name__ == "__main__":
    unittest.main()
