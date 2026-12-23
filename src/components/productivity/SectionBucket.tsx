"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { Section, TeamTaskItem } from "@/lib/productivity/types";
import { SECTION_LABELS } from "./constants";
import { TaskItemRow } from "./TaskItemRow";

export function SectionBucket({
  section,
  items,
  onToggle,
  onOpen,
  onQuickAdd,
  isAdding = false,
}: {
  section: Section;
  items: TeamTaskItem[];
  onToggle: (item: TeamTaskItem) => void;
  onOpen: (item: TeamTaskItem) => void;
  onQuickAdd: (title: string, section: Section) => Promise<void> | void;
  isAdding?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const title = draft.trim();
    if (!title) return;
    setError(null);
    try {
      await onQuickAdd(title, section);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add item");
    }
  }

  return (
    <section className="flex min-h-[140px] flex-col rounded-lg border border-[#30363d] bg-[#161b22]">
      <header className="border-b border-[#30363d] px-3 py-2">
        <h3 className="text-xs font-semibold tracking-[0.14em] text-[#e6edf3]">
          {SECTION_LABELS[section]}
        </h3>
        <p className="text-[10px] text-[#8b949e]">{items.length} items</p>
      </header>

      <div className="flex-1 space-y-0.5 px-2 py-2">
        {items.length === 0 ? (
          <p className="px-1.5 py-3 text-xs text-[#8b949e]">No items yet</p>
        ) : (
          items.map((item) => (
            <TaskItemRow
              key={item.id}
              item={item}
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))
        )}
      </div>

      <form
        className="border-t border-[#30363d] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex gap-1.5">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Quick add…"
            disabled={isAdding}
            className="h-8 border-[#30363d] bg-[#0d1117] text-sm text-[#e6edf3] placeholder:text-[#8b949e]"
          />
          <Button
            type="submit"
            size="icon-sm"
            disabled={isAdding || !draft.trim()}
            className="shrink-0 bg-[#238636] text-white hover:bg-[#2ea043]"
            aria-label={`Add to ${SECTION_LABELS[section]}`}
          >
            <Plus className="size-4" />
          </Button>
        </div>
        {error ? <p className="mt-1 text-xs text-[#f85149]">{error}</p> : null}
      </form>
    </section>
  );
}

export function SectionBucketsGrid({
  itemsBySection,
  onToggle,
  onOpen,
  onQuickAdd,
  isAdding,
}: {
  itemsBySection: Record<Section, TeamTaskItem[]>;
  onToggle: (item: TeamTaskItem) => void;
  onOpen: (item: TeamTaskItem) => void;
  onQuickAdd: (title: string, section: Section) => Promise<void> | void;
  isAdding?: boolean;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {(Object.keys(itemsBySection) as Section[]).map((section) => (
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
  );
}
