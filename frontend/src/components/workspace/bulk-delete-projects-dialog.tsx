import { type KeyboardEvent } from "react";

import { isDialogSubmitShortcut } from "@/lib/dialog-shortcuts";
import { Project } from "@/types/project";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface BulkDeleteProjectsDialogProps {
  projects: Project[];
  open: boolean;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  getProjectDisplayName: (project: Project) => string;
}

export function BulkDeleteProjectsDialog({
  projects,
  open,
  isDeleting,
  onClose,
  onConfirm,
  getProjectDisplayName,
}: BulkDeleteProjectsDialogProps) {
  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isDialogSubmitShortcut(event)) {
      return;
    }

    event.preventDefault();
    if (isDeleting || projects.length === 0) {
      return;
    }

    void onConfirm();
  };

  const previewProjects = projects.slice(0, 5);
  const remainingCount = Math.max(0, projects.length - previewProjects.length);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent onKeyDown={handleDialogKeyDown}>
        <DialogHeader>
          <DialogTitle>Delete Projects</DialogTitle>
          <DialogDescription>
            Delete {projects.length} selected project{projects.length === 1 ? "" : "s"} from the workspace. This action
            cannot be undone.
          </DialogDescription>
        </DialogHeader>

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

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isDeleting}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void onConfirm()} disabled={isDeleting || projects.length === 0}>
            {isDeleting ? "Deleting..." : "Delete Projects"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
