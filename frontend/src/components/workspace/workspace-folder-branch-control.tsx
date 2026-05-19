import { AlertTriangle, GitBranch } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import type { FolderRepositoryBranchTarget } from "./workspace-types";

interface WorkspaceFolderBranchControlProps {
  target: FolderRepositoryBranchTarget;
  canManageProjects: boolean;
  onSwitchBranch: (target: FolderRepositoryBranchTarget) => void;
}

export function WorkspaceFolderBranchControl({
  target,
  canManageProjects,
  onSwitchBranch,
}: WorkspaceFolderBranchControlProps) {
  const branchLabel = target.branchLabel || "Detached HEAD";
  const onlyBranch = target.branchCount === 1;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/30 px-3 py-2">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium">{target.repoName}</p>
          <Badge variant="outline" className="max-w-[220px]">
            <GitBranch className="h-3 w-3" />
            <span className="truncate">{branchLabel}</span>
          </Badge>
          {target.isDirty && (
            <Badge variant="destructive">
              <AlertTriangle className="h-3 w-3" />
              Dirty
            </Badge>
          )}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {target.projectCount} current-branch project{target.projectCount === 1 ? "" : "s"} in this folder share this
          repository.
        </p>
      </div>

      {canManageProjects && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-[11px]"
          onClick={() => onSwitchBranch(target)}
          disabled={onlyBranch}
        >
          <GitBranch className="h-3.5 w-3.5" />
          {onlyBranch ? "Only Branch" : "Switch Branch"}
        </Button>
      )}
    </div>
  );
}
