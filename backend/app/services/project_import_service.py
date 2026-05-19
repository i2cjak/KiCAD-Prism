"""
Project Import Service for KiCAD Prism

Handles Type-1 (single project) and Type-2 (multiple projects) imports.
"""
import os
import shutil
import tempfile
import uuid
import threading
from pathlib import Path
from typing import Any, List, Optional, Dict
from dataclasses import dataclass
from git import Repo, RemoteProgress
from app.services.git_service import get_branch_status
from app.services import project_service, path_config_service
from app.services.workspace_service import workspace


@dataclass
class DiscoveredProject:
    """A KiCAD project discovered within a repository."""
    name: str
    relative_path: str
    full_path: str
    has_schematic: bool
    has_pcb: bool


@dataclass
class AnalysisResult:
    """Result of analyzing a repository for import."""
    repo_name: str
    repo_url: str
    import_type: str  # "type1" or "type2"
    projects: List[DiscoveredProject]
    temp_path: Optional[str] = None  # For cleanup after analysis


# Global job store for import operations
jobs: Dict[str, dict] = {}


def has_ssh_key() -> bool:
    """Check if a default SSH key exists."""
    ssh_dir = Path.home() / ".ssh"
    key_types = ["id_ed25519", "id_rsa"]
    for kt in key_types:
        if (ssh_dir / kt).exists():
            return True
    return False


class CloneProgress(RemoteProgress):
    """Git progress callback for clone operations."""
    
    def __init__(self, job_id: str):
        super().__init__()
        self.job_id = job_id
    
    def update(self, op_code, cur_count, max_count=None, message=''):
        if self.job_id in jobs:
            job = jobs[self.job_id]
            percent = 0
            if max_count and max_count > 0:
                percent = min((cur_count / max_count) * 100, 99)
            job['percent'] = int(percent)
            job['message'] = message or f"Cloning... {int(percent)}%"
            if message:
                job['logs'].append(f"[GIT] {message}")


def is_excluded_directory(dir_name: str) -> bool:
    """Check if directory should be excluded from project discovery."""
    excluded = {
        'archive', 'archived', 'old', 'backup', 'backups',
        'obsolete', 'deprecated', 'trash', '.git', '__pycache__',
        'node_modules', '.venv', 'venv', '.env'
    }
    return dir_name.lower() in excluded or dir_name.startswith('.')


def discover_projects_from_repo(repo: Repo) -> List[DiscoveredProject]:
    """
    Discover KiCAD projects by inspecting the Git tree directly (no-checkout).
    Returns list of DiscoveredProject.
    """
    # Get all files in the repo recursively
    try:
        all_files = repo.git.ls_tree('-r', 'HEAD', '--name-only').splitlines()
    except Exception:
        # Fallback for empty repos or other issues
        return []
    
    # Map directory -> list of filenames
    dir_map = {}
    for fpath in all_files:
        p = Path(fpath)
        # Handle relative path correctly (relative to repo root)
        dir_path = p.parent.as_posix() # Use as_posix for consistency
        filename = p.name
        
        if dir_path not in dir_map:
            dir_map[dir_path] = []
        dir_map[dir_path].append(filename)
        
    projects = []
    for dir_path, filenames in dir_map.items():
        # Skip if any part of the path is excluded
        should_exclude = False
        parts = dir_path.split('/')
        if dir_path != ".":
            for part in parts:
                if is_excluded_directory(part):
                    should_exclude = True
                    break
        if should_exclude:
            continue
            
        pro_files = [f for f in filenames if f.endswith(".kicad_pro")]
        for pro_file in pro_files:
            has_sch = any(f.endswith(".kicad_sch") for f in filenames)
            has_pcb = any(f.endswith(".kicad_pcb") for f in filenames)
            
            projects.append(DiscoveredProject(
                name=Path(pro_file).stem,
                relative_path=dir_path if dir_path != "." else ".",
                full_path="", # No checkout path
                has_schematic=has_sch,
                has_pcb=has_pcb
            ))
            
    # Sort by path depth (shallow first) then by name
    projects.sort(key=lambda p: (0 if p.relative_path == "." else len(p.relative_path.split('/')), p.name.lower()))
    
    return projects


def analyze_repository(repo_url: str) -> AnalysisResult:
    """
    Analyze a repository to determine import type and discover projects.
    Performs a shallow clone to a temporary directory.
    """
    # Error out if HTTPS is used while SSH key is present
    if repo_url.startswith("https://") and has_ssh_key() and not os.environ.get('GITHUB_TOKEN'):
        raise ValueError("HTTPS URL provided. Please use the SSH URL (git@github.com:...) when an SSH key is configured.")

    repo_name = repo_url.rstrip('/').split('/')[-1].replace('.git', '')
    
    # Create temp directory for analysis
    temp_dir = tempfile.mkdtemp(prefix="kicad_analyze_")
    clone_path = Path(temp_dir) / repo_name
    
    try:
        # Shallow clone for analysis
        env = os.environ.copy()
        env['GIT_TERMINAL_PROMPT'] = '0'
        # Trust On First Use (TOFU) for SSH
        env['GIT_SSH_COMMAND'] = 'ssh -o StrictHostKeyChecking=accept-new'
        
        repo = Repo.clone_from(
            repo_url,
            str(clone_path),
            depth=1,
            single_branch=True,
            no_checkout=True,
            filter='blob:none',
            env=env
        )
        
        # Discover projects from tree
        projects = discover_projects_from_repo(repo)
        
        # Determine import type
        # Type-1: Single .kicad_pro at root (relative_path == ".")
        # Type-2: Multiple projects or project not at root
        import_type = "type2"
        if len(projects) == 1 and projects[0].relative_path == ".":
            import_type = "type1"
        
        return AnalysisResult(
            repo_name=repo_name,
            repo_url=repo_url,
            import_type=import_type,
            projects=projects,
            temp_path=temp_dir
        )
        
    except Exception:
        # Cleanup on error
        if os.path.exists(temp_dir):
            shutil.rmtree(temp_dir, ignore_errors=True)
        raise


def _run_analyze_job(job_id: str, repo_url: str):
    """
    Background job: Analyze repository.
    """
    job = jobs[job_id]
    
    try:
        job['logs'].append(f"Analyzing {repo_url}...")
        
        # Error out if HTTPS is used while SSH key is present
        if repo_url.startswith("https://") and has_ssh_key() and not os.environ.get('GITHUB_TOKEN'):
            error_msg = "HTTPS URL provided. Please use the SSH URL (git@github.com:...) for private repositories when an SSH key is configured."
            job['logs'].append(f"Error: {error_msg}")
            job['status'] = 'failed'
            job['error'] = error_msg
            return
        
        repo_name = repo_url.rstrip('/').split('/')[-1].replace('.git', '')
        temp_dir = tempfile.mkdtemp(prefix="kicad_analyze_")
        clone_path = Path(temp_dir) / repo_name
        
        job['logs'].append("Cloning repository (blobless/no-checkout)...")
        
        env = os.environ.copy()
        env['GIT_TERMINAL_PROMPT'] = '0'
        env['GIT_SSH_COMMAND'] = 'ssh -o StrictHostKeyChecking=accept-new'
        
        repo = Repo.clone_from(
            repo_url,
            str(clone_path),
            depth=1,
            single_branch=True,
            no_checkout=True,
            filter='blob:none',
            progress=CloneProgress(job_id),
            env=env
        )
        
        job['logs'].append("Discovering KiCAD projects from tree...")
        projects = discover_projects_from_repo(repo)
        
        import_type = "type2"
        if len(projects) == 1 and projects[0].relative_path == ".":
            import_type = "type1"
            
        job['logs'].append(f"Found {len(projects)} project(s). Type: {import_type}")
        
        # Store result in job
        job['result'] = {
            "repo_name": repo_name,
            "repo_url": repo_url,
            "import_type": import_type,
            "projects": [
                {
                    "name": p.name,
                    "relative_path": p.relative_path,
                    "has_schematic": p.has_schematic,
                    "has_pcb": p.has_pcb
                }
                for p in projects
            ],
            # We don't pass temp_path here as we'll cleanup immediately or handled differently
        }
        
        # Cleanup temp dir immediately since we have the metadata
        if os.path.exists(temp_dir):
            shutil.rmtree(temp_dir, ignore_errors=True)
            
        job['status'] = 'completed'
        job['percent'] = 100
        job['message'] = "Analysis complete."
        
    except Exception as e:
        job['status'] = 'failed'
        job['error'] = str(e)
        job['logs'].append(f"Error: {str(e)}")


def cleanup_analysis_temp(analysis: AnalysisResult):
    """Clean up temporary directory used for analysis."""
    if analysis.temp_path and os.path.exists(analysis.temp_path):
        shutil.rmtree(analysis.temp_path, ignore_errors=True)


def _resolve_cached_paths(project_path: str) -> dict:
    """Resolve and return cached path info for a project directory."""
    try:
        resolved = path_config_service.resolve_paths(project_path)
        sch = resolved.schematic
        pcb = resolved.pcb
        thumb = resolved.thumbnail_dir
        jobset = resolved.jobset_path
        # Make paths relative to project_path
        def _rel(abs_path):
            if not abs_path:
                return None
            try:
                return os.path.relpath(abs_path, project_path)
            except ValueError:
                return None
        # Thumbnail: resolve to first image if directory
        thumb_rel = None
        if thumb:
            if os.path.isfile(thumb):
                thumb_rel = _rel(thumb)
            elif os.path.isdir(thumb):
                for f in sorted(os.listdir(thumb)):
                    if f.lower().endswith(('.png', '.jpg', '.jpeg', '.webp')):
                        thumb_rel = _rel(os.path.join(thumb, f))
                        break
        design_dir = resolved.design_outputs_dir
        has_3d = False
        has_ibom = False
        if design_dir and os.path.isdir(design_dir):
            for f in os.listdir(design_dir):
                fl = f.lower()
                if fl.endswith(('.glb', '.step', '.stp')):
                    has_3d = True
                if 'ibom' in fl and fl.endswith('.html'):
                    has_ibom = True
            model_dir = os.path.join(design_dir, '3DModel')
            if os.path.isdir(model_dir):
                for f in os.listdir(model_dir):
                    if f.lower().endswith(('.glb', '.step', '.stp')):
                        has_3d = True
        return {
            'schematic_rel': _rel(sch),
            'pcb_rel': _rel(pcb),
            'thumbnail_rel': thumb_rel,
            'jobset_rel': _rel(jobset),
            'has_3d_model': has_3d,
            'has_ibom': has_ibom,
        }
    except Exception:
        return {}


def _empty_cached_paths() -> dict:
    return {
        'schematic_rel': None,
        'pcb_rel': None,
        'thumbnail_rel': None,
        'jobset_rel': None,
        'has_3d_model': False,
        'has_ibom': False,
    }


def _ensure_repository_workspace_folder(
    repo_id: str,
    repo_name: str,
    project_rows: Optional[List[dict]] = None,
) -> str:
    """
    Ensure a workspace folder exists for a multi-project repository.

    Type-2 imports represent one Git repository with multiple KiCad project
    entries. Keeping those entries in a repo-named folder preserves the repo
    boundary in the workspace and gives later branch-discovered projects a
    consistent destination.
    """
    folder = workspace.get_or_create_folder(repo_name or "Repository")
    folder_id = folder["id"]
    rows = project_rows if project_rows is not None else workspace.get_projects_by_repo(repo_id)
    for project_row in rows:
        if project_row.get("folder_id") != folder_id:
            workspace.move_project_to_folder(project_row["id"], folder_id)
    return folder_id


def _serialize_discovered_project(
    project: DiscoveredProject,
    registered_row: Optional[dict] = None,
) -> dict:
    payload = {
        "name": project.name,
        "relative_path": project.relative_path,
        "has_schematic": project.has_schematic,
        "has_pcb": project.has_pcb,
        "registered": registered_row is not None,
        "project_id": registered_row.get("id") if registered_row else None,
        "display_name": registered_row.get("display_name") if registered_row else None,
        "description": registered_row.get("description") if registered_row else None,
    }
    return payload


def _serialize_registered_missing_project(row: dict) -> dict:
    return {
        "name": row.get("name", ""),
        "relative_path": row.get("relative_path") or ".",
        "has_schematic": bool(row.get("schematic_rel")),
        "has_pcb": bool(row.get("pcb_rel")),
        "registered": True,
        "project_id": row.get("id"),
        "display_name": row.get("display_name"),
        "description": row.get("description"),
    }


def discover_repository_project_inventory(project_id: str) -> dict:
    """
    Compare projects registered for this repo with KiCad projects present at HEAD.

    This is intentionally computed from the current checkout instead of persisted
    as workspace state. Branch switches and syncs can then surface new or missing
    projects without silently changing the registered workspace inventory.
    """
    row = workspace.get_project_by_id(project_id)
    if not row:
        raise ValueError("Project not found")

    repo_id = row.get("repo_id")
    repo_path = row.get("parent_repo_path") or row.get("path")
    if not repo_id or not repo_path or not os.path.isdir(repo_path):
        raise ValueError("Repository path not found")

    repo = Repo(repo_path)
    branch_status = get_branch_status(repo_path, fetch_remote=False)
    discovered_projects = discover_projects_from_repo(repo)
    registered_rows = workspace.get_projects_by_repo(repo_id)
    registered_by_path = {
        (registered.get("relative_path") or "."): registered
        for registered in registered_rows
    }
    discovered_by_path = {
        discovered.relative_path: discovered
        for discovered in discovered_projects
    }

    existing_projects = [
        _serialize_discovered_project(discovered, registered_by_path[discovered.relative_path])
        for discovered in discovered_projects
        if discovered.relative_path in registered_by_path
    ]
    new_projects = [
        _serialize_discovered_project(discovered)
        for discovered in discovered_projects
        if discovered.relative_path not in registered_by_path
    ]
    missing_projects = [
        _serialize_registered_missing_project(registered)
        for relative_path, registered in registered_by_path.items()
        if relative_path not in discovered_by_path
    ]

    current_relative_path = row.get("relative_path") or "."

    return {
        "repo_id": repo_id,
        "repo_name": row.get("parent_repo") or "",
        "repo_path": repo_path,
        "current_branch": branch_status.get("current_branch"),
        "current_commit": branch_status.get("current_commit", ""),
        "current_full_commit": branch_status.get("current_full_commit", ""),
        "current_project_path": current_relative_path,
        "current_project_available": current_relative_path in discovered_by_path,
        "existing_projects": existing_projects,
        "new_projects": new_projects,
        "missing_projects": missing_projects,
    }


def register_discovered_projects(project_id: str, relative_paths: List[str]) -> dict:
    """
    Register selected KiCad projects that exist on the current repository HEAD.
    """
    row = workspace.get_project_by_id(project_id)
    if not row:
        raise ValueError("Project not found")

    repo_id = row.get("repo_id")
    repo_path = row.get("parent_repo_path") or row.get("path")
    repo_name = row.get("parent_repo") or row.get("name") or "Repository"
    if not repo_id or not repo_path or not os.path.isdir(repo_path):
        raise ValueError("Repository path not found")

    normalized_paths = []
    for path in relative_paths:
        normalized = (path or "").strip() or "."
        if normalized not in normalized_paths:
            normalized_paths.append(normalized)

    if not normalized_paths:
        inventory = discover_repository_project_inventory(project_id)
        inventory["registered_project_ids"] = []
        return inventory

    repo = Repo(repo_path)
    discovered_by_path = {
        discovered.relative_path: discovered
        for discovered in discover_projects_from_repo(repo)
    }
    registered_rows = workspace.get_projects_by_repo(repo_id)
    registered_by_path = {
        (registered.get("relative_path") or "."): registered
        for registered in registered_rows
    }

    registered_project_ids = []
    should_mark_repo_multi = False
    folder_id = _ensure_repository_workspace_folder(repo_id, repo_name, registered_rows)
    for relative_path in normalized_paths:
        discovered = discovered_by_path.get(relative_path)
        if not discovered:
            raise ValueError(f"Project path not found on current branch: {relative_path}")

        existing = registered_by_path.get(relative_path)
        if existing:
            registered_project_ids.append(existing["id"])
            continue

        full_project_path = os.path.join(repo_path, relative_path) if relative_path != "." else repo_path
        cached = _resolve_cached_paths(full_project_path)
        project_id_created = workspace.register_project(
            repo_id=repo_id,
            name=discovered.name,
            relative_path=relative_path,
            folder_id=folder_id,
            description=(
                f"Project {repo_name}"
                if relative_path == "."
                else f"{repo_name} / {discovered.name}"
            ),
            **cached,
        )
        registered_by_path[relative_path] = {"id": project_id_created}
        registered_project_ids.append(project_id_created)
        if relative_path != ".":
            should_mark_repo_multi = True

    if should_mark_repo_multi:
        workspace.update_repository_import_type(repo_id, "multi")

    inventory = discover_repository_project_inventory(project_id)
    inventory["registered_project_ids"] = registered_project_ids
    return inventory


def refresh_cached_paths_for_repository(project_id: str) -> None:
    """
    Refresh cached KiCad file paths for every project in the selected project's repo.

    Branch switching changes the checkout for the whole repository, so Type-2
    subprojects that share a clone need their cached schematic/PCB/output state
    refreshed together.
    """
    row = workspace.get_project_by_id(project_id)
    if not row:
        return

    repo_id = row.get("repo_id")
    project_rows = workspace.get_projects_by_repo(repo_id) if repo_id else [row]

    path_config_service.clear_config_cache()
    for project_row in project_rows:
        project_path = project_row.get("path", "")
        if not project_path or not os.path.isdir(project_path):
            workspace.update_project(project_row["id"], **_empty_cached_paths())
            continue
        cached = _resolve_cached_paths(project_path)
        workspace.update_project(project_row["id"], **cached)


def _run_import_job(job_id: str, repo_url: str, import_type: str, 
                    selected_paths: Optional[List[str]] = None):
    """
    Background job: Clone repository and register projects.
    """
    job = jobs[job_id]
    
    try:
        # Error out if HTTPS is used while SSH key is present
        if repo_url.startswith("https://") and has_ssh_key() and not os.environ.get('GITHUB_TOKEN'):
            error_msg = "HTTPS URL provided. Please use the SSH URL (git@github.com:...) for private repositories when an SSH key is configured."
            job['logs'].append(f"Error: {error_msg}")
            job['status'] = 'failed'
            job['error'] = error_msg
            return

        # Extract repo name
        repo_name = repo_url.rstrip('/').split('/')[-1].replace('.git', '')
        
        # Determine target directory based on type
        if import_type == "type1":
            base_path = Path(project_service.PROJECTS_ROOT) / "type1"
        else:
            base_path = Path(project_service.PROJECTS_ROOT) / "type2"
        
        target_path = base_path / repo_name
        target_path_abs = str(target_path.resolve())
        
        # Check if already exists via workspace DB
        existing_repo = workspace.get_repository_by_url(repo_url)
        if existing_repo:
            existing_projects = workspace.get_projects_by_repo(existing_repo["id"])
            if existing_projects:
                job['status'] = 'failed'
                job['error'] = f"Repository '{repo_name}' is already imported"
                job['logs'].append(f"Error: Repository with URL {repo_url} already exists")
                return

            job['logs'].append(f"Removing empty repository registration for {repo_name}")
            workspace.delete_empty_repository(existing_repo["id"])

        if target_path.exists():
            # Stranded directory with no DB entry — remove and re-clone
            job['logs'].append(f"Removing stranded directory: {target_path}")
            try:
                shutil.rmtree(target_path)
            except Exception as e:
                job['status'] = 'failed'
                job['error'] = f"Failed to remove stranded directory: {e}"
                return
        
        # Ensure base directory exists
        base_path.mkdir(parents=True, exist_ok=True)
        
        # Clone repository
        job['logs'].append(f"Cloning {repo_url}...")
        env = os.environ.copy()
        env['GIT_TERMINAL_PROMPT'] = '0'
        # Trust On First Use (TOFU) for SSH
        env['GIT_SSH_COMMAND'] = 'ssh -o StrictHostKeyChecking=accept-new'
        
        Repo.clone_from(
            repo_url,
            str(target_path),
            filter='blob:none',
            progress=CloneProgress(job_id),
            env=env
        )
        
        job['logs'].append("Clone complete. Registering projects...")
        
        # Register repository in workspace DB
        repo_id = workspace.register_repository(
            name=repo_name,
            url=repo_url,
            clone_path_abs=str(target_path),
            import_type='single' if import_type == 'type1' else 'multi',
        )
        
        imported_ids = []
        
        if import_type == "type1":
            cached = _resolve_cached_paths(str(target_path))
            project_id = workspace.register_project(
                repo_id=repo_id,
                name=repo_name,
                relative_path='.',
                description=f"Project {repo_name}",
                **cached,
            )
            imported_ids.append(project_id)
            job['logs'].append(f"Registered Type-1 project: {project_id}")
            
        else:
            # Type-2: Register selected subprojects
            if not selected_paths:
                job['status'] = 'failed'
                job['error'] = "No projects selected for Type-2 import"
                return

            repo_folder_id = _ensure_repository_workspace_folder(repo_id, repo_name, [])
            job['logs'].append(f"Using workspace folder: {repo_name}")
            
            for rel_path in selected_paths:
                full_project_path = target_path / rel_path
                pro_files = list(full_project_path.glob("*.kicad_pro"))
                board_name = pro_files[0].stem if pro_files else os.path.basename(rel_path)
                cached = _resolve_cached_paths(str(full_project_path))
                project_id = workspace.register_project(
                    repo_id=repo_id,
                    name=board_name,
                    relative_path=rel_path,
                    folder_id=repo_folder_id,
                    description=f"{repo_name} / {board_name}",
                    **cached,
                )
                imported_ids.append(project_id)
                job['logs'].append(f"Registered Type-2 subproject: {project_id}")
        
        job['project_ids'] = imported_ids
        job['status'] = 'completed'
        job['percent'] = 100
        job['message'] = f"Imported {len(imported_ids)} project(s)"
        job['logs'].append("Import completed successfully.")
        
    except Exception as e:
        job['status'] = 'failed'
        job['error'] = str(e)
        job['logs'].append(f"Error: {str(e)}")
        
        # Cleanup on failure
        if target_path.exists():
            try:
                shutil.rmtree(target_path)
            except:
                pass


def start_import_job(repo_url: str, import_type: str, 
                     selected_paths: Optional[List[str]] = None) -> str:
    """
    Start an asynchronous import job.
    Returns job ID for polling.
    """
    job_id = str(uuid.uuid4())
    
    jobs[job_id] = {
        "job_id": job_id,
        "status": "running",
        "message": "Starting import...",
        "percent": 0,
        "project_ids": [],
        "error": None,
        "logs": [f"Starting import of {repo_url}"],
        "type": "import",
        "repo_url": repo_url,
        "import_type": import_type
    }
    
    thread = threading.Thread(
        target=_run_import_job,
        args=(job_id, repo_url, import_type, selected_paths)
    )
    thread.daemon = True
    thread.start()
    
    return job_id


def start_analyze_job(repo_url: str) -> str:
    """
    Start an asynchronous analysis job.
    Returns job ID.
    """
    job_id = str(uuid.uuid4())
    
    jobs[job_id] = {
        "job_id": job_id,
        "status": "running",
        "message": "Starting analysis...",
        "percent": 0,
        "error": None,
        "logs": [f"Starting analysis of {repo_url}"],
        "type": "analyze",
        "repo_url": repo_url
    }
    
    thread = threading.Thread(
        target=_run_analyze_job,
        args=(job_id, repo_url)
    )
    thread.daemon = True
    thread.start()
    
    return job_id


def get_job_status(job_id: str) -> Optional[dict]:
    """Get the current status of an import or workflow job."""
    # Check import jobs first
    job = jobs.get(job_id)
    if job:
        return job
    
    # Then check workflow jobs from project_service
    return project_service.jobs.get(job_id)


def sync_project(project_id: str) -> dict:
    """
    Sync a project with its remote repository.
    For Type-1: pulls the project repo.
    For Type-2: pulls the parent repo.
    """
    row = workspace.get_project_by_id(project_id)
    if not row:
        return {"status": "error", "message": "Project not found"}

    import_type = row.get('import_type') or 'single'
    relative_path = row.get('relative_path') or "."
    sync_path = row.get('parent_repo_path') if import_type == 'multi' or relative_path != "." else row.get('path')

    if not sync_path or not os.path.exists(sync_path):
        return {"status": "error", "message": f"Project path not found: {sync_path}"}

    try:
        repo = Repo(sync_path)
        origin = repo.remote('origin')
        
        env = os.environ.copy()
        env['GIT_TERMINAL_PROMPT'] = '0'
        env['GIT_SSH_COMMAND'] = 'ssh -o StrictHostKeyChecking=accept-new'
        
        fetch_info = origin.fetch(env=env)
        origin.pull(env=env)

        refresh_cached_paths_for_repository(project_id)

        # Update repo last_synced_at
        workspace.update_repository_synced(row.get('repo_id', ''))
        
        return {
            "status": "success",
            "message": f"Synced {len(fetch_info)} ref(s)",
            "path": sync_path
        }
        
    except Exception as e:
        return {"status": "error", "message": str(e)}
