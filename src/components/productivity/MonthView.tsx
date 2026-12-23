"use client";

import { format } from "date-fns";
import type { Section, TeamTaskItem } from "@/lib/productivity/types";
import { SECTIONS_ORDER } from "./constants";
import { monthDays, monthGridOffset, toDateKey } from "./period";
import { SectionBucketsGrid } from "./SectionBucket";
import { TaskItemRow } from "./TaskItemRow";

export function MonthView({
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
  const days = monthDays(anchor);
  const offset = monthGridOffset(anchor);
  const bigDates = items.filter((i) => i.kind === "big_date" && i.big_date);

  const byDate = new Map<string, TeamTaskItem[]>();
  for (const item of bigDates) {
    const key = item.big_date!;
    const list = byDate.get(key) ?? [];
    list.push(item);
    byDate.set(key, list);
  }

  const itemsBySection = Object.fromEntries(
    SECTIONS_ORDER.map((section) => [
      section,
      items.filter((i) => i.section === section && i.kind !== "big_date"),
    ]),
  ) as Record<Section, TeamTaskItem[]>;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-3">
        <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-[#8b949e]">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: offset }).map((_, i) => (
            <div
              key={`pad-${i}`}
              className="min-h-[72px] rounded-md border border-transparent"
            />
          ))}
          {days.map((day) => {
            const key = toDateKey(day);
            const dayItems = byDate.get(key) ?? [];
            return (
              <div
                key={key}
                className="min-h-[72px] rounded-md border border-[#30363d] bg-[#0d1117] p-1.5"
              >
                <div className="mb-1 text-[11px] font-medium text-[#8b949e]">
                  {format(day, "d")}
                </div>
                <div className="space-y-0.5">
                  {dayItems.slice(0, 3).map((item) => (
                    <TaskItemRow
                      key={item.id}
                      item={item}
                      onToggle={onToggle}
                      onOpen={onOpen}
                      compact
                    />
                  ))}
                  {dayItems.length > 3 ? (
                    <p className="px-1 text-[10px] text-[#8b949e]">
                      +{dayItems.length - 3} more
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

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
