import { Project } from "@/types/project";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CalendarDays, Box, GitBranch, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import React from "react";

interface ProjectCardProps {
    project: Project;
    compact?: boolean;
    selected?: boolean;
    onClick?: () => void;
    onDoubleClick?: () => void;
    onDelete?: () => void;
    showDelete?: boolean;
    searchQuery?: string;
    actions?: React.ReactNode;
    selectionEnabled?: boolean;
    selectionSelected?: boolean;
    onSelectionChange?: (selected: boolean) => void;
}

// Highlight matched text in search results
function highlightMatch(text: string, query: string): React.ReactNode {
    if (!query || !query.trim()) return text;

    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();
    const index = lowerText.indexOf(lowerQuery);

    if (index === -1) return text;

    return (
        <>
            {text.slice(0, index)}
            <mark className="bg-yellow-200 dark:bg-yellow-800 px-0.5 rounded text-inherit">
                {text.slice(index, index + query.length)}
            </mark>
            {text.slice(index + query.length)}
        </>
    );
}

export function ProjectCard({
    project,
    compact,
    selected,
    onClick,
    onDoubleClick,
    onDelete,
    showDelete,
    searchQuery = "",
    actions,
    selectionEnabled,
    selectionSelected,
    onSelectionChange,
}: ProjectCardProps) {
    const navigate = useNavigate();

    const thumbnailUrl = project.thumbnail_url ? project.thumbnail_url : null;

    // Helper function to get display name
    const getDisplayName = (project: Project) => {
        return project.display_name || project.name;
    };

    const handleClick = () => {
        if (onClick) {
            onClick();
        } else {
            navigate(`/project/${project.id}`);
        }
    };

    const displayName = getDisplayName(project);
    const description = project.description || "No description available.";
    const parentRepo = project.parent_repo;
    const branchLabel = project.current_branch || (project.current_commit ? `detached ${project.current_commit}` : null);
    const branchCount = project.branch_count ?? 0;
    const branchMeta = branchLabel
        ? `${branchLabel}${branchCount > 1 ? ` · ${branchCount} branches` : branchCount === 1 ? " · only branch" : ""}${project.is_dirty ? " · dirty" : ""}`
        : null;
    const selectionControl = selectionEnabled && onSelectionChange ? (
        <div
            className="pointer-events-auto flex h-7 w-7 shrink-0 items-center justify-center border bg-background/90 shadow-sm backdrop-blur-sm"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <Checkbox
                checked={Boolean(selectionSelected)}
                onCheckedChange={(checked) => onSelectionChange(checked === true)}
                aria-label={`Select ${displayName}`}
            />
        </div>
    ) : null;

    if (compact) {
        return (
            <Card
                className={`overflow-hidden transition-all cursor-pointer group bg-card border shadow-sm ${selected ? "border-primary shadow-md" : "hover:border-primary/50 hover:shadow-md"}`}
                onClick={handleClick}
                onDoubleClick={onDoubleClick}
            >
                <div className="relative flex items-center gap-3 p-3">
                    {selectionControl}
                    <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0 overflow-hidden">
                        {thumbnailUrl ? (
                            <img src={thumbnailUrl} alt={displayName} className="w-full h-full object-cover" />
                        ) : (
                            <Box className="h-6 w-6 opacity-20" />
                        )}
                    </div>
                    <div className="min-w-0">
                        <h3 className="font-medium text-sm truncate">
                            {highlightMatch(displayName, searchQuery)}
                        </h3>
                        <p className="text-xs text-muted-foreground truncate">
                            {branchMeta ? `${branchMeta} · ` : ""}{project.last_modified}
                        </p>
                    </div>
                </div>
            </Card>
        );
    }

    return (
        <Card
            className={`overflow-hidden transition-all cursor-pointer group bg-card border shadow-sm ${selectionSelected ? "ring-2 ring-primary/60" : ""} ${selected ? "border-primary shadow-md" : "hover:border-primary/50 hover:shadow-md"}`}
            onClick={handleClick}
            onDoubleClick={onDoubleClick}
        >
            <div className="aspect-video w-full overflow-hidden bg-muted relative border-b">
                {thumbnailUrl ? (
                    <img
                        src={thumbnailUrl}
                        alt={displayName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                ) : (
                    <div className="flex items-center justify-center h-full text-muted-foreground bg-muted/30">
                        <Box className="h-10 w-10 opacity-20" />
                    </div>
                )}
                <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2">
                    {selectionControl ?? <span className="h-7 w-7 shrink-0" aria-hidden="true" />}
                    <div className="pointer-events-auto flex min-w-0 max-w-[calc(100%-2.25rem)] items-center justify-end gap-1">
                        {parentRepo && (
                            <Badge
                                variant="secondary"
                                className="h-7 min-w-0 max-w-[min(15rem,calc(100%-4.75rem))] justify-start border bg-background/90 px-2 text-xs backdrop-blur-sm"
                            >
                                <span className="truncate">{highlightMatch(parentRepo, searchQuery)}</span>
                            </Badge>
                        )}
                        <Badge
                            variant="secondary"
                            className="h-7 shrink-0 border bg-background/90 px-2 text-xs backdrop-blur-sm"
                        >
                            Git
                        </Badge>
                        {actions ? (
                            <div
                                className="shrink-0"
                                onClick={(event) => event.stopPropagation()}
                                onPointerDown={(event) => event.stopPropagation()}
                            >
                                {actions}
                            </div>
                        ) : null}
                        {showDelete && onDelete && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 shrink-0 border bg-background/90 backdrop-blur-sm hover:bg-destructive hover:text-destructive-foreground"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onDelete();
                                }}
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            <CardContent className="p-4">
                <h3 className="font-semibold text-lg tracking-tight mb-1 group-hover:text-primary transition-colors truncate">
                    {highlightMatch(displayName, searchQuery)}
                </h3>
                <p className="text-sm text-muted-foreground line-clamp-2 min-h-[2.5rem]">
                    {highlightMatch(description, searchQuery)}
                </p>
            </CardContent>

            <CardFooter className="p-4 pt-0 border-t-0 text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex min-w-0 items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5 flex-shrink-0" />
                    <span className="truncate">Updated {project.last_modified}</span>
                </span>
                {branchMeta && (
                    <span className="flex min-w-0 items-center gap-1.5">
                        <GitBranch className="h-3.5 w-3.5 flex-shrink-0" />
                        <span className="truncate">{branchMeta}</span>
                    </span>
                )}
            </CardFooter>
        </Card>
    );
}
