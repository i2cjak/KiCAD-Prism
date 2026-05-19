import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fetchApi, fetchJson, readApiError } from "@/lib/api";
import { FolderTreeItem, Project } from "@/types/project";

export interface WorkspaceActionResult {
  ok: boolean;
  error?: string;
}

export interface WorkspaceBulkActionResult extends WorkspaceActionResult {
  succeeded: number;
  failed: number;
}

interface WorkspaceDataState {
  projects: Project[];
  folders: FolderTreeItem[];
  loading: boolean;
  error: string | null;
  folderById: Map<string, FolderTreeItem>;
  refresh: () => Promise<void>;
  createFolder: (name: string, parentId: string | null) => Promise<WorkspaceActionResult>;
  renameFolder: (folderId: string, name: string) => Promise<WorkspaceActionResult>;
  deleteFolder: (folderId: string) => Promise<WorkspaceActionResult>;
  moveProject: (projectId: string, folderId: string | null) => Promise<WorkspaceActionResult>;
  bulkMoveProjects: (projectIds: string[], folderId: string | null) => Promise<WorkspaceBulkActionResult>;
  deleteProject: (projectId: string) => Promise<WorkspaceActionResult>;
  bulkDeleteProjects: (projectIds: string[]) => Promise<WorkspaceBulkActionResult>;
}

interface WorkspaceBootstrapResponse {
  projects: Project[];
  folders: FolderTreeItem[];
}

// Module-level cache so data persists across component mounts/unmounts
let _cachedData: WorkspaceBootstrapResponse | null = null;

export function useWorkspaceData(): WorkspaceDataState {
  const [projects, setProjects] = useState<Project[]>(_cachedData?.projects ?? []);
  const [folders, setFolders] = useState<FolderTreeItem[]>(_cachedData?.folders ?? []);
  const [loading, setLoading] = useState(_cachedData === null);
  const [error, setError] = useState<string | null>(null);
  const isMounted = useRef(true);

  const refresh = useCallback(async () => {
    // Only show loading spinner on first load (no cached data)
    if (!_cachedData) {
      setLoading(true);
    }
    setError(null);

    try {
      const data = await fetchJson<WorkspaceBootstrapResponse>(
        "/api/workspace/bootstrap",
        undefined,
        "Failed to load workspace"
      );
      _cachedData = data;
      if (isMounted.current) {
        setProjects(data.projects);
        setFolders(data.folders);
        setError(null);
      }
    } catch (error) {
      if (isMounted.current && !_cachedData) {
        // Only clear data if we have no cache to fall back on
        setProjects([]);
        setFolders([]);
        setError(error instanceof Error ? error.message : "Failed to load workspace");
      }
    } finally {
      if (isMounted.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMounted.current = true;
    void refresh();
    return () => { isMounted.current = false; };
  }, [refresh]);

  const folderById = useMemo(() => {
    const lookup = new Map<string, FolderTreeItem>();
    folders.forEach((folder) => {
      lookup.set(folder.id, folder);
    });
    return lookup;
  }, [folders]);

  const runMutation = useCallback(
    async (
      input: RequestInfo | URL,
      init: RequestInit,
      fallbackError: string
    ): Promise<WorkspaceActionResult> => {
      try {
        const response = await fetchApi(input, init);
        if (!response.ok) {
          return { ok: false, error: await readApiError(response, fallbackError) };
        }

        await refresh();
        return { ok: true };
      } catch {
        return { ok: false, error: fallbackError };
      }
    },
    [refresh]
  );

  const createFolder = useCallback(
    async (name: string, parentId: string | null): Promise<WorkspaceActionResult> => {
      return runMutation(
        "/api/folders/",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            parent_id: parentId,
          }),
        },
        "Failed to create folder"
      );
    },
    [runMutation]
  );

  const renameFolder = useCallback(
    async (folderId: string, name: string): Promise<WorkspaceActionResult> => {
      return runMutation(
        `/api/folders/${folderId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        },
        "Failed to rename folder"
      );
    },
    [runMutation]
  );

  const deleteFolder = useCallback(
    async (folderId: string): Promise<WorkspaceActionResult> => {
      return runMutation(
        `/api/folders/${folderId}?cascade=true`,
        {
          method: "DELETE",
        },
        "Failed to delete folder"
      );
    },
    [runMutation]
  );

  const moveProject = useCallback(
    async (projectId: string, folderId: string | null): Promise<WorkspaceActionResult> => {
      return runMutation(
        `/api/folders/projects/${projectId}/move`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ folder_id: folderId }),
        },
        "Failed to move project"
      );
    },
    [runMutation]
  );

  const deleteProject = useCallback(
    async (projectId: string): Promise<WorkspaceActionResult> => {
      return runMutation(
        `/api/projects/${projectId}`,
        {
          method: "DELETE",
        },
        "Failed to delete project"
      );
    },
    [runMutation]
  );

  const runBulkMutations = useCallback(
    async (
      projectIds: string[],
      buildRequest: (projectId: string) => { input: RequestInfo | URL; init: RequestInit },
      fallbackError: string
    ): Promise<WorkspaceBulkActionResult> => {
      let succeeded = 0;
      const failures: string[] = [];

      for (const projectId of projectIds) {
        try {
          const request = buildRequest(projectId);
          const response = await fetchApi(request.input, request.init);
          if (!response.ok) {
            failures.push(await readApiError(response, fallbackError));
            continue;
          }

          succeeded += 1;
        } catch {
          failures.push(fallbackError);
        }
      }

      await refresh();

      if (failures.length > 0) {
        const firstFailure = failures[0] || fallbackError;
        return {
          ok: false,
          succeeded,
          failed: failures.length,
          error:
            failures.length === 1
              ? firstFailure
              : `${failures.length} projects failed. First error: ${firstFailure}`,
        };
      }

      return { ok: true, succeeded, failed: 0 };
    },
    [refresh]
  );

  const bulkMoveProjects = useCallback(
    async (projectIds: string[], folderId: string | null): Promise<WorkspaceBulkActionResult> => {
      return runBulkMutations(
        projectIds,
        (projectId) => ({
          input: `/api/folders/projects/${projectId}/move`,
          init: {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ folder_id: folderId }),
          },
        }),
        "Failed to move project"
      );
    },
    [runBulkMutations]
  );

  const bulkDeleteProjects = useCallback(
    async (projectIds: string[]): Promise<WorkspaceBulkActionResult> => {
      return runBulkMutations(
        projectIds,
        (projectId) => ({
          input: `/api/projects/${projectId}`,
          init: {
            method: "DELETE",
          },
        }),
        "Failed to delete project"
      );
    },
    [runBulkMutations]
  );

  return {
    projects,
    folders,
    loading,
    error,
    folderById,
    refresh,
    createFolder,
    renameFolder,
    deleteFolder,
    moveProject,
    bulkMoveProjects,
    deleteProject,
    bulkDeleteProjects,
  };
}
