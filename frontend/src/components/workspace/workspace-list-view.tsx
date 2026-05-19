import { Folder, GitBranch } from "lucide-react";

import { SearchProject } from "@/hooks/use-workspace-search";
import { FolderTreeItem, Project } from "@/types/project";
import { Checkbox } from "@/components/ui/checkbox";

import { FolderActionMenu, ProjectActionMenu } from "./workspace-action-menus";
import type { FolderRepositoryBranchTarget } from "./workspace-types";

interface WorkspaceListViewProps {
  isSearching: boolean;
  selectedProjectId: string | null;
  selectedProjectIds: Set<string>;
  allVisibleProjectsSelected: boolean;
  someVisibleProjectsSelected: boolean;
  currentFolderId: string | null;
  breadcrumbs: FolderTreeItem[];
  listFolders: FolderTreeItem[];
  listProjects: Project[];
  folderBranchTargets: Map<string, FolderRepositoryBranchTarget>;
  getProjectDisplayName: (project: Project) => string;
  onSelectProject: (project: Project) => void;
  onOpenProject: (project: Project) => void;
  onOpenFolder: (folderId: string) => void;
  onRenameFolder: (folder: FolderTreeItem) => void;
  onDeleteFolder: (folder: FolderTreeItem) => void;
  onToggleProjectSelection: (projectId: string, selected: boolean) => void;
  onSetVisibleProjectSelection: (selected: boolean) => void;
  onSwitchFolderBranch: (target: FolderRepositoryBranchTarget) => void;
  onMoveProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
  canManageProjects: boolean;
}

function resolveProjectLocation(
  project: Project,
  isSearching: boolean,
  currentFolderId: string | null,
  breadcrumbs: FolderTreeItem[]
): string {
  if (isSearching && "folder_path" in project) {
    return (project as SearchProject).folder_path;
  }

  if (currentFolderId) {
    return breadcrumbs.map((crumb) => crumb.name).join(" / ");
  }

  return "Workspace Root";
}

function resolveProjectBranch(project: Project): string {
  const branch = project.current_branch || (project.current_commit ? `detached ${project.current_commit}` : "");
  if (!branch) {
    return "-";
  }

  const branchCount = project.branch_count ?? 0;
  const countLabel = branchCount > 1 ? ` · ${branchCount}` : "";
  const dirtyLabel = project.is_dirty ? " · dirty" : "";
  return `${branch}${countLabel}${dirtyLabel}`;
}

export function WorkspaceListView({
  isSearching,
  selectedProjectId,
  selectedProjectIds,
  allVisibleProjectsSelected,
  someVisibleProjectsSelected,
  currentFolderId,
  breadcrumbs,
  listFolders,
  listProjects,
  folderBranchTargets,
  getProjectDisplayName,
  onSelectProject,
  onOpenProject,
  onOpenFolder,
  onRenameFolder,
  onDeleteFolder,
  onToggleProjectSelection,
  onSetVisibleProjectSelection,
  onSwitchFolderBranch,
  onMoveProject,
  onDeleteProject,
  canManageProjects,
}: WorkspaceListViewProps) {
  const gridColumns = canManageProjects
    ? "grid-cols-[2rem_minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
    : "grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]";

  return (
    <div className="overflow-hidden rounded-xl border">
      <div className={`grid ${gridColumns} border-b bg-muted/30 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground`}>
        {canManageProjects && (
          <div>
            <Checkbox
              checked={allVisibleProjectsSelected ? true : someVisibleProjectsSelected ? "indeterminate" : false}
              disabled={listProjects.length === 0}
              onCheckedChange={(checked) => onSetVisibleProjectSelection(checked === true)}
              aria-label="Select visible projects"
            />
          </div>
        )}
        <div>Name</div>
        <div>Description</div>
        <div>Location</div>
        <div>Branch</div>
        <div>Updated</div>
        <div className="w-8" />
      </div>

      {listFolders.length === 0 && listProjects.length === 0 ? (
        <div className="p-10 text-center text-sm text-muted-foreground">No items to display.</div>
      ) : (
        <div>
          {listFolders.map((folder) => {
            const branchTarget = folderBranchTargets.get(folder.id) ?? null;

            return (
              <div
                key={folder.id}
                className={`grid ${gridColumns} items-center border-b px-4 py-2`}
              >
                {canManageProjects && <div />}
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-2 text-left text-sm font-medium hover:text-primary"
                  onClick={() => onOpenFolder(folder.id)}
                >
                  <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{folder.name}</span>
                </button>
                <p className="truncate text-sm text-muted-foreground">Folder</p>
                <p className="truncate text-sm text-muted-foreground">Current Level</p>
                <p className="flex min-w-0 items-center gap-1.5 truncate text-sm text-muted-foreground">
                  {branchTarget?.branchLabel ? (
                    <>
                      <GitBranch className="h-3.5 w-3.5 flex-shrink-0" />
                      <span className="truncate">{branchTarget.branchLabel}</span>
                    </>
                  ) : (
                    "-"
                  )}
                </p>
                <p className="truncate text-sm text-muted-foreground">-</p>
                <div className="flex justify-end">
                  <FolderActionMenu
                    folder={folder}
                    branchTarget={branchTarget}
                    onSwitchBranch={onSwitchFolderBranch}
                    onRename={onRenameFolder}
                    onDelete={onDeleteFolder}
                    canManage={canManageProjects}
                  />
                </div>
              </div>
            );
          })}

          {listProjects.map((project) => (
            <div
              key={project.id}
              className={`grid ${gridColumns} items-center border-b px-4 py-2 transition-colors ${selectedProjectIds.has(project.id) ? "bg-primary/10" : selectedProjectId === project.id ? "bg-primary/5" : "hover:bg-muted/30"}`}
              onClick={() => onSelectProject(project)}
              onDoubleClick={() => onOpenProject(project)}
            >
              {canManageProjects && (
                <div
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => event.stopPropagation()}
                >
                  <Checkbox
                    checked={selectedProjectIds.has(project.id)}
                    onCheckedChange={(checked) => onToggleProjectSelection(project.id, checked === true)}
                    aria-label={`Select ${getProjectDisplayName(project)}`}
                  />
                </div>
              )}
              <button
                type="button"
                className="truncate text-left text-sm font-medium hover:text-primary"
                onClick={() => onSelectProject(project)}
                onDoubleClick={() => onOpenProject(project)}
              >
                {getProjectDisplayName(project)}
              </button>
              <p className="truncate text-sm text-muted-foreground">{project.description || "No description"}</p>
              <p className="truncate text-sm text-muted-foreground">
                {resolveProjectLocation(project, isSearching, currentFolderId, breadcrumbs)}
              </p>
              <p className="flex min-w-0 items-center gap-1.5 truncate text-sm text-muted-foreground">
                <GitBranch className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="truncate">{resolveProjectBranch(project)}</span>
              </p>
              <p className="truncate text-sm text-muted-foreground">{project.last_modified}</p>
              <div
                className="flex justify-end"
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              >
                <ProjectActionMenu
                  project={project}
                  projectName={getProjectDisplayName(project)}
                  onMove={onMoveProject}
                  onDelete={onDeleteProject}
                  canManage={canManageProjects}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
