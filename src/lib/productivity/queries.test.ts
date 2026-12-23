import { describe, expect, it } from "vitest";
import {
  buildListItemsQuery,
  buildPatchSetClauses,
  LIST_ORDER_BY,
  mapItemRow,
} from "./queries";
import type { TeamTaskItemRow } from "./types";

describe("buildListItemsQuery", () => {
  it("excludes done/dropped by default and orders for Month/Week/Day boards", () => {
    const q = buildListItemsQuery({ horizon: "daily", period_start: "2026-12-23" });
    expect(q.text).toContain("FROM public.team_task_items");
    expect(q.text).toContain("status NOT IN ('done', 'dropped')");
    expect(q.text).toContain("horizon = $1");
    expect(q.text).toContain("period_start = $2::date");
    expect(q.params).toEqual(["daily", "2026-12-23"]);
    expect(q.meta.include_completed).toBe(false);
    expect(q.text).toContain(LIST_ORDER_BY.trim().split("\n")[0].trim());
    expect(q.text).toMatch(/ORDER BY[\s\S]*to_be_completed[\s\S]*focus_rank/);
  });

  it("applies filters and include_completed", () => {
    const q = buildListItemsQuery({
      owner_key: "jack",
      owner_type: "human",
      status: "blocked",
      priority: "high",
      section: "radar",
      include_completed: true,
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(q.text).not.toContain("status NOT IN");
    expect(q.text).toContain("status = $");
    expect(q.params).toEqual([
      "jack",
      "human",
      "high",
      "radar",
      "blocked",
      "2026-12-01",
      "2026-12-31",
    ]);
    expect(q.meta.include_completed).toBe(true);
    expect(q.meta.filters.owner_key).toBe("jack");
  });

  it("maps pg rows into API items with ISO/date strings", () => {
    const row: TeamTaskItemRow = {
      id: "550e8400-e29b-41d4-a716-446655440000",
      external_key: "kelly-2026-12-22:daily:to_be_completed:01",
      parent_id: null,
      kind: "task",
      title: "Focus 1",
      details: null,
      links: [{ href: "https://example.test", label: "doc" }],
      tags: ["kelly-2026-12-22"],
      horizon: "daily",
      period_start: new Date("2026-12-23T00:00:00.000Z"),
      section: "to_be_completed",
      owner_type: "human",
      owner_key: "jack",
      priority: "high",
      status: "open",
      completed_at: null,
      completed_by: null,
      big_date: null,
      due_date: null,
      scheduled_date: "2026-12-23",
      slot_time: "09:00",
      focus_rank: 1,
      version: 1,
      created_by: "jack",
      updated_by: "jack",
      created_at: new Date("2026-12-22T18:00:00.000Z"),
      updated_at: new Date("2026-12-22T18:00:00.000Z"),
    };
    const item = mapItemRow(row);
    expect(item.period_start).toBe("2026-12-23");
    expect(item.scheduled_date).toBe("2026-12-23");
    expect(item.created_at).toBe("2026-12-22T18:00:00.000Z");
    expect(item.links).toEqual([{ href: "https://example.test", label: "doc" }]);
  });
});

describe("buildPatchSetClauses", () => {
  it("sets completed_at/completed_by when transitioning to done", () => {
    const built = buildPatchSetClauses(
      { expected_version: 1, status: "done" },
      "jack",
      "open",
    );
    expect(built.eventType).toBe("status_changed");
    expect(built.nextStatus).toBe("done");
    expect(built.sets.some((s) => s.startsWith("completed_at ="))).toBe(true);
    expect(built.sets.some((s) => s.startsWith("completed_by ="))).toBe(true);
    expect(built.sets).toContain("version = version + 1");
    expect(built.params).toContain("jack");
  });

  it("clears completed_at/completed_by when reopening from done", () => {
    const built = buildPatchSetClauses(
      { expected_version: 3, status: "open" },
      "jack",
      "done",
    );
    expect(built.eventType).toBe("status_changed");
    const completedAtIdx = built.sets.findIndex((s) => s.startsWith("completed_at ="));
    const completedByIdx = built.sets.findIndex((s) => s.startsWith("completed_by ="));
    expect(completedAtIdx).toBeGreaterThanOrEqual(0);
    expect(built.params[completedAtIdx]).toBeNull();
    expect(built.params[completedByIdx]).toBeNull();
  });

  it("marks non-status edits as updated", () => {
    const built = buildPatchSetClauses(
      { expected_version: 2, title: "New title", priority: "low" },
      "jack",
      "open",
    );
    expect(built.eventType).toBe("updated");
    expect(built.sets.some((s) => s.startsWith("title ="))).toBe(true);
    expect(built.sets.some((s) => s.startsWith("completed_at ="))).toBe(false);
  });
});
