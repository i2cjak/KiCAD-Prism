import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { AlertTriangle, GitBranch, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { fetchJson } from "@/lib/api";
import { isDialogSubmitShortcut } from "@/lib/dialog-shortcuts";
import type {
  CheckoutBranchResponse,
  Project,
  ProjectBranchesResponse,
  RegisterDiscoveredProjectsResponse,
  RepositoryDiscoveryResponse,
} from "@/types/project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface SwitchProjectBranchDialogProps {
  project: Project | null;
  open: boolean;
  scopeName?: string;
  scopeKind?: "project" | "folder";
  onClose: () => void;
  onChanged: () => void | Promise<void>;
  getProjectDisplayName: (project: Project) => string;
}

function resolveCurrentBranch(branchInfo: ProjectBranchesResponse | null): string {
  if (!branchInfo) {
    return "";
  }

  return branchInfo.current_branch ?? branchInfo.branches.find((branch) => branch.current)?.name ?? "";
}

function summarizeRepository(project: Project | null): string {
  if (!project) {
    return "this repository";
  }

  return project.parent_repo || project.repo_url || project.name;
}

export function SwitchProjectBranchDialog({
  project,
  open,
  scopeName,
  scopeKind = "project",
  onClose,
  onChanged,
  getProjectDisplayName,
}: SwitchProjectBranchDialogProps) {
  const [branchInfo, setBranchInfo] = useState<ProjectBranchesResponse | null>(null);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [discovery, setDiscovery] = useState<RepositoryDiscoveryResponse | null>(null);
  const [selectedDiscoveryPaths, setSelectedDiscoveryPaths] = useState<Set<string>>(new Set());
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [switchingBranch, setSwitchingBranch] = useState(false);
  const [registeringProjects, setRegisteringProjects] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !project) {
      setBranchInfo(null);
      setSelectedBranch("");
      setDiscovery(null);
      setSelectedDiscoveryPaths(new Set());
      setStatusMessage(null);
      return;
    }

    const controller = new AbortController();
    setLoadingBranches(true);
    setStatusMessage(null);
    setDiscovery(null);
    setSelectedDiscoveryPaths(new Set());

    const loadBranches = async () => {
      try {
        const data = await fetchJson<ProjectBranchesResponse>(
          `/api/projects/${project.id}/branches`,
          { signal: controller.signal },
          "Failed to fetch branches"
        );

        if (controller.signal.aborted) {
          return;
        }

        setBranchInfo(data);
        setSelectedBranch(resolveCurrentBranch(data) || data.branches[0]?.name || "");
        if (data.fetch_error) {
          setStatusMessage(`Branch list is showing cached refs; remote fetch failed: ${data.fetch_error}`);
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        setBranchInfo(null);
        setSelectedBranch("");
        setStatusMessage(error instanceof Error ? error.message : "Failed to fetch branches");
      } finally {
        if (!controller.signal.aborted) {
          setLoadingBranches(false);
        }
      }
    };

    void loadBranches();
    return () => controller.abort();
  }, [open, project]);

  const currentBranch = resolveCurrentBranch(branchInfo);
  const branchCount = branchInfo?.branches.length ?? project?.branch_count ?? 0;
  const hasDiscoveryNotices = Boolean(
    discovery && (discovery.new_projects.length > 0 || discovery.missing_projects.length > 0)
  );
  const canSwitch =
    Boolean(project && branchInfo && selectedBranch) &&
    branchCount > 1 &&
    selectedBranch !== currentBranch &&
    !branchInfo?.is_dirty &&
    !loadingBranches &&
    !switchingBranch;

  const selectedDiscoveryCount = selectedDiscoveryPaths.size;
  const repositoryName = useMemo(() => summarizeRepository(project), [project]);
  const subjectName = scopeName || (project ? getProjectDisplayName(project) : "This project");
  const subjectLabel = scopeKind === "folder" ? `Folder ${subjectName}` : subjectName;

  const toggleDiscoveredProject = (relativePath: string) => {
    setSelectedDiscoveryPaths((previous) => {
      const next = new Set(previous);
      if (next.has(relativePath)) {
        next.delete(relativePath);
      } else {
        next.add(relativePath);
      }
      return next;
    });
  };

  const handleCheckout = async () => {
    if (!project || !canSwitch) {
      return;
    }

    setSwitchingBranch(true);
    setStatusMessage(null);

    try {
      const data = await fetchJson<CheckoutBranchResponse>(
        `/api/projects/${project.id}/branches/checkout`,
        {
          method: "POST",
          body: JSON.stringify({ branch: selectedBranch }),
        },
        "Branch switch failed"
      );

      setBranchInfo(data);
      setSelectedBranch(resolveCurrentBranch(data) || selectedBranch);
      setDiscovery(data.discovery ?? null);
      setSelectedDiscoveryPaths(new Set(data.discovery?.new_projects.map((item) => item.relative_path) ?? []));
      await onChanged();

      if (data.discovery_error) {
        setStatusMessage(`${data.message} Discovery scan failed: ${data.discovery_error}`);
        return;
      }

      if (data.discovery && (data.discovery.new_projects.length > 0 || data.discovery.missing_projects.length > 0)) {
        setStatusMessage(data.message);
        return;
      }

      toast.success(data.message || `Switched ${repositoryName} to ${selectedBranch}`);
      onClose();
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Branch switch failed");
    } finally {
      setSwitchingBranch(false);
    }
  };

  const registerSelectedProjects = async () => {
    if (!project || selectedDiscoveryCount === 0 || registeringProjects) {
      return;
    }

    setRegisteringProjects(true);
    setStatusMessage(null);

    try {
      const data = await fetchJson<RegisterDiscoveredProjectsResponse>(
        `/api/projects/${project.id}/repository/projects/register`,
        {
          method: "POST",
          body: JSON.stringify({ relative_paths: Array.from(selectedDiscoveryPaths) }),
        },
        "Failed to register discovered projects"
      );

      setDiscovery(data);
      setSelectedDiscoveryPaths(new Set(data.new_projects.map((item) => item.relative_path)));
      await onChanged();
      toast.success(`Added ${data.registered_project_ids.length} project(s) from ${data.current_branch || "this branch"}`);

      if (data.new_projects.length === 0) {
        onClose();
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to register discovered projects");
    } finally {
      setRegisteringProjects(false);
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isDialogSubmitShortcut(event)) {
      return;
    }

    event.preventDefault();
    if (hasDiscoveryNotices && discovery?.new_projects.length) {
      void registerSelectedProjects();
      return;
    }

    void handleCheckout();
  };

  return (
    <Dialog open={open && !!project} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-w-xl" onKeyDown={handleDialogKeyDown}>
        <DialogHeader>
          <DialogTitle>{scopeKind === "folder" ? "Switch Folder Branch" : "Switch Repository Branch"}</DialogTitle>
          <DialogDescription>
            {subjectLabel} is linked to {repositoryName}. Switching branches updates every project imported from this
            repository.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-md border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{repositoryName}</p>
                <p className="text-xs text-muted-foreground">
                  {loadingBranches
                    ? "Loading branches..."
                    : branchCount === 1
                      ? "Only one branch is available for this repository."
                      : `${branchCount} branches available`}
                </p>
              </div>
              {currentBranch && (
                <Badge variant="outline" className="max-w-[190px]">
                  <GitBranch className="h-3 w-3" />
                  <span className="truncate">{currentBranch}</span>
                </Badge>
              )}
            </div>
          </div>

          {branchInfo && branchInfo.branches.length > 1 && (
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Target Branch
              </label>
              <Select value={selectedBranch || undefined} onValueChange={setSelectedBranch} disabled={switchingBranch}>
                <SelectTrigger className="w-full" aria-label="Target branch">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent className="max-w-[min(90vw,360px)]">
                  {branchInfo.branches.map((branch) => (
                    <SelectItem key={branch.name} value={branch.name}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{branch.name}</span>
                        {!branch.local && <span className="text-[10px] uppercase text-muted-foreground">remote</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {branchInfo?.is_dirty && (
            <div className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <p>This repository has uncommitted changes. Commit or discard them before switching branches.</p>
            </div>
          )}

          {statusMessage && (
            <div className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">{statusMessage}</div>
          )}

          {discovery && hasDiscoveryNotices && (
            <div className="space-y-3 rounded-md border p-3">
              {discovery.new_projects.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">New projects on this branch</p>
                  <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                    {discovery.new_projects.map((item) => (
                      <label
                        key={item.relative_path}
                        className="flex cursor-pointer items-start gap-2 rounded-md border bg-background p-2 text-sm"
                      >
                        <Checkbox
                          checked={selectedDiscoveryPaths.has(item.relative_path)}
                          onCheckedChange={() => toggleDiscoveredProject(item.relative_path)}
                          aria-label={`Register ${item.display_name || item.name}`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{item.display_name || item.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{item.relative_path}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {discovery.missing_projects.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Missing on this branch</p>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    {discovery.missing_projects.slice(0, 4).map((item) => (
                      <p key={item.relative_path} className="truncate">
                        {item.display_name || item.name} · {item.relative_path}
                      </p>
                    ))}
                    {discovery.missing_projects.length > 4 && (
                      <p>{discovery.missing_projects.length - 4} more project(s)</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={switchingBranch || registeringProjects}>
            {hasDiscoveryNotices ? "Done" : "Cancel"}
          </Button>
          {discovery?.new_projects.length ? (
            <Button onClick={registerSelectedProjects} disabled={registeringProjects || selectedDiscoveryCount === 0}>
              {registeringProjects ? "Adding..." : `Add Selected (${selectedDiscoveryCount})`}
            </Button>
          ) : (
            <Button onClick={handleCheckout} disabled={!canSwitch}>
              {switchingBranch && <Loader2 className="h-4 w-4 animate-spin" />}
              {switchingBranch ? "Switching..." : "Switch Branch"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
