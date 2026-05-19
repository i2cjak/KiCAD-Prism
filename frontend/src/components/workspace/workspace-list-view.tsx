import { Folder, GitBranch } from "lucide-react";

import { SearchProject } from "@/hooks/use-workspace-search";
import { FolderTreeItem, Project } from "@/types/project";

import { FolderActionMenu, ProjectActionMenu } from "./workspace-action-menus";

interface WorkspaceListViewProps {
  isSearching: boolean;
  selectedProjectId: string | null;
  currentFolderId: string | null;
  breadcrumbs: FolderTreeItem[];
  listFolders: FolderTreeItem[];
  listProjects: Project[];
  getProjectDisplayName: (project: Project) => string;
  onSelectProject: (project: Project) => void;
  onOpenProject: (project: Project) => void;
  onOpenFolder: (folderId: string) => void;
  onRenameFolder: (folder: FolderTreeItem) => void;
  onDeleteFolder: (folder: FolderTreeItem) => void;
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
  currentFolderId,
  breadcrumbs,
  listFolders,
  listProjects,
  getProjectDisplayName,
  onSelectProject,
  onOpenProject,
  onOpenFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveProject,
  onDeleteProject,
  canManageProjects,
}: WorkspaceListViewProps) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] border-b bg-muted/30 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
          {listFolders.map((folder) => (
            <div
              key={folder.id}
              className="grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center border-b px-4 py-2"
            >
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
              <p className="truncate text-sm text-muted-foreground">-</p>
              <p className="truncate text-sm text-muted-foreground">-</p>
              <div className="flex justify-end">
                <FolderActionMenu
                  folder={folder}
                  onRename={onRenameFolder}
                  onDelete={onDeleteFolder}
                  canManage={canManageProjects}
                />
              </div>
            </div>
          ))}

          {listProjects.map((project) => (
            <div
              key={project.id}
              className={`grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center border-b px-4 py-2 transition-colors ${selectedProjectId === project.id ? "bg-primary/5" : "hover:bg-muted/30"}`}
              onClick={() => onSelectProject(project)}
              onDoubleClick={() => onOpenProject(project)}
            >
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
