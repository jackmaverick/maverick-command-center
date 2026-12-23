"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TeamTaskItem } from "@/lib/productivity/types";
import { OwnerBadge } from "./OwnerBadge";
import { PRIORITY_COLORS } from "./constants";

export function TaskItemRow({
  item,
  onToggle,
  onOpen,
  compact = false,
}: {
  item: TeamTaskItem;
  onToggle: (item: TeamTaskItem) => void;
  onOpen: (item: TeamTaskItem) => void;
  compact?: boolean;
}) {
  const done = item.status === "done";
  const dropped = item.status === "dropped";

  return (
    <div
      className={cn(
        "group flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-[#21262d]/80",
        compact && "py-1",
      )}
    >
      <button
        type="button"
        aria-label={done ? `Mark "${item.title}" open` : `Mark "${item.title}" done`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle(item);
        }}
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
          done
            ? "border-[#3fb950] bg-[#3fb950] text-[#0d1117]"
            : "border-[#8b949e] bg-transparent hover:border-[#58a6ff]",
        )}
      >
        {done ? <Check className="size-3" strokeWidth={3} /> : null}
      </button>

      <button
        type="button"
        onClick={() => onOpen(item)}
        className="min-w-0 flex-1 text-left"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              "text-sm leading-snug text-[#e6edf3]",
              done && "text-[#8b949e] line-through",
              dropped && "text-[#8b949e] italic",
            )}
          >
            {item.title}
          </span>
          {item.kind === "big_date" ? (
            <span className="rounded bg-[#d29922]/15 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#d29922]">
              Big date
            </span>
          ) : null}
          {item.focus_rank != null ? (
            <span className="rounded bg-[#238636]/20 px-1 py-0.5 text-[10px] font-semibold text-[#3fb950]">
              Focus #{item.focus_rank}
            </span>
          ) : null}
        </div>
        {!compact ? (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <OwnerBadge ownerType={item.owner_type} ownerKey={item.owner_key} />
            <span
              className={cn(
                "text-[10px] font-medium uppercase",
                PRIORITY_COLORS[item.priority],
              )}
            >
              {item.priority}
            </span>
            {item.due_date ? (
              <span className="text-[10px] text-[#8b949e]">due {item.due_date}</span>
            ) : null}
            {item.scheduled_date ? (
              <span className="text-[10px] text-[#8b949e]">
                sched {item.scheduled_date}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="mt-0.5">
            <OwnerBadge ownerType={item.owner_type} ownerKey={item.owner_key} />
          </div>
        )}
      </button>
    </div>
  );
}
