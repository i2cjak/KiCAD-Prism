import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { Suspense, lazy, useEffect, useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { ArrowLeft, FileText, History, Box, FolderOpen, ChevronLeft, ChevronRight, GitBranch, RotateCcw, PlayCircle, RefreshCw, Menu, Settings, AlertTriangle } from "lucide-react";
import { fetchApi, fetchJson, readApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { User } from "@/types/auth";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";

import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const AssetsPortal = lazy(() =>
    import("@/components/assets-portal").then((module) => ({ default: module.AssetsPortal }))
);
const PathConfigDialog = lazy(() =>
    import("@/components/path-config-dialog").then((module) => ({ default: module.PathConfigDialog }))
);
const DocumentationBrowser = lazy(() =>
    import("@/components/documentation-browser").then((module) => ({ default: module.DocumentationBrowser }))
);
const HistoryViewer = lazy(() =>
    import("@/components/history-viewer").then((module) => ({ default: module.HistoryViewer }))
);
const Visualizer = lazy(() =>
    import("@/components/visualizer").then((module) => ({ default: module.Visualizer }))
);
const MarkdownContent = lazy(() =>
    import("@/components/markdown-content").then((module) => ({ default: module.MarkdownContent }))
);

interface Project {
    id: string;
    name: string;
    display_name?: string;
    description: string;
    path: string;
    folder_id?: string | null;
    sub_path?: string | null;
    parent_repo?: string | null;
    repo_url?: string | null;
    last_modified: string;
}

interface CommitDistanceResponse {
    commits_behind: number;
}

interface ProjectOverviewResponse {
    project: Project;
    readme: string | null;
}

interface WorkflowJobResponse {
    job_id: string;
}

interface WorkflowJobStatus {
    status: string;
    logs?: string[];
}

interface ProjectBranch {
    name: string;
    current: boolean;
    local: boolean;
    remote: boolean;
    remote_name?: string | null;
    tracking?: string | null;
    commit: string;
    full_commit: string;
    remote_commit?: string | null;
}

interface ProjectBranchesResponse {
    current_branch?: string | null;
    current_commit: string;
    current_full_commit: string;
    is_detached: boolean;
    is_dirty: boolean;
    fetch_error?: string | null;
    branches: ProjectBranch[];
}

interface RepositoryDiscoveredProject {
    name: string;
    relative_path: string;
    has_schematic: boolean;
    has_pcb: boolean;
    registered: boolean;
    project_id?: string | null;
    display_name?: string | null;
    description?: string | null;
}

interface RepositoryDiscoveryResponse {
    repo_id: string;
    repo_name: string;
    current_branch?: string | null;
    current_commit: string;
    current_full_commit: string;
    current_project_path: string;
    current_project_available: boolean;
    existing_projects: RepositoryDiscoveredProject[];
    new_projects: RepositoryDiscoveredProject[];
    missing_projects: RepositoryDiscoveredProject[];
}

interface CheckoutBranchResponse extends ProjectBranchesResponse {
    previous_branch?: string | null;
    switched: boolean;
    message: string;
    discovery?: RepositoryDiscoveryResponse | null;
    discovery_error?: string | null;
}

interface RegisterDiscoveredProjectsResponse extends RepositoryDiscoveryResponse {
    registered_project_ids: string[];
}

interface SyncProjectResponse {
    status?: string;
    message?: string;
    discovery?: RepositoryDiscoveryResponse | null;
    discovery_error?: string | null;
}

type Section = "overview" | "history" | "visualizers" | "assets" | "documentation" | "workflows";



export function ProjectDetailPage({ user }: { user: User | null }) {
    const { projectId } = useParams<{ projectId: string }>();
    const navigate = useNavigate();
    const [project, setProject] = useState<Project | null>(null);
    const [readme, setReadme] = useState<string>("");
    const [loading, setLoading] = useState(true);
    const [activeSection, setActiveSection] = useState<Section>("overview");
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [sidebarHovered, setSidebarHovered] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const [commitsBehind, setCommitsBehind] = useState<number>(0);
    const [syncing, setSyncing] = useState(false);
    const [syncMessage, setSyncMessage] = useState<string | null>(null);
    const [visualizerLoaded, setVisualizerLoaded] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    const [pathConfigOpen, setPathConfigOpen] = useState(false);
    const [branchInfo, setBranchInfo] = useState<ProjectBranchesResponse | null>(null);
    const [branchLoading, setBranchLoading] = useState(false);
    const [switchingBranch, setSwitchingBranch] = useState(false);
    const [repositoryDiscovery, setRepositoryDiscovery] = useState<RepositoryDiscoveryResponse | null>(null);
    const [discoveryDialogOpen, setDiscoveryDialogOpen] = useState(false);
    const [selectedDiscoveryPaths, setSelectedDiscoveryPaths] = useState<Set<string>>(new Set());
    const [registeringDiscoveredProjects, setRegisteringDiscoveredProjects] = useState(false);
    const canMutateProject = user?.role === "admin" || user?.role === "designer";

    // Helper function to get display name
    const getDisplayName = (project: Project) => {
        return project.display_name || project.name;
    };

    useEffect(() => {
        if (activeSection === 'visualizers') {
            setVisualizerLoaded(true);
        }
    }, [activeSection]);

    const currentCommit = searchParams.get('commit');

    const handleViewCommit = (commitHash: string) => {
        setSearchParams({ commit: commitHash });
    };

    const handleResetToLatest = () => {
        setSearchParams({});
    };

    const applyRepositoryDiscovery = (discovery?: RepositoryDiscoveryResponse | null) => {
        if (!discovery) {
            return;
        }

        setRepositoryDiscovery(discovery);
        setSelectedDiscoveryPaths(new Set(discovery.new_projects.map((project) => project.relative_path)));
    };

    const handleSync = async () => {
        if (!projectId || syncing || !canMutateProject) return;

        setSyncing(true);
        setSyncMessage(null);

        try {
            const data = await fetchJson<SyncProjectResponse>(
                `/api/projects/${projectId}/sync`,
                { method: "POST" },
                "Sync failed"
            );
            applyRepositoryDiscovery(data.discovery);
            setSyncMessage(
                data.discovery_error
                    ? `${data.message || "Sync completed."} Discovery scan failed: ${data.discovery_error}`
                    : data.message || "Sync completed."
            );
            // Refresh project data and readme without full reload
            setRefreshKey((prev) => prev + 1);
        } catch (err) {
            const message = err instanceof Error ? err.message : "Sync failed";
            setSyncMessage(`Sync failed: ${message}`);
        } finally {
            setSyncing(false);
        }
    };

    const handleBranchChange = async (branchName: string) => {
        if (!projectId || switchingBranch || !canMutateProject || branchName === branchInfo?.current_branch) {
            return;
        }

        setSwitchingBranch(true);
        setSyncMessage(null);

        try {
            const data = await fetchJson<CheckoutBranchResponse>(
                `/api/projects/${projectId}/branches/checkout`,
                {
                    method: "POST",
                    body: JSON.stringify({ branch: branchName }),
                },
                "Branch switch failed"
            );
            setBranchInfo(data);
            applyRepositoryDiscovery(data.discovery);
            setSearchParams({});
            setSyncMessage(
                data.discovery_error
                    ? `${data.message} Discovery scan failed: ${data.discovery_error}`
                    : data.message
            );
            setRefreshKey((prev) => prev + 1);
        } catch (err) {
            const message = err instanceof Error ? err.message : "Branch switch failed";
            setSyncMessage(`Branch switch failed: ${message}`);
        } finally {
            setSwitchingBranch(false);
        }
    };

    useEffect(() => {
        if (!projectId) {
            setLoading(false);
            return;
        }

        const controller = new AbortController();
        setLoading(true);

        const fetchProjectData = async () => {
            try {
                const overviewUrl = currentCommit
                    ? `/api/projects/${projectId}/overview?commit=${encodeURIComponent(currentCommit)}`
                    : `/api/projects/${projectId}/overview`;
                const overview = await fetchJson<ProjectOverviewResponse>(
                    overviewUrl,
                    { signal: controller.signal },
                    "Failed to fetch project overview"
                );

                if (controller.signal.aborted) {
                    return;
                }

                setProject(overview.project);
                setReadme(overview.readme ?? "");
            } catch (err) {
                if (controller.signal.aborted) {
                    return;
                }
                console.error("Failed to fetch project details", err);
                setProject(null);
                setReadme("");
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        };

        void fetchProjectData();
        return () => controller.abort();
    }, [projectId, currentCommit, refreshKey]);

    useEffect(() => {
        if (!projectId) {
            setBranchInfo(null);
            return;
        }

        const controller = new AbortController();
        setBranchLoading(true);

        const fetchBranchInfo = async () => {
            try {
                const data = await fetchJson<ProjectBranchesResponse>(
                    `/api/projects/${projectId}/branches`,
                    { signal: controller.signal },
                    "Failed to fetch branches"
                );

                if (controller.signal.aborted) {
                    return;
                }

                setBranchInfo(data);
                if (data.fetch_error) {
                    setSyncMessage(`Branch list is showing cached refs; remote fetch failed: ${data.fetch_error}`);
                }
            } catch (err) {
                if (controller.signal.aborted) {
                    return;
                }
                const message = err instanceof Error ? err.message : "Failed to fetch branches";
                setSyncMessage(`Branch list unavailable: ${message}`);
                setBranchInfo(null);
            } finally {
                if (!controller.signal.aborted) {
                    setBranchLoading(false);
                }
            }
        };

        void fetchBranchInfo();
        return () => controller.abort();
    }, [projectId, refreshKey]);

    useEffect(() => {
        if (!projectId) {
            setRepositoryDiscovery(null);
            return;
        }

        const controller = new AbortController();

        const fetchRepositoryDiscovery = async () => {
            try {
                const data = await fetchJson<RepositoryDiscoveryResponse>(
                    `/api/projects/${projectId}/repository/discovery`,
                    { signal: controller.signal },
                    "Failed to scan repository projects"
                );

                if (controller.signal.aborted) {
                    return;
                }

                applyRepositoryDiscovery(data);
            } catch (err) {
                if (controller.signal.aborted) {
                    return;
                }
                console.error("Failed to scan repository projects", err);
                setRepositoryDiscovery(null);
            }
        };

        void fetchRepositoryDiscovery();
        return () => controller.abort();
    }, [projectId, refreshKey]);

    // Calculate commits behind when viewing specific commit
    useEffect(() => {
        if (!projectId) {
            setCommitsBehind(0);
            return;
        }

        const controller = new AbortController();

        const calculateCommitsBehind = async () => {
            if (!currentCommit) {
                setCommitsBehind(0);
                return;
            }

            try {
                const data = await fetchJson<CommitDistanceResponse>(
                    `/api/projects/${projectId}/commits/distance?commit=${encodeURIComponent(currentCommit)}`,
                    { signal: controller.signal },
                    "Failed to fetch commit distance"
                );

                if (controller.signal.aborted) {
                    return;
                }

                setCommitsBehind(data.commits_behind ?? 0);
            } catch (err) {
                if (controller.signal.aborted) {
                    return;
                }
                console.error("Failed to calculate commits behind", err);
            }
        };

        void calculateCommitsBehind();
        return () => controller.abort();
    }, [currentCommit, projectId]);

    if (loading) {
        return <div className="flex items-center justify-center h-screen">Loading...</div>;
    }

    if (!project) {
        return <div className="flex items-center justify-center h-screen">Project not found</div>;
    }

    const navItems = [
        { id: "overview" as Section, label: "Overview", icon: FileText },
        { id: "history" as Section, label: "History", icon: History },
        { id: "visualizers" as Section, label: "Visualizers", icon: Box },
        { id: "workflows" as Section, label: "Workflows", icon: PlayCircle },
        { id: "assets" as Section, label: "Assets Portal", icon: FolderOpen },
        { id: "documentation" as Section, label: "Documentation", icon: FileText },
    ];
    const statusMessageIsError = Boolean(
        syncMessage &&
        (syncMessage.toLowerCase().includes("failed") ||
            syncMessage.toLowerCase().includes("unavailable") ||
            syncMessage.toLowerCase().includes("cannot"))
    );
    const discoveryHasChanges = Boolean(
        repositoryDiscovery &&
        (repositoryDiscovery.new_projects.length > 0 || repositoryDiscovery.missing_projects.length > 0)
    );
    const currentProjectMissing = Boolean(repositoryDiscovery && !repositoryDiscovery.current_project_available);

    const toggleDiscoveredProject = (relativePath: string) => {
        setSelectedDiscoveryPaths((prev) => {
            const next = new Set(prev);
            if (next.has(relativePath)) {
                next.delete(relativePath);
            } else {
                next.add(relativePath);
            }
            return next;
        });
    };

    const registerSelectedDiscoveredProjects = async () => {
        if (!projectId || selectedDiscoveryPaths.size === 0 || registeringDiscoveredProjects || !canMutateProject) {
            return;
        }

        setRegisteringDiscoveredProjects(true);
        try {
            const data = await fetchJson<RegisterDiscoveredProjectsResponse>(
                `/api/projects/${projectId}/repository/projects/register`,
                {
                    method: "POST",
                    body: JSON.stringify({ relative_paths: Array.from(selectedDiscoveryPaths) }),
                },
                "Failed to register discovered projects"
            );
            applyRepositoryDiscovery(data);
            setSyncMessage(`Registered ${data.registered_project_ids.length} project(s) from this branch.`);
            setDiscoveryDialogOpen(data.new_projects.length > 0);
            setRefreshKey((prev) => prev + 1);
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to register discovered projects";
            setSyncMessage(`Project registration failed: ${message}`);
        } finally {
            setRegisteringDiscoveredProjects(false);
        }
    };

    const handleBackNavigation = () => {
        if (project.folder_id) {
            navigate(`/?folder=${encodeURIComponent(project.folder_id)}`);
            return;
        }
        navigate("/");
    };

    return (
        <div className="h-screen flex flex-col bg-background">
            <header className="border-b px-4 md:px-6 py-4 flex flex-wrap items-center gap-3 md:gap-4">
                {/* Mobile Menu */}
                <Sheet>
                    <SheetTrigger asChild>
                        <Button variant="ghost" size="icon" className="md:hidden">
                            <Menu className="h-5 w-5" />
                        </Button>
                    </SheetTrigger>
                    <SheetContent side="left" className="w-[240px] sm:w-[300px] p-0">
                        <div className="py-4">
                            <h2 className="px-4 text-lg font-semibold tracking-tight mb-2">Project Navigation</h2>
                            <nav className="space-y-1 p-2">
                                {navItems.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <button
                                            key={item.id}
                                            onClick={() => {
                                                setActiveSection(item.id);
                                                // Close sheet hack
                                                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
                                            }}
                                            className={cn(
                                                "w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors",
                                                activeSection === item.id
                                                    ? "bg-primary text-primary-foreground"
                                                    : "hover:bg-muted text-foreground"
                                            )}
                                        >
                                            <Icon className="h-4 w-4" />
                                            <span className="flex-1 text-left">{item.label}</span>
                                        </button>
                                    );
                                })}
                            </nav>
                        </div>
                    </SheetContent>
                </Sheet>

                <Button variant="ghost" size="sm" onClick={handleBackNavigation} className="hidden md:flex">
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back
                </Button>
                <div className="min-w-0 flex-1">
                    <h1 className="text-xl font-bold truncate max-w-[200px] md:max-w-none">{project ? getDisplayName(project) : ''}</h1>
                    <p className="text-sm text-muted-foreground hidden md:block">{project?.description}</p>
                </div>

                {(branchInfo || branchLoading) && (
                    <div
                        className="order-last flex w-full items-center gap-2 sm:order-none sm:w-auto"
                        title={branchInfo?.is_dirty ? "Repository has uncommitted changes; checkout will be blocked." : "Switch repository branch"}
                    >
                        <GitBranch className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                        {branchInfo && branchInfo.branches.length > 1 ? (
                            <Select
                                value={branchInfo.current_branch ?? undefined}
                                onValueChange={handleBranchChange}
                                disabled={branchLoading || switchingBranch || !canMutateProject}
                            >
                                <SelectTrigger
                                    size="sm"
                                    className="w-full max-w-full sm:w-[190px]"
                                    aria-label="Repository branch"
                                >
                                    <SelectValue placeholder={branchInfo.is_detached ? "Detached HEAD" : "Select branch"} />
                                </SelectTrigger>
                                <SelectContent align="end" className="max-w-[min(90vw,320px)]">
                                    {branchInfo.branches.map((branch) => (
                                        <SelectItem key={branch.name} value={branch.name}>
                                            <span className="flex min-w-0 items-center gap-2">
                                                <span className="truncate">{branch.name}</span>
                                                {!branch.local && (
                                                    <span className="text-[10px] uppercase text-muted-foreground">
                                                        remote
                                                    </span>
                                                )}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        ) : branchInfo && branchInfo.branches.length === 1 ? (
                            <Button variant="outline" size="sm" disabled className="w-full justify-start sm:w-[190px]">
                                <span className="truncate">
                                    {branchInfo.current_branch || branchInfo.branches[0].name}
                                </span>
                                <span className="ml-2 text-[10px] uppercase text-muted-foreground">only</span>
                            </Button>
                        ) : (
                            <Button variant="outline" size="sm" disabled className="w-full justify-start sm:w-[190px]">
                                {branchLoading ? "Loading branches..." : "No branches"}
                            </Button>
                        )}
                    </div>
                )}

                {/* Sync Button */}
                {canMutateProject && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSync}
                        disabled={syncing}
                        className="flex items-center gap-2"
                        title="Sync with remote repository"
                    >
                        <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
                        {syncing ? 'Syncing...' : 'Sync'}
                    </Button>
                )}

                {canMutateProject && (
                    <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setPathConfigOpen(true)}
                        title="Project settings"
                    >
                        <Settings className="h-4 w-4" />
                    </Button>
                )}

                {projectId && pathConfigOpen && (
                    <Suspense fallback={null}>
                        <PathConfigDialog
                            projectId={projectId}
                            open={pathConfigOpen}
                            onOpenChange={setPathConfigOpen}
                        />
                    </Suspense>
                )}
            </header>

            {repositoryDiscovery && (
                <Dialog open={discoveryDialogOpen} onOpenChange={setDiscoveryDialogOpen}>
                    <DialogContent className="max-w-2xl">
                        <DialogHeader>
                            <DialogTitle>Branch Project Inventory</DialogTitle>
                            <DialogDescription>
                                {repositoryDiscovery.current_branch
                                    ? `Projects visible on ${repositoryDiscovery.current_branch}.`
                                    : `Projects visible at ${repositoryDiscovery.current_commit}.`}
                            </DialogDescription>
                        </DialogHeader>

                        <div className="space-y-5">
                            {repositoryDiscovery.missing_projects.length > 0 && (
                                <div className="rounded-none border border-amber-500/30 bg-amber-500/10 p-3">
                                    <div className="mb-2 flex items-center gap-2 text-sm font-medium text-amber-600">
                                        <AlertTriangle className="h-4 w-4" />
                                        Registered projects missing on this branch
                                    </div>
                                    <div className="max-h-36 space-y-2 overflow-auto">
                                        {repositoryDiscovery.missing_projects.map((project) => (
                                            <div key={project.relative_path} className="text-sm">
                                                <span className="font-medium">{project.display_name || project.name}</span>
                                                <span className="ml-2 text-muted-foreground">{project.relative_path}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {repositoryDiscovery.new_projects.length > 0 ? (
                                <div>
                                    <div className="mb-2 flex items-center justify-between gap-3">
                                        <p className="text-sm font-medium">Unregistered KiCad projects</p>
                                        <p className="text-xs text-muted-foreground">
                                            {selectedDiscoveryPaths.size} of {repositoryDiscovery.new_projects.length} selected
                                        </p>
                                    </div>
                                    <div className="max-h-72 overflow-auto border">
                                        {repositoryDiscovery.new_projects.map((project) => (
                                            <label
                                                key={project.relative_path}
                                                className="flex cursor-pointer items-center gap-3 border-b p-3 last:border-b-0 hover:bg-muted/40"
                                            >
                                                <Checkbox
                                                    checked={selectedDiscoveryPaths.has(project.relative_path)}
                                                    onCheckedChange={() => toggleDiscoveredProject(project.relative_path)}
                                                    disabled={!canMutateProject}
                                                />
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate text-sm font-medium">{project.name}</p>
                                                    <p className="truncate text-xs text-muted-foreground">
                                                        {project.relative_path === "." ? "Root directory" : project.relative_path}
                                                    </p>
                                                </div>
                                                <div className="flex gap-1 text-[10px] uppercase text-muted-foreground">
                                                    {project.has_schematic && <span className="border px-1.5 py-0.5">SCH</span>}
                                                    {project.has_pcb && <span className="border px-1.5 py-0.5">PCB</span>}
                                                </div>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                <p className="text-sm text-muted-foreground">
                                    No unregistered KiCad projects were found on this branch.
                                </p>
                            )}
                        </div>

                        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                            <Button variant="outline" onClick={() => setDiscoveryDialogOpen(false)}>
                                Close
                            </Button>
                            {repositoryDiscovery.new_projects.length > 0 && (
                                <Button
                                    onClick={registerSelectedDiscoveredProjects}
                                    disabled={!canMutateProject || selectedDiscoveryPaths.size === 0 || registeringDiscoveredProjects}
                                >
                                    {registeringDiscoveredProjects
                                        ? "Registering..."
                                        : `Register Selected (${selectedDiscoveryPaths.size})`}
                                </Button>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>
            )}

            {/* Sync Message Banner */}
            {syncMessage && (
                <div className={cn(
                    "px-6 py-2 text-sm border-b",
                    statusMessageIsError
                        ? "bg-red-500/10 border-red-500/20 text-red-500"
                        : "bg-green-500/10 border-green-500/20 text-green-500"
                )}>
                    {syncMessage}
                    <button
                        onClick={() => setSyncMessage(null)}
                        className="ml-2 text-xs underline"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            {/* Version Banner */}
            {currentCommit && (
                <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm">
                        <GitBranch className="h-4 w-4 text-amber-500" />
                        <span className="font-medium">
                            Viewing commit {currentCommit.substring(0, 7)}
                            {commitsBehind > 0 && (
                                <span className="text-muted-foreground ml-2">
                                    ({commitsBehind} {commitsBehind === 1 ? 'commit' : 'commits'} behind latest)
                                </span>
                            )}
                        </span>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleResetToLatest}
                        className="h-7"
                    >
                        <RotateCcw className="h-3 w-3 mr-2" />
                        Return to Latest
                    </Button>
                </div>
            )}

            {discoveryHasChanges && repositoryDiscovery && (
                <div
                    className={cn(
                        "border-b px-6 py-3 text-sm",
                        currentProjectMissing
                            ? "border-red-500/20 bg-red-500/10 text-red-500"
                            : "border-amber-500/20 bg-amber-500/10 text-amber-600"
                    )}
                >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                            <div>
                                {currentProjectMissing && (
                                    <p className="font-medium">
                                        This registered project is not present on the current branch.
                                    </p>
                                )}
                                <p>
                                    {repositoryDiscovery.new_projects.length > 0 &&
                                        `${repositoryDiscovery.new_projects.length} unregistered KiCad project${repositoryDiscovery.new_projects.length === 1 ? "" : "s"} found. `}
                                    {repositoryDiscovery.missing_projects.length > 0 &&
                                        `${repositoryDiscovery.missing_projects.length} registered project${repositoryDiscovery.missing_projects.length === 1 ? "" : "s"} missing on this branch.`}
                                </p>
                            </div>
                        </div>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDiscoveryDialogOpen(true)}
                            className="self-start bg-background/70 md:self-auto"
                        >
                            Review Projects
                        </Button>
                    </div>
                </div>
            )}

            <div className="flex flex-1 overflow-hidden">
                <aside
                    className={cn(
                        "hidden md:block border-r bg-muted/10 p-4 transition-all duration-300 relative",
                        (!sidebarCollapsed || sidebarHovered) ? "w-64" : "w-16"
                    )}
                    onMouseEnter={() => setSidebarHovered(true)}
                    onMouseLeave={() => setSidebarHovered(false)}
                >
                    <div className="absolute top-4 right-2 z-10">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                            className="h-6 w-6 p-0"
                        >
                            {sidebarCollapsed ? (
                                <ChevronRight className="h-4 w-4" />
                            ) : (
                                <ChevronLeft className="h-4 w-4" />
                            )}
                        </Button>
                    </div>

                    <nav className="space-y-1 mt-8">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const isExpanded = !sidebarCollapsed || sidebarHovered;
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => setActiveSection(item.id)}
                                    className={cn(
                                        "w-full flex items-center rounded-md text-sm transition-colors",
                                        isExpanded ? "gap-3 px-3 py-2" : "justify-center py-2",
                                        activeSection === item.id
                                            ? "bg-primary text-primary-foreground"
                                            : "hover:bg-muted text-foreground"
                                    )}
                                    title={!isExpanded ? item.label : undefined}
                                >
                                    <Icon className="h-4 w-4 flex-shrink-0" />
                                    {isExpanded && (
                                        <span className="flex-1 text-left">{item.label}</span>
                                    )}
                                </button>
                            );
                        })}
                    </nav>
                </aside>

                <main className="flex-1 overflow-auto p-6">
                    {activeSection === "overview" && (
                        <div className="space-y-6">
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <span>Last Updated: {project.last_modified}</span>
                            </div>

                            {readme && (
                                <Suspense fallback={<div className="text-sm text-muted-foreground">Loading README...</div>}>
                                    <MarkdownContent
                                        content={readme}
                                        resolveImageSrc={(src) =>
                                            src?.startsWith('http') ? src : `/api/projects/${projectId}/asset/${src}`
                                        }
                                    />
                                </Suspense>
                            )}

                            {!readme && (
                                <p className="text-muted-foreground">No README.md found for this project.</p>
                            )}
                        </div>
                    )}

                    {activeSection === "assets" && (
                        <div>
                            <h2 className="text-2xl font-bold mb-6">Assets Portal</h2>
                            {projectId && (
                                <Suspense fallback={<div className="text-sm text-muted-foreground">Loading assets...</div>}>
                                    <AssetsPortal projectId={projectId} />
                                </Suspense>
                            )}
                        </div>
                    )}

                    {activeSection === "documentation" && (
                        <div>
                            <h2 className="text-2xl font-bold mb-6">Documentation</h2>
                            {projectId && (
                                <Suspense fallback={<div className="text-sm text-muted-foreground">Loading documentation...</div>}>
                                    <DocumentationBrowser projectId={projectId} commit={currentCommit} key={activeSection} />
                                </Suspense>
                            )}
                        </div>
                    )}

                    {activeSection === "history" && (
                        <div>
                            <h2 className="text-2xl font-bold mb-6">History</h2>
                            {projectId && (
                                <Suspense fallback={<div className="text-sm text-muted-foreground">Loading history...</div>}>
                                    <HistoryViewer
                                        key={refreshKey}
                                        projectId={projectId}
                                        onViewCommit={handleViewCommit}
                                        canCompareDiffs={canMutateProject}
                                    />
                                </Suspense>
                            )}
                        </div>
                    )}

                    {visualizerLoaded && ( // Render only if visualizer has been loaded at least once
                        <div
                            className={cn(
                                "h-full flex flex-col",
                                activeSection !== "visualizers" && "hidden" // Hide if not active
                            )}
                        >
                            <h2 className="text-2xl font-bold mb-6">Visualizers</h2>
                            <div className="flex-1 min-h-0">
                                {projectId && (
                                    <Suspense fallback={<div className="text-sm text-muted-foreground">Loading visualizers...</div>}>
                                        <Visualizer projectId={projectId} user={user} />
                                    </Suspense>
                                )}
                            </div>
                        </div>
                    )}

                    {activeSection === "workflows" && (
                        <div>
                            <WorkflowsPanel projectId={projectId!} user={user} canRun={canMutateProject} />
                        </div>
                    )}


                </main>
            </div>
        </div>
    );
}

// Workflows Sub-component
function WorkflowsPanel({ projectId, user, canRun }: { projectId: string, user: User | null, canRun: boolean }) {
    const [runningJob, setRunningJob] = useState<{ id: string, type: string } | null>(null);
    const [logs, setLogs] = useState<string[]>([]);
    const [status, setStatus] = useState<string>("idle");

    useEffect(() => {
        let pollInterval: ReturnType<typeof window.setInterval> | null = null;

        if (runningJob) {
            pollInterval = setInterval(async () => {
                try {
                    const job = await fetchJson<WorkflowJobStatus>(`/api/projects/jobs/${runningJob.id}`);
                    setLogs(job.logs || []);
                    setStatus(job.status);

                    if (job.status === 'completed' || job.status === 'failed') {
                        // Keep logs visible but stop polling after a short delay to ensure final update
                        setTimeout(() => {
                            if (pollInterval) {
                                clearInterval(pollInterval);
                                pollInterval = null;
                            }
                            // Optional: Reset running job after some time? No, let user see result.
                        }, 1000);
                    }
                } catch (e) {
                    console.error("Poll error", e);
                }
            }, 1000);
        }

        return () => {
            if (pollInterval) {
                clearInterval(pollInterval);
            }
        };
    }, [runningJob]);

    const runWorkflow = async (type: string) => {
        if (!canRun) {
            alert("You do not have permission to run workflows.");
            return;
        }
        setLogs([]);
        setStatus("running");
        try {
            const res = await fetchApi(`/api/projects/${projectId}/workflows`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type,
                    author: user?.name || "anonymous"
                })
            });

            if (res.ok) {
                const data = (await res.json()) as WorkflowJobResponse;
                setRunningJob({ id: data.job_id, type });
            } else {
                const message = await readApiError(res, "Failed to start workflow");
                alert(`Error: ${message}`);
                setStatus("idle");
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : "Failed to start workflow";
            alert(message);
            setStatus("idle");
        }
    };

    return (
        <div className="max-w-5xl">
            <h2 className="text-2xl font-bold mb-6">Workflows</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <WorkflowCard
                    title="Design Outputs"
                    desc="Generate Schematics, Netlists, and BOMs."
                    icon={FileText}
                    onClick={() => runWorkflow("design")}
                    disabled={status === "running" || !canRun}
                />
                <WorkflowCard
                    title="Manufacturing Outputs"
                    desc="Generate Gerbers, Drill Files, and Pick & Place."
                    icon={Box}
                    onClick={() => runWorkflow("manufacturing")}
                    disabled={status === "running" || !canRun}
                />
                <WorkflowCard
                    title="3D Renders"
                    desc="Generate Ray-Traced Renders of the PCB."
                    icon={Box}
                    onClick={() => runWorkflow("render")}
                    disabled={status === "running" || !canRun}
                />
            </div>

            {/* Terminal / Logs Area */}
            {runningJob && (
                <div className="bg-zinc-950 rounded-lg border border-zinc-800 p-4 font-mono text-xs md:text-sm h-96 overflow-auto shadow-inner text-zinc-300">
                    <div className="flex items-center justify-between mb-2 text-zinc-500 border-b border-zinc-800 pb-2">
                        <span>Job: {runningJob.type.toUpperCase()} ({status})</span>
                        {status === 'running' && <span className="animate-pulse text-amber-500">Running...</span>}
                        {status === 'completed' && <span className="text-green-500">Completed</span>}
                        {status === 'failed' && <span className="text-red-500">Failed</span>}
                    </div>
                    <div className="space-y-1">
                        {logs.map((log, i) => (
                            <div key={i} className="break-all whitespace-pre-wrap">{log}</div>
                        ))}
                        {logs.length === 0 && <span className="text-zinc-600">Initializing...</span>}
                    </div>
                </div>
            )}
        </div>
    );
}

interface WorkflowCardProps {
    title: string;
    desc: string;
    icon: ComponentType<{ className?: string }>;
    onClick: () => void;
    disabled: boolean;
}

function WorkflowCard({ title, desc, icon: Icon, onClick, disabled }: WorkflowCardProps) {
    return (
        <button
            onClick={onClick}
            disabled={disabled}
            className="flex flex-col items-start p-6 rounded-lg border bg-card text-card-foreground shadow-sm hover:border-primary/50 transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed"
        >
            <div className="p-2 bg-primary/10 rounded-md mb-4 text-primary">
                <Icon className="h-6 w-6" />
            </div>
            <h3 className="font-semibold mb-1">{title}</h3>
            <p className="text-sm text-muted-foreground">{desc}</p>
        </button>
    );
}
