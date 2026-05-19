import os
from fastapi import HTTPException
from git import Repo
from git.exc import BadName, GitCommandError
from typing import Dict, Any, Optional
import datetime


def _open_repo(repo_path: str) -> Repo:
    if not os.path.exists(repo_path):
        raise HTTPException(status_code=404, detail=f"Repository not found at {repo_path}")

    try:
        return Repo(repo_path)
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Git error: {str(error)}") from error


def _git_env() -> Dict[str, str]:
    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_SSH_COMMAND"] = "ssh -o StrictHostKeyChecking=accept-new"
    return env


def _current_branch_name(repo: Repo) -> Optional[str]:
    try:
        return None if repo.head.is_detached else repo.active_branch.name
    except TypeError:
        return None


def _remote_branch_name(ref) -> str:
    remote_head = getattr(ref, "remote_head", "")
    if remote_head:
        return remote_head

    parts = ref.name.split("/", 1)
    return parts[1] if len(parts) == 2 else ref.name


def _find_remote_branch_ref(repo: Repo, branch_name: str):
    preferred = None
    for remote in repo.remotes:
        for ref in remote.refs:
            if _remote_branch_name(ref) == "HEAD":
                continue
            if _remote_branch_name(ref) != branch_name:
                continue
            if remote.name == "origin":
                return ref
            if preferred is None:
                preferred = ref
    return preferred


def _fetch_remotes(repo: Repo) -> Optional[str]:
    if not repo.remotes:
        return None

    errors = []
    env = _git_env()
    for remote in repo.remotes:
        try:
            remote.fetch(env=env)
        except Exception as error:
            errors.append(f"{remote.name}: {error}")

    return "; ".join(errors) if errors else None


def _serialize_commit(commit) -> Dict[str, str]:
    return {
        "hash": commit.hexsha[:7],
        "full_hash": commit.hexsha,
        "author": commit.author.name,
        "email": commit.author.email,
        "date": datetime.datetime.fromtimestamp(commit.committed_date).isoformat(),
        "message": commit.message.strip(),
    }


def get_branch_status(repo_path: str, fetch_remote: bool = True) -> Dict[str, Any]:
    """
    Return local and remote branch state for a repository.

    Remote branch fetch errors are reported in the payload while still returning
    local branch data, so the UI remains usable when the network is unavailable.
    """
    repo = _open_repo(repo_path)
    fetch_error = None
    if fetch_remote:
        fetch_error = _fetch_remotes(repo)

    try:
        current_commit = repo.head.commit.hexsha
    except Exception:
        current_commit = ""

    current_branch = _current_branch_name(repo)
    branches: Dict[str, Dict[str, Any]] = {}

    for head in repo.heads:
        tracking_branch = head.tracking_branch()
        branches[head.name] = {
            "name": head.name,
            "current": head.name == current_branch,
            "local": True,
            "remote": tracking_branch is not None,
            "remote_name": tracking_branch.remote_name if tracking_branch else None,
            "tracking": tracking_branch.name if tracking_branch else None,
            "commit": head.commit.hexsha[:7],
            "full_commit": head.commit.hexsha,
            "remote_commit": None,
        }

    for remote in repo.remotes:
        for ref in remote.refs:
            name = _remote_branch_name(ref)
            if name == "HEAD":
                continue

            existing = branches.get(name)
            if existing:
                existing["remote"] = True
                existing["remote_name"] = existing["remote_name"] or remote.name
                existing["tracking"] = existing["tracking"] or ref.name
                existing["remote_commit"] = ref.commit.hexsha[:7]
                continue

            branches[name] = {
                "name": name,
                "current": False,
                "local": False,
                "remote": True,
                "remote_name": remote.name,
                "tracking": ref.name,
                "commit": ref.commit.hexsha[:7],
                "full_commit": ref.commit.hexsha,
                "remote_commit": ref.commit.hexsha[:7],
            }

    sorted_branches = sorted(
        branches.values(),
        key=lambda branch: (
            not branch["current"],
            not branch["local"],
            branch["name"].lower(),
        ),
    )

    return {
        "current_branch": current_branch,
        "current_commit": current_commit[:7] if current_commit else "",
        "current_full_commit": current_commit,
        "is_detached": repo.head.is_detached,
        "is_dirty": repo.is_dirty(untracked_files=True),
        "fetch_error": fetch_error,
        "branches": sorted_branches,
    }


def checkout_branch(repo_path: str, branch_name: str) -> Dict[str, Any]:
    """
    Checkout a local or remote branch and return updated branch status.

    The checkout is blocked when the working tree has uncommitted changes because
    generated KiCad outputs can otherwise be overwritten by a branch switch.
    """
    branch_name = branch_name.strip()
    if not branch_name:
        raise HTTPException(status_code=400, detail="Branch name is required")

    repo = _open_repo(repo_path)
    if repo.is_dirty(untracked_files=True):
        raise HTTPException(
            status_code=409,
            detail="Cannot switch branches while the repository has uncommitted changes.",
        )

    previous_branch = _current_branch_name(repo)
    if previous_branch == branch_name:
        status = get_branch_status(repo_path, fetch_remote=False)
        return {
            **status,
            "previous_branch": previous_branch,
            "switched": False,
            "message": f"Already on branch {branch_name}.",
        }

    try:
        fetch_error = _fetch_remotes(repo)
        local_branch = next((head for head in repo.heads if head.name == branch_name), None)

        if local_branch:
            repo.git.checkout(branch_name)
        else:
            remote_ref = _find_remote_branch_ref(repo, branch_name)
            if remote_ref is None:
                raise HTTPException(status_code=404, detail=f"Branch not found: {branch_name}")
            repo.git.checkout("--track", remote_ref.name)

        status = get_branch_status(repo_path, fetch_remote=False)
        if fetch_error:
            status["fetch_error"] = fetch_error
        return {
            **status,
            "previous_branch": previous_branch,
            "switched": True,
            "message": f"Switched to branch {branch_name}.",
        }
    except HTTPException:
        raise
    except GitCommandError as error:
        raise HTTPException(status_code=400, detail=f"Branch switch failed: {error}") from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Branch switch failed: {error}") from error


def _get_commits(repo_path: str, limit: int, relative_path: str = None):
    repo = _open_repo(repo_path)
    iter_kwargs = {"max_count": limit}
    if relative_path:
        iter_kwargs["paths"] = relative_path

    try:
        return [_serialize_commit(commit) for commit in repo.iter_commits(**iter_kwargs)]
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Git error: {str(error)}") from error


def get_commits_list_filtered(repo_path: str, relative_path: str = None, limit: int = 50):
    """
    Get list of commits from repository, optionally filtered to a subdirectory.
    For Type-2 projects, relative_path scopes commits to the subproject.
    """
    return _get_commits(repo_path, limit, relative_path)


def _count_tree_entries(commit, relative_path: str) -> int | None:
    try:
        target = commit.tree / relative_path
        if target.type == "tree":
            return len(list(target.traverse()))
    except Exception:
        return None
    return None


def _commit_touches_path(repo: Repo, commit, relative_path: str) -> bool:
    try:
        args = ["--no-commit-id", "--name-only", "-r", "-m"]
        if not commit.parents:
            args.append("--root")
        output = repo.git.diff_tree(*args, commit.hexsha, "--", relative_path)
        return bool(output.strip())
    except GitCommandError:
        return False


def _get_releases(repo_path: str, relative_path: str = None):
    repo = _open_repo(repo_path)
    releases = []
    try:
        for tag in repo.tags:
            commit = tag.commit
            if relative_path and not _commit_touches_path(repo, commit, relative_path):
                continue
            release = {
                "tag": tag.name,
                "commit_hash": commit.hexsha[:7],
                "date": datetime.datetime.fromtimestamp(commit.committed_date).isoformat(),
                "message": commit.message.strip(),
            }
            if relative_path:
                release["subproject_files_changed"] = _count_tree_entries(commit, relative_path)
            releases.append(release)

        releases.sort(key=lambda item: item["date"], reverse=True)
        return releases
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Git error: {str(error)}") from error


def get_releases_filtered(repo_path: str, relative_path: str = None):
    """
    Get list of Git tags/releases from repository.
    For Type-2 projects, shows file count under relative_path for each tag.
    """
    return _get_releases(repo_path, relative_path)


def get_file_from_commit_with_prefix(repo_path: str, commit_hash: str, file_path: str, relative_prefix: str = None) -> str:
    """
    Get file content from a specific commit.
    For Type-2 projects, relative_prefix is prepended to file_path.
    """
    try:
        repo = Repo(repo_path)
        commit = repo.commit(commit_hash)
        
        # Prepend relative_prefix for Type-2 projects
        full_path = file_path
        if relative_prefix:
            full_path = os.path.join(relative_prefix, file_path)
        
        try:
            blob = commit.tree / full_path
            content = blob.data_stream.read()
            return content.decode('utf-8')
        except KeyError:
            raise HTTPException(status_code=404, detail=f"File {file_path} not found in commit")
        except UnicodeDecodeError:
            raise HTTPException(status_code=400, detail="Binary file cannot be decoded")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Git error: {str(e)}")


def file_exists_in_commit_with_prefix(repo_path: str, commit_hash: str, file_path: str, relative_prefix: str = None) -> bool:
    """
    Check if a file exists in a specific commit.
    For Type-2 projects, relative_prefix is prepended to file_path.
    """
    try:
        repo = Repo(repo_path)
        commit = repo.commit(commit_hash)
        
        full_path = file_path
        if relative_prefix:
            full_path = os.path.join(relative_prefix, file_path)
        
        try:
            _ = commit.tree / full_path
            return True
        except KeyError:
            return False
    except:
        return False

def get_releases(repo_path: str):
    """
    Get list of Git tags/releases from repository.
    """
    return _get_releases(repo_path)

def get_commits_list(repo_path: str, limit: int = 50):
    """
    Get list of commits from repository.
    """
    return _get_commits(repo_path, limit)


def get_commit_distance(repo_path: str, commit_hash: str, relative_path: str = None) -> int:
    """
    Count commits between the requested commit and HEAD.
    When relative_path is provided, only count commits that affect that path.
    """
    try:
        repo = _open_repo(repo_path)
        repo.commit(commit_hash)

        rev_list_args = ["--count", f"{commit_hash}..HEAD"]
        if relative_path:
            rev_list_args.extend(["--", relative_path])

        return int(repo.git.rev_list(*rev_list_args).strip() or "0")
    except BadName as error:
        raise HTTPException(status_code=404, detail=f"Commit not found: {commit_hash}") from error
    except GitCommandError as error:
        message = str(error).lower()
        if "bad revision" in message or "unknown revision" in message:
            raise HTTPException(status_code=404, detail=f"Commit not found: {commit_hash}") from error
        raise HTTPException(status_code=500, detail=f"Git error: {str(error)}") from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Git error: {str(error)}") from error

def get_file_from_commit(repo_path: str, commit_hash: str, file_path: str) -> str:
    """
    Get file content from a specific commit.
    Returns file content as string.
    """
    try:
        repo = Repo(repo_path)
        commit = repo.commit(commit_hash)
        
        try:
            blob = commit.tree / file_path
            content = blob.data_stream.read()
            return content.decode('utf-8')
        except KeyError:
            raise HTTPException(status_code=404, detail=f"File {file_path} not found in commit")
        except UnicodeDecodeError:
            raise HTTPException(status_code=400, detail="Binary file cannot be decoded")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Git error: {str(e)}")

def file_exists_in_commit(repo_path: str, commit_hash: str, file_path: str) -> bool:
    """
    Check if a file exists in a specific commit.
    """
    try:
        repo = Repo(repo_path)
        commit = repo.commit(commit_hash)
        try:
            _ = commit.tree / file_path
            return True
        except KeyError:
            return False
    except:
        return False


def sync_with_remote(repo_path: str) -> Dict[str, Any]:
    """
    Sync local repository with remote by performing a git pull.
    
    This fetches and merges the latest changes from the remote tracking branch.
    
    Returns:
        Dict with sync status information including:
        - success: bool
        - previous_commit: str
        - current_commit: str
        - commits_pulled: int
        - message: str
    """
    if not os.path.exists(repo_path):
        raise HTTPException(status_code=404, detail=f"Repository not found at {repo_path}")
    
    try:
        repo = Repo(repo_path)
        
        # Get current HEAD before sync
        previous_commit = repo.head.commit.hexsha
        
        # Perform git pull
        origin = repo.remotes.origin
        
        env = os.environ.copy()
        env['GIT_TERMINAL_PROMPT'] = '0'
        # Trust On First Use (TOFU) for SSH
        env['GIT_SSH_COMMAND'] = 'ssh -o StrictHostKeyChecking=accept-new'
        
        pull_info = origin.pull(env=env)
        
        # Get new HEAD after sync
        current_commit = repo.head.commit.hexsha
        
        # Count how many commits were pulled
        commits_pulled = 0
        if previous_commit != current_commit:
            try:
                commits_pulled = len(list(repo.iter_commits(f'{previous_commit}..{current_commit}')))
            except Exception:
                commits_pulled = 1  # At least one if heads differ
        
        return {
            "success": True,
            "previous_commit": previous_commit[:7],
            "current_commit": current_commit[:7],
            "commits_pulled": commits_pulled,
            "message": f"Successfully pulled {commits_pulled} commit(s) from remote."
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Sync failed: {str(e)}")
