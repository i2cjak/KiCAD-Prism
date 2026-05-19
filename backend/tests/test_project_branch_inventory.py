from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services import project_import_service  # noqa: E402


class FakeWorkspace:
    def __init__(self, repo_path: Path) -> None:
        self.repo_id = "repo_1"
        self.repo_name = "Hardware"
        self.repo_path = str(repo_path)
        self.repo_import_type = "single"
        self.folders: dict[str, dict[str, Any]] = {}
        self.projects: dict[str, dict[str, Any]] = {
            "prj_root": self._row("prj_root", "Root", "."),
        }

    def _row(self, project_id: str, name: str, relative_path: str) -> dict[str, Any]:
        project_path = self.repo_path if relative_path == "." else os.path.join(self.repo_path, relative_path)
        return {
            "id": project_id,
            "repo_id": self.repo_id,
            "name": name,
            "display_name": None,
            "description": f"Project {name}",
            "relative_path": relative_path,
            "path": project_path,
            "parent_repo_path": self.repo_path,
            "parent_repo": self.repo_name,
            "import_type": self.repo_import_type,
            "folder_id": None,
            "schematic_rel": None,
            "pcb_rel": None,
        }

    def get_project_by_id(self, project_id: str) -> dict[str, Any] | None:
        return self.projects.get(project_id)

    def get_projects_by_repo(self, repo_id: str) -> list[dict[str, Any]]:
        if repo_id != self.repo_id:
            return []
        return list(self.projects.values())

    def register_project(self, **kwargs: Any) -> str:
        project_id = f"prj_{len(self.projects) + 1}"
        self.projects[project_id] = self._row(project_id, kwargs["name"], kwargs["relative_path"])
        self.projects[project_id]["description"] = kwargs.get("description", "")
        self.projects[project_id]["folder_id"] = kwargs.get("folder_id")
        return project_id

    def get_or_create_folder(self, name: str, parent_id: str | None = None, **_kwargs: Any) -> dict[str, Any]:
        for folder in self.folders.values():
            if folder["name"].lower() == name.lower() and folder["parent_id"] == parent_id:
                return {**folder, "created": False}
        folder_id = f"fld_{len(self.folders) + 1}"
        folder = {"id": folder_id, "name": name, "parent_id": parent_id}
        self.folders[folder_id] = folder
        return {**folder, "created": True}

    def move_project_to_folder(self, project_id: str, folder_id: str | None) -> bool:
        if project_id not in self.projects:
            return False
        self.projects[project_id]["folder_id"] = folder_id
        return True

    def update_repository_import_type(self, repo_id: str, import_type: str) -> bool:
        if repo_id != self.repo_id:
            return False
        self.repo_import_type = import_type
        for project in self.projects.values():
            project["import_type"] = import_type
        return True

    def update_project(self, project_id: str, **kwargs: Any) -> bool:
        if project_id not in self.projects:
            return False
        self.projects[project_id].update(kwargs)
        return True


class ProjectBranchInventoryTests(unittest.TestCase):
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

    def _make_repo_with_branch_only_project(self, root: Path) -> Path:
        repo = root / "repo"
        repo.mkdir()
        self._git(repo, "init")
        self._git(repo, "config", "user.email", "tests@example.com")
        self._git(repo, "config", "user.name", "Tests")
        self._git(repo, "branch", "-M", "main")
        (repo / "root.kicad_pro").write_text("", encoding="utf-8")
        self._git(repo, "add", "root.kicad_pro")
        self._git(repo, "commit", "-m", "root project")
        self._git(repo, "checkout", "-b", "feature/extra-board")
        extra = repo / "extra"
        extra.mkdir()
        (extra / "extra.kicad_pro").write_text("", encoding="utf-8")
        (extra / "extra.kicad_sch").write_text("", encoding="utf-8")
        self._git(repo, "add", "extra")
        self._git(repo, "commit", "-m", "extra project")
        return repo

    def test_inventory_reports_and_registers_projects_added_on_current_branch(self) -> None:
        previous_workspace = project_import_service.workspace
        previous_resolver = project_import_service._resolve_cached_paths  # type: ignore[attr-defined]  # noqa: SLF001
        try:
            with tempfile.TemporaryDirectory() as tmp:
                repo = self._make_repo_with_branch_only_project(Path(tmp))
                fake_workspace = FakeWorkspace(repo)
                project_import_service.workspace = fake_workspace  # type: ignore[assignment]
                project_import_service._resolve_cached_paths = lambda _path: {}  # type: ignore[attr-defined]  # noqa: SLF001

                inventory = project_import_service.discover_repository_project_inventory("prj_root")

                self.assertTrue(inventory["current_project_available"])
                self.assertEqual([p["relative_path"] for p in inventory["new_projects"]], ["extra"])
                self.assertEqual(inventory["missing_projects"], [])

                result = project_import_service.register_discovered_projects("prj_root", ["extra"])

                self.assertEqual(len(result["registered_project_ids"]), 1)
                self.assertEqual(result["new_projects"], [])
                self.assertEqual(fake_workspace.repo_import_type, "multi")
                self.assertEqual(fake_workspace.projects["prj_root"]["folder_id"], "fld_1")
                self.assertEqual(fake_workspace.projects[result["registered_project_ids"][0]]["folder_id"], "fld_1")
        finally:
            project_import_service.workspace = previous_workspace  # type: ignore[assignment]
            project_import_service._resolve_cached_paths = previous_resolver  # type: ignore[attr-defined]  # noqa: SLF001


if __name__ == "__main__":
    unittest.main()
