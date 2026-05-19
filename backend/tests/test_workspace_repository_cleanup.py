from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.workspace_service import WorkspaceService  # noqa: E402


class WorkspaceRepositoryCleanupTests(unittest.TestCase):
    def _create_service(self, root: Path) -> WorkspaceService:
        service = WorkspaceService()
        service._db_path = root / "workspace.sqlite3"  # type: ignore[attr-defined]  # noqa: SLF001
        service.initialize()
        return service

    def test_last_project_delete_removes_empty_repository_registration(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            previous_root = os.environ.get("KICAD_PROJECTS_ROOT")
            os.environ["KICAD_PROJECTS_ROOT"] = str(root)
            try:
                clone_path = root / "Repo"
                clone_path.mkdir()
                service = self._create_service(root)

                repo_id = service.register_repository(
                    name="Repo",
                    url="https://example.com/repo.git",
                    clone_path_abs=str(clone_path),
                    import_type="multi",
                )
                first_project = service.register_project(repo_id=repo_id, name="BoardA", relative_path="BoardA")
                second_project = service.register_project(repo_id=repo_id, name="BoardB", relative_path="BoardB")

                first_result = service.delete_project_and_cleanup_repository(first_project)

                self.assertTrue(first_result["deleted"])
                self.assertFalse(first_result["repository_deleted"])
                self.assertIsNotNone(service.get_repository(repo_id))

                second_result = service.delete_project_and_cleanup_repository(second_project)

                self.assertTrue(second_result["deleted"])
                self.assertTrue(second_result["repository_deleted"])
                self.assertIsNone(service.get_repository(repo_id))
            finally:
                if previous_root is None:
                    os.environ.pop("KICAD_PROJECTS_ROOT", None)
                else:
                    os.environ["KICAD_PROJECTS_ROOT"] = previous_root

    def test_empty_repository_can_be_deleted_defensively(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            previous_root = os.environ.get("KICAD_PROJECTS_ROOT")
            os.environ["KICAD_PROJECTS_ROOT"] = str(root)
            try:
                clone_path = root / "Repo"
                clone_path.mkdir()
                service = self._create_service(root)

                repo_id = service.register_repository(
                    name="Repo",
                    url="https://example.com/repo.git",
                    clone_path_abs=str(clone_path),
                    import_type="multi",
                )

                self.assertTrue(service.delete_empty_repository(repo_id))
                self.assertIsNone(service.get_repository(repo_id))
            finally:
                if previous_root is None:
                    os.environ.pop("KICAD_PROJECTS_ROOT", None)
                else:
                    os.environ["KICAD_PROJECTS_ROOT"] = previous_root

    def test_projects_report_current_branch_availability(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            previous_root = os.environ.get("KICAD_PROJECTS_ROOT")
            os.environ["KICAD_PROJECTS_ROOT"] = str(root)
            try:
                clone_path = root / "Repo"
                clone_path.mkdir()
                available_board = clone_path / "BoardA"
                available_board.mkdir()
                (available_board / "BoardA.kicad_pro").write_text("", encoding="utf-8")
                missing_board = clone_path / "BoardB"

                service = self._create_service(root)
                repo_id = service.register_repository(
                    name="Repo",
                    url="https://example.com/repo.git",
                    clone_path_abs=str(clone_path),
                    import_type="multi",
                )
                service.register_project(repo_id=repo_id, name="BoardA", relative_path="BoardA")
                service.register_project(repo_id=repo_id, name="BoardB", relative_path="BoardB")

                projects = {project["name"]: project for project in service.get_all_projects()}

                self.assertTrue(projects["BoardA"]["available_on_current_branch"])
                self.assertFalse(projects["BoardB"]["available_on_current_branch"])
                self.assertFalse(missing_board.exists())
            finally:
                if previous_root is None:
                    os.environ.pop("KICAD_PROJECTS_ROOT", None)
                else:
                    os.environ["KICAD_PROJECTS_ROOT"] = previous_root


if __name__ == "__main__":
    unittest.main()
