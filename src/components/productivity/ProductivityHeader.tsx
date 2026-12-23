"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HUMAN_OWNER_KEYS, PRIORITIES, STATUSES } from "@/lib/productivity/types";
import type { ViewMode } from "./constants";
import { HUMAN_OWNER_OPTIONS, STATUS_LABELS } from "./constants";
import { periodLabel } from "./period";

export function ProductivityHeader({
  view,
  onViewChange,
  anchor,
  onPrev,
  onNext,
  onToday,
  ownerKey,
  onOwnerChange,
  status,
  onStatusChange,
  priority,
  onPriorityChange,
  includeCompleted,
  onIncludeCompletedChange,
  botOwners,
}: {
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  anchor: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  ownerKey: string;
  onOwnerChange: (value: string) => void;
  status: string;
  onStatusChange: (value: string) => void;
  priority: string;
  onPriorityChange: (value: string) => void;
  includeCompleted: boolean;
  onIncludeCompletedChange: (value: boolean) => void;
  botOwners: string[];
}) {
  const views: ViewMode[] = ["month", "week", "day"];

  const ownerOptions = [
    { value: "all", label: "All owners" },
    ...HUMAN_OWNER_OPTIONS,
    ...botOwners
      .filter((slug) => !(HUMAN_OWNER_KEYS as readonly string[]).includes(slug))
      .map((slug) => ({ value: slug, label: `Bot · ${slug}` })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#e6edf3]">Productivity Pack</h1>
          <p className="text-sm text-[#8b949e]">
            Shared Month / Week / Day boards for the Maverick team — business
            tasks only (v1).
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#30363d] bg-[#161b22] p-1">
          {views.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onViewChange(v)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize transition-colors ${
                view === v
                  ? "bg-[#58a6ff]/15 text-[#58a6ff]"
                  : "text-[#8b949e] hover:text-[#e6edf3]"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-lg border border-[#30363d] bg-[#161b22] p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={onPrev}
            className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
            aria-label="Previous period"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToday}
            className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={onNext}
            className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
            aria-label="Next period"
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="ml-1 text-sm font-medium text-[#e6edf3]">
            {periodLabel(view, anchor)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={ownerKey} onValueChange={onOwnerChange}>
            <SelectTrigger
              size="sm"
              className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
            >
              <SelectValue placeholder="Owner" />
            </SelectTrigger>
            <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
              {ownerOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={status} onValueChange={onStatusChange}>
            <SelectTrigger
              size="sm"
              className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
            >
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
              <SelectItem value="all">All statuses</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={priority} onValueChange={onPriorityChange}>
            <SelectTrigger
              size="sm"
              className="border-[#30363d] bg-[#0d1117] text-[#e6edf3]"
            >
              <SelectValue placeholder="Priority" />
            </SelectTrigger>
            <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
              <SelectItem value="all">All priorities</SelectItem>
              {PRIORITIES.map((p) => (
                <SelectItem key={p} value={p} className="capitalize">
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#30363d] bg-[#0d1117] px-2.5 py-1.5 text-xs text-[#e6edf3]">
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => onIncludeCompletedChange(e.target.checked)}
              className="size-3.5 rounded border-[#30363d] accent-[#58a6ff]"
            />
            Show completed
          </label>
        </div>
      </div>
    </div>
  );
}
