"use client";

import type { Section, TeamTaskItem } from "@/lib/productivity/types";
import { DAY_SLOT_TIMES, SECTIONS_ORDER, SECTION_LABELS } from "./constants";
import { SectionBucket } from "./SectionBucket";
import { TaskItemRow } from "./TaskItemRow";

export function DayView({
  items,
  onToggle,
  onOpen,
  onQuickAdd,
  isAdding,
}: {
  items: TeamTaskItem[];
  onToggle: (item: TeamTaskItem) => void;
  onOpen: (item: TeamTaskItem) => void;
  onQuickAdd: (title: string, section: Section) => Promise<void> | void;
  isAdding?: boolean;
}) {
  const focusItems = [1, 2, 3]
    .map((rank) => items.find((i) => i.focus_rank === rank) ?? null)
    .filter((i): i is TeamTaskItem => i != null);

  const itemsBySection = Object.fromEntries(
    SECTIONS_ORDER.map((section) => [
      section,
      items.filter((i) => i.section === section),
    ]),
  ) as Record<Section, TeamTaskItem[]>;

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-3">
        <h2 className="mb-3 text-xs font-semibold tracking-[0.14em] text-[#e6edf3]">
          TOP 3 FOCUS
        </h2>
        {focusItems.length === 0 ? (
          <p className="text-sm text-[#8b949e]">
            No focus ranks set for this day. Open a task and set Focus 1–3.
          </p>
        ) : (
          <div className="grid gap-2 md:grid-cols-3">
            {[1, 2, 3].map((rank) => {
              const item = items.find((i) => i.focus_rank === rank);
              return (
                <div
                  key={rank}
                  className="rounded-md border border-[#30363d] bg-[#0d1117] p-2"
                >
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#3fb950]">
                    Focus #{rank}
                  </p>
                  {item ? (
                    <TaskItemRow
                      item={item}
                      onToggle={onToggle}
                      onOpen={onOpen}
                    />
                  ) : (
                    <p className="px-1 py-2 text-xs text-[#8b949e]">Empty</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_180px]">
        <div className="grid gap-3 md:grid-cols-2">
          {SECTIONS_ORDER.map((section) => (
            <SectionBucket
              key={section}
              section={section}
              items={itemsBySection[section]}
              onToggle={onToggle}
              onOpen={onOpen}
              onQuickAdd={onQuickAdd}
              isAdding={isAdding}
            />
          ))}
        </div>

        <aside className="rounded-lg border border-[#30363d] bg-[#161b22] p-3">
          <h3 className="mb-3 text-xs font-semibold tracking-[0.14em] text-[#8b949e]">
            TIME BLOCKS
          </h3>
          <ul className="space-y-4">
            {DAY_SLOT_TIMES.map((slot, idx) => {
              const section = SECTIONS_ORDER[idx];
              const slotted = items.filter(
                (i) =>
                  i.slot_time === slot ||
                  (i.slot_time == null && i.section === section),
              );
              return (
                <li key={slot}>
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-[#e6edf3]">
                      {slot}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-[#8b949e]">
                      {SECTION_LABELS[section]}
                    </span>
                  </div>
                  <div className="space-y-0.5 border-l border-[#30363d] pl-2">
                    {slotted.slice(0, 4).map((item) => (
                      <TaskItemRow
                        key={item.id}
                        item={item}
                        onToggle={onToggle}
                        onOpen={onOpen}
                        compact
                      />
                    ))}
                    {slotted.length === 0 ? (
                      <p className="text-xs text-[#8b949e]">—</p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
