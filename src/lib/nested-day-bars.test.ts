import { describe, expect, it } from "vitest";
import { LIZ_BY_DAY_FIXTURE } from "./liz-daily";
import { fillNestedDays, nestedRate } from "./nested-day-bars";

describe("nested day bars", () => {
  const days = fillNestedDays(
    LIZ_BY_DAY_FIXTURE.map((row) => ({ day: row.day, outer: row.outbound, inner: row.outbound_conversations })),
    "2026-12-16",
  );

  it("fills the last 7 Chicago days and keeps Mon 12/14 and Tue 12/15", () => {
    expect(days.map((day) => day.day)).toEqual([
      "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16",
    ]);
    expect(days.find((day) => day.day === "2026-12-14")).toMatchObject({ label: "20 / 2", outer: 20, inner: 2, inProgress: false });
    expect(days.find((day) => day.day === "2026-12-15")).toMatchObject({ label: "32 / 13", outer: 32, inner: 13 });
    expect(days.find((day) => day.day === "2026-12-10")).toMatchObject({ outer: 0, inner: 0, label: "0 / 0" });
    expect(days.find((day) => day.day === "2026-12-16")?.inProgress).toBe(true);
    expect(JSON.stringify(days)).not.toContain("unique");
  });

  it("uses conversations over outbound for the footer, and a dash when outbound is 0", () => {
    expect(nestedRate(days)).toBe("28.8%");
    expect(nestedRate([{ outer: 0, inner: 0 }])).toBe("—");
  });
});
