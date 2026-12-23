"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { format } from "date-fns";
import type { Section, TeamTaskItem } from "@/lib/productivity/types";
import { SECTIONS_ORDER, WEEKDAY_LABELS } from "./constants";
import { toDateKey, weekMonSat, weekSunday } from "./period";
import { SectionBucketsGrid } from "./SectionBucket";
import { TaskItemRow } from "./TaskItemRow";

function itemDateKey(item: TeamTaskItem): string | null {
  return item.scheduled_date ?? item.due_date ?? item.big_date ?? null;
}

export function WeekView({
  anchor,
  items,
  onToggle,
  onOpen,
  onQuickAdd,
  isAdding,
}: {
  anchor: Date;
  items: TeamTaskItem[];
  onToggle: (item: TeamTaskItem) => void;
  onOpen: (item: TeamTaskItem) => void;
  onQuickAdd: (title: string, section: Section) => Promise<void> | void;
  isAdding?: boolean;
}) {
  const days = weekMonSat(anchor);
  const sunday = weekSunday(anchor);
  const sundayKey = toDateKey(sunday);

  const byDate = new Map<string, TeamTaskItem[]>();
  for (const item of items) {
    const key = itemDateKey(item);
    if (!key) continue;
    const list = byDate.get(key) ?? [];
    list.push(item);
    byDate.set(key, list);
  }

  const sundayItems = byDate.get(sundayKey) ?? [];
  const [sundayOpen, setSundayOpen] = useState(false);

  const itemsBySection = Object.fromEntries(
    SECTIONS_ORDER.map((section) => [
      section,
      items.filter((i) => i.section === section),
    ]),
  ) as Record<Section, TeamTaskItem[]>;

  return (
    <div className="space-y-6">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {days.map((day, idx) => {
          const key = toDateKey(day);
          const dayItems = byDate.get(key) ?? [];
          return (
            <div
              key={key}
              className="min-h-[140px] rounded-lg border border-[#30363d] bg-[#161b22] p-3"
            >
              <div className="mb-2 flex items-baseline justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#e6edf3]">
                  {WEEKDAY_LABELS[idx]}
                </h3>
                <span className="text-[11px] text-[#8b949e]">
                  {format(day, "MMM d")}
                </span>
              </div>
              <div className="space-y-0.5">
                {dayItems.length === 0 ? (
                  <p className="text-xs text-[#8b949e]">—</p>
                ) : (
                  dayItems.map((item) => (
                    <TaskItemRow
                      key={item.id}
                      item={item}
                      onToggle={onToggle}
                      onOpen={onOpen}
                      compact
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {sundayItems.length > 0 ? (
        <div className="rounded-lg border border-dashed border-[#30363d] bg-[#0d1117]">
          <button
            type="button"
            onClick={() => setSundayOpen((v) => !v)}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#8b949e] hover:text-[#e6edf3]"
          >
            {sundayOpen ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4" />
            )}
            <span className="font-semibold uppercase tracking-[0.12em]">
              Sunday overflow
            </span>
            <span className="text-xs">
              {format(sunday, "MMM d")} · {sundayItems.length} item
              {sundayItems.length === 1 ? "" : "s"}
            </span>
          </button>
          {sundayOpen ? (
            <div className="space-y-0.5 border-t border-[#30363d] px-2 py-2">
              {sundayItems.map((item) => (
                <TaskItemRow
                  key={item.id}
                  item={item}
                  onToggle={onToggle}
                  onOpen={onOpen}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <SectionBucketsGrid
        itemsBySection={itemsBySection}
        onToggle={onToggle}
        onOpen={onOpen}
        onQuickAdd={onQuickAdd}
        isAdding={isAdding}
      />
    </div>
  );
}
