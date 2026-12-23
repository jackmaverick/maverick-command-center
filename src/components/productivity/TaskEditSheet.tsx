"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  HORIZONS,
  HUMAN_OWNER_KEYS,
  PRIORITIES,
  SECTIONS,
  STATUSES,
  type Horizon,
  type OwnerType,
  type Priority,
  type Section,
  type Status,
  type TeamTaskItem,
} from "@/lib/productivity/types";
import {
  HUMAN_OWNER_OPTIONS,
  SECTION_LABELS,
  STATUS_LABELS,
} from "./constants";
import type { PatchItemVars } from "./use-productivity-items";

type FormState = {
  title: string;
  details: string;
  owner_type: OwnerType;
  owner_key: string;
  priority: Priority;
  status: Status;
  horizon: Horizon;
  section: Section;
  big_date: string;
  due_date: string;
  scheduled_date: string;
  slot_time: string;
  focus_rank: string;
};

function toForm(item: TeamTaskItem): FormState {
  return {
    title: item.title,
    details: item.details ?? "",
    owner_type: item.owner_type,
    owner_key: item.owner_key,
    priority: item.priority,
    status: item.status,
    horizon: item.horizon,
    section: item.section,
    big_date: item.big_date ?? "",
    due_date: item.due_date ?? "",
    scheduled_date: item.scheduled_date ?? "",
    slot_time: item.slot_time ?? "",
    focus_rank: item.focus_rank == null ? "" : String(item.focus_rank),
  };
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function TaskEditSheet({
  item,
  open,
  onOpenChange,
  onSave,
  isSaving,
  saveError,
}: {
  item: TeamTaskItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (vars: PatchItemVars) => Promise<void>;
  isSaving?: boolean;
  saveError?: string | null;
}) {
  const [form, setForm] = useState<FormState | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setForm(toForm(item));
      setLocalError(null);
    } else {
      setForm(null);
    }
  }, [item]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleSave() {
    if (!item || !form) return;
    if (!form.title.trim()) {
      setLocalError("Title is required");
      return;
    }
    if (
      form.owner_type === "human" &&
      !(HUMAN_OWNER_KEYS as readonly string[]).includes(form.owner_key)
    ) {
      setLocalError("Pick a valid human owner");
      return;
    }

    const focusRank =
      form.focus_rank === ""
        ? null
        : Number.parseInt(form.focus_rank, 10);

    if (
      focusRank != null &&
      (Number.isNaN(focusRank) || focusRank < 1 || focusRank > 3)
    ) {
      setLocalError("Focus rank must be 1, 2, or 3 (or empty)");
      return;
    }

    setLocalError(null);
    await onSave({
      id: item.id,
      expected_version: item.version,
      patch: {
        title: form.title.trim(),
        details: emptyToNull(form.details),
        owner_type: form.owner_type,
        owner_key: form.owner_key.trim().toLowerCase(),
        priority: form.priority,
        status: form.status,
        horizon: form.horizon,
        section: form.section,
        big_date: emptyToNull(form.big_date),
        due_date: emptyToNull(form.due_date),
        scheduled_date: emptyToNull(form.scheduled_date),
        slot_time: emptyToNull(form.slot_time),
        focus_rank: focusRank,
      },
    });
  }

  const fieldClass =
    "border-[#30363d] bg-[#0d1117] text-sm text-[#e6edf3] placeholder:text-[#8b949e]";
  const labelClass = "mb-1 block text-xs font-medium text-[#8b949e]";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="h-dvh w-full gap-0 overflow-y-auto border-[#30363d] bg-[#0d1117] sm:max-w-md"
      >
        <SheetHeader className="border-b border-[#30363d]">
          <SheetTitle className="text-[#e6edf3]">Edit task</SheetTitle>
          <SheetDescription className="text-[#8b949e]">
            Update fields and save. Writes use optimistic concurrency via{" "}
            <code className="text-[#58a6ff]">expected_version</code>.
          </SheetDescription>
        </SheetHeader>

        {item && form ? (
          <div className="space-y-4 px-4 py-4">
            <div>
              <label className={labelClass} htmlFor="pp-title">
                Title
              </label>
              <Input
                id="pp-title"
                value={form.title}
                onChange={(e) => update("title", e.target.value)}
                className={fieldClass}
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="pp-details">
                Details
              </label>
              <textarea
                id="pp-details"
                value={form.details}
                onChange={(e) => update("details", e.target.value)}
                rows={4}
                className={`w-full rounded-md border px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 ${fieldClass}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Owner type</label>
                <Select
                  value={form.owner_type}
                  onValueChange={(v) => {
                    const next = v as OwnerType;
                    update("owner_type", next);
                    if (next === "human" && !(HUMAN_OWNER_KEYS as readonly string[]).includes(form.owner_key)) {
                      update("owner_key", "jack");
                    }
                  }}
                >
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                    <SelectItem value="human">Human</SelectItem>
                    <SelectItem value="bot">Bot</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className={labelClass} htmlFor="pp-owner-key">
                  Owner key
                </label>
                {form.owner_type === "human" ? (
                  <Select
                    value={form.owner_key}
                    onValueChange={(v) => update("owner_key", v)}
                  >
                    <SelectTrigger className={fieldClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                      {HUMAN_OWNER_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="pp-owner-key"
                    value={form.owner_key}
                    onChange={(e) => update("owner_key", e.target.value)}
                    placeholder="metrics-chief"
                    className={fieldClass}
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Priority</label>
                <Select
                  value={form.priority}
                  onValueChange={(v) => update("priority", v as Priority)}
                >
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p} className="capitalize">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className={labelClass}>Status</label>
                <Select
                  value={form.status}
                  onValueChange={(v) => update("status", v as Status)}
                >
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Horizon</label>
                <Select
                  value={form.horizon}
                  onValueChange={(v) => update("horizon", v as Horizon)}
                >
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                    {HORIZONS.map((h) => (
                      <SelectItem key={h} value={h} className="capitalize">
                        {h}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className={labelClass}>Section</label>
                <Select
                  value={form.section}
                  onValueChange={(v) => update("section", v as Section)}
                >
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                    {SECTIONS.map((s) => (
                      <SelectItem key={s} value={s}>
                        {SECTION_LABELS[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass} htmlFor="pp-big-date">
                  Big date
                </label>
                <Input
                  id="pp-big-date"
                  type="date"
                  value={form.big_date}
                  onChange={(e) => update("big_date", e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pp-due-date">
                  Due date
                </label>
                <Input
                  id="pp-due-date"
                  type="date"
                  value={form.due_date}
                  onChange={(e) => update("due_date", e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pp-scheduled">
                  Scheduled date
                </label>
                <Input
                  id="pp-scheduled"
                  type="date"
                  value={form.scheduled_date}
                  onChange={(e) => update("scheduled_date", e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="pp-slot">
                  Slot time
                </label>
                <Input
                  id="pp-slot"
                  value={form.slot_time}
                  onChange={(e) => update("slot_time", e.target.value)}
                  placeholder="5:00AM"
                  className={fieldClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Focus rank</label>
              <Select
                value={form.focus_rank === "" ? "none" : form.focus_rank}
                onValueChange={(v) =>
                  update("focus_rank", v === "none" ? "" : v)
                }
              >
                <SelectTrigger className={fieldClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-[#30363d] bg-[#161b22] text-[#e6edf3]">
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="1">1</SelectItem>
                  <SelectItem value="2">2</SelectItem>
                  <SelectItem value="3">3</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="rounded-md border border-[#30363d] bg-[#161b22] p-3 text-xs text-[#8b949e]">
              <p>
                <span className="text-[#e6edf3]">version:</span> {item.version}
              </p>
              <p>
                <span className="text-[#e6edf3]">updated_by:</span>{" "}
                {item.updated_by}
              </p>
              <p>
                <span className="text-[#e6edf3]">completed_at:</span>{" "}
                {item.completed_at ?? "—"}
              </p>
              <p>
                <span className="text-[#e6edf3]">period_start:</span>{" "}
                {item.period_start}
              </p>
            </div>

            {localError || saveError ? (
              <p className="text-sm text-[#f85149]">{localError || saveError}</p>
            ) : null}
          </div>
        ) : null}

        <SheetFooter className="border-t border-[#30363d]">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-[#30363d] bg-[#161b22] text-[#e6edf3]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={isSaving || !item}
            onClick={() => void handleSave()}
            className="bg-[#238636] text-white hover:bg-[#2ea043]"
          >
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
