import { useEffect, useMemo, useState, type KeyboardEvent } from "react";

import { isDialogSubmitShortcut } from "@/lib/dialog-shortcuts";
import { FolderTreeItem, Project } from "@/types/project";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BulkMoveProjectsDialogProps {
  projects: Project[];
  open: boolean;
  folders: FolderTreeItem[];
  isMoving: boolean;
  onClose: () => void;
  onConfirm: (folderId: string | null) => void | Promise<void>;
  getProjectDisplayName: (project: Project) => string;
}

const ROOT_VALUE = "__root__";

export function BulkMoveProjectsDialog({
  projects,
  open,
  folders,
  isMoving,
  onClose,
  onConfirm,
  getProjectDisplayName,
}: BulkMoveProjectsDialogProps) {
  const [targetFolderId, setTargetFolderId] = useState(ROOT_VALUE);

  const folderPathById = useMemo(() => {
    const folderById = new Map(folders.map((folder) => [folder.id, folder]));
    const paths = new Map<string, string>();
    const MAX_DEPTH = 64;

    const buildPath = (folderId: string): string => {
      const cached = paths.get(folderId);
      if (cached) {
        return cached;
      }

      const names: string[] = [];
      const visited = new Set<string>();
      let currentId: string | null = folderId;
      let depth = 0;

      while (currentId && depth < MAX_DEPTH) {
        if (visited.has(currentId)) {
          const fallback = folderById.get(folderId)?.name ?? folderId;
          paths.set(folderId, fallback);
          return fallback;
        }

        visited.add(currentId);
        const folder = folderById.get(currentId);
        if (!folder) {
          const fallback = folderById.get(folderId)?.name ?? folderId;
          paths.set(folderId, fallback);
          return fallback;
        }

        names.unshift(folder.name);
        currentId = folder.parent_id ?? null;
        depth += 1;
      }

      const resolvedPath = names.length > 0 ? names.join(" / ") : folderById.get(folderId)?.name ?? folderId;
      paths.set(folderId, resolvedPath);
      return resolvedPath;
    };

    folders.forEach((folder) => {
      buildPath(folder.id);
    });

    return paths;
  }, [folders]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const folderIds = new Set(projects.map((project) => project.folder_id ?? ROOT_VALUE));
    setTargetFolderId(folderIds.size === 1 ? Array.from(folderIds)[0] : ROOT_VALUE);
  }, [open, projects]);

  const submit = () => {
    if (projects.length === 0) {
      return;
    }

    void onConfirm(targetFolderId === ROOT_VALUE ? null : targetFolderId);
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isDialogSubmitShortcut(event)) {
      return;
    }

    event.preventDefault();
    if (isMoving || projects.length === 0) {
      return;
    }

    submit();
  };

  const previewProjects = projects.slice(0, 4);
  const remainingCount = Math.max(0, projects.length - previewProjects.length);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent onKeyDown={handleDialogKeyDown}>
        <DialogHeader>
          <DialogTitle>Move Projects</DialogTitle>
          <DialogDescription>
            Choose a destination for {projects.length} selected project{projects.length === 1 ? "" : "s"}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {projects.length > 0 && (
            <div className="rounded-md border bg-muted/20 p-3 text-sm">
              <div className="space-y-1">
                {previewProjects.map((project) => (
                  <p key={project.id} className="truncate">
                    {getProjectDisplayName(project)}
                  </p>
                ))}
                {remainingCount > 0 && <p className="text-muted-foreground">+ {remainingCount} more</p>}
              </div>
            </div>
          )}

          <select
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            value={targetFolderId}
            onChange={(event) => setTargetFolderId(event.target.value)}
          >
            <option value={ROOT_VALUE}>Workspace Root</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folderPathById.get(folder.id) ?? folder.name}
              </option>
            ))}
          </select>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isMoving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={isMoving || projects.length === 0}>
            {isMoving ? "Moving..." : "Move Projects"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
