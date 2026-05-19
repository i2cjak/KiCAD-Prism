import { Folder, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";

interface WorkspaceBulkActionBarProps {
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  disabled: boolean;
  onSelectVisible: () => void;
  onClear: () => void;
  onMove: () => void;
  onDelete: () => void;
}

export function WorkspaceBulkActionBar({
  selectedCount,
  visibleCount,
  allVisibleSelected,
  disabled,
  onSelectVisible,
  onClear,
  onMove,
  onDelete,
}: WorkspaceBulkActionBarProps) {
  if (selectedCount === 0) {
    return null;
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2 shadow-sm">
      <div className="flex min-w-0 items-center gap-2">
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClear} disabled={disabled} aria-label="Clear selection">
          <X className="h-4 w-4" />
        </Button>
        <p className="text-sm font-medium">{selectedCount} selected</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {visibleCount > 0 && (
          <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={onSelectVisible} disabled={disabled}>
            {allVisibleSelected ? "Page Selected" : "Select Page"}
          </Button>
        )}
        <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={onMove} disabled={disabled}>
          <Folder className="h-3.5 w-3.5" />
          Move
        </Button>
        <Button variant="destructive" size="sm" className="h-7 px-2 text-[11px]" onClick={onDelete} disabled={disabled}>
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      </div>
    </div>
  );
}
