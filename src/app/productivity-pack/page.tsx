"use client";

import { useMemo, useState } from "react";
import { DayView } from "@/components/productivity/DayView";
import { MonthView } from "@/components/productivity/MonthView";
import { ProductivityHeader } from "@/components/productivity/ProductivityHeader";
import { TaskEditSheet } from "@/components/productivity/TaskEditSheet";
import { WeekView } from "@/components/productivity/WeekView";
import type { ViewMode } from "@/components/productivity/constants";
import {
  horizonForView,
  periodStartFor,
  shiftAnchor,
  todayInCt,
} from "@/components/productivity/period";
import {
  ProductivityApiError,
  useCreateItem,
  usePatchItem,
  useProductivityItems,
  useToggleDone,
  type ProductivityFilters,
} from "@/components/productivity/use-productivity-items";
import type { Section, TeamTaskItem } from "@/lib/productivity/types";

export default function ProductivityPackPage() {
  const [view, setView] = useState<ViewMode>("week");
  const [anchor, setAnchor] = useState<Date>(() => todayInCt());
  const [ownerKey, setOwnerKey] = useState("all");
  const [status, setStatus] = useState("all");
  const [priority, setPriority] = useState("all");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [editing, setEditing] = useState<TeamTaskItem | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const periodStart = periodStartFor(view, anchor);
  const horizon = horizonForView(view);

  const filters: ProductivityFilters = useMemo(
    () => ({
      horizon,
      period_start: periodStart,
      owner_key: ownerKey,
      status,
      priority,
      include_completed: includeCompleted,
    }),
    [horizon, periodStart, ownerKey, status, priority, includeCompleted],
  );

  const { data, isLoading, isError, error, isFetching } =
    useProductivityItems(filters);
  const toggleDone = useToggleDone(filters);
  const createItem = useCreateItem(filters);
  const patchItem = usePatchItem(filters);

  const items = data?.items ?? [];

  const botOwners = useMemo(() => {
    const keys = new Set<string>();
    for (const item of items) {
      if (item.owner_type === "bot") keys.add(item.owner_key);
    }
    return Array.from(keys).sort();
  }, [items]);

  function handleToggle(item: TeamTaskItem) {
    setConflictNotice(null);
    toggleDone.mutate(
      { item },
      {
        onError: (err) => {
          if (err instanceof ProductivityApiError && err.status === 409) {
            setConflictNotice(
              "Someone else updated this task. Board refreshed — try again.",
            );
          } else {
            setConflictNotice(
              err instanceof Error ? err.message : "Failed to update task",
            );
          }
        },
      },
    );
  }

  async function handleQuickAdd(title: string, section: Section) {
    setConflictNotice(null);
    await createItem.mutateAsync({
      title,
      section,
      horizon,
      period_start: periodStart,
      owner_key: ownerKey,
    });
  }

  function handleViewChange(next: ViewMode) {
    setView(next);
    // Keep the same calendar day; period_start recalculates from anchor.
  }

  return (
    <div className="space-y-6">
      <ProductivityHeader
        view={view}
        onViewChange={handleViewChange}
        anchor={anchor}
        onPrev={() => setAnchor((a) => shiftAnchor(view, a, -1))}
        onNext={() => setAnchor((a) => shiftAnchor(view, a, 1))}
        onToday={() => setAnchor(todayInCt())}
        ownerKey={ownerKey}
        onOwnerChange={setOwnerKey}
        status={status}
        onStatusChange={setStatus}
        priority={priority}
        onPriorityChange={setPriority}
        includeCompleted={includeCompleted}
        onIncludeCompletedChange={setIncludeCompleted}
        botOwners={botOwners}
      />

      {conflictNotice ? (
        <div
          role="alert"
          className="rounded-lg border border-[#d29922]/40 bg-[#d29922]/10 px-3 py-2 text-sm text-[#d29922]"
        >
          {conflictNotice}
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => setConflictNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-8 text-sm text-[#8b949e]">
          Loading productivity items…
        </div>
      ) : null}

      {isError ? (
        <div className="rounded-lg border border-[#f85149]/40 bg-[#f85149]/10 p-4 text-sm text-[#f85149]">
          {error instanceof Error
            ? error.message
            : "Failed to load productivity items"}
        </div>
      ) : null}

      {!isLoading && !isError ? (
        <>
          <div className="flex items-center justify-between text-xs text-[#8b949e]">
            <span>
              {items.length} item{items.length === 1 ? "" : "s"} · {horizon} ·{" "}
              {periodStart}
            </span>
            {isFetching ? <span>Refreshing…</span> : <span>Live · 30s</span>}
          </div>

          {view === "month" ? (
            <MonthView
              anchor={anchor}
              items={items}
              onToggle={handleToggle}
              onOpen={setEditing}
              onQuickAdd={handleQuickAdd}
              isAdding={createItem.isPending}
            />
          ) : null}
          {view === "week" ? (
            <WeekView
              anchor={anchor}
              items={items}
              onToggle={handleToggle}
              onOpen={setEditing}
              onQuickAdd={handleQuickAdd}
              isAdding={createItem.isPending}
            />
          ) : null}
          {view === "day" ? (
            <DayView
              items={items}
              onToggle={handleToggle}
              onOpen={setEditing}
              onQuickAdd={handleQuickAdd}
              isAdding={createItem.isPending}
            />
          ) : null}
        </>
      ) : null}

      <TaskEditSheet
        item={editing}
        open={editing != null}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null);
            setSheetError(null);
          }
        }}
        isSaving={patchItem.isPending}
        saveError={sheetError}
        onSave={async (vars) => {
          setSheetError(null);
          try {
            await patchItem.mutateAsync(vars);
            setEditing(null);
          } catch (err) {
            if (err instanceof ProductivityApiError && err.status === 409) {
              setSheetError(
                "Version conflict — refresh and try again (another edit landed first).",
              );
              if (err.item) setEditing(err.item);
            } else {
              setSheetError(
                err instanceof Error ? err.message : "Failed to save",
              );
            }
          }
        }}
      />
    </div>
  );
}
