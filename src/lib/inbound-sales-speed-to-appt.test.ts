import { describe, expect, it } from "vitest";
import { buildSpeedToAppt, formatHoursToBook, parseSpeedToApptRows, weekToDate24h } from "./inbound-sales-speed-to-appt";
import { speedToApptRows } from "./inbound-sales-speed-to-appt.fixture";

describe("formatHoursToBook", () => {
  it("shows minutes under 1 h, hours to 47, days from 48, n/a for null", () => {
    expect(formatHoursToBook(0.4)).toBe("24 min");
    expect(formatHoursToBook(0)).toBe("0 min");
    expect(formatHoursToBook(16.8)).toBe("16.8 h");
    expect(formatHoursToBook(47.9)).toBe("47.9 h");
    expect(formatHoursToBook(48)).toBe("2.0 days");
    expect(formatHoursToBook(379.1)).toBe("15.8 days");
    expect(formatHoursToBook(null)).toBe("n/a");
  });
});

describe("buildSpeedToAppt", () => {
  const s = buildSpeedToAppt(speedToApptRows);
  it("keeps 8 weeks (current + 7), oldest first, team and Liz per week", () => {
    expect(s.trend).toHaveLength(8);
    expect(s.trend[0].weekStart).toBe("2026-10-26");
    expect(s.trend[7]).toMatchObject({ weekStart: "2026-12-14", isCurrent: true });
    expect(s.trend.every((w) => w.team && w.liz)).toBe(true);
  });
  it("headline = last complete week; team 12/7-12/13 matches the spec acceptance numbers", () => {
    const t = s.lastWeek!.team!;
    expect(t).toMatchObject({ weekStart: "2026-12-07", leads: 16, booked: 8, medianHours: 0.4, avgHours: 8.5, pctWithin1h: 37.5, pctWithin24h: 43.8, pctWithin48h: 43.8 });
    expect(formatHoursToBook(t.medianHours)).toBe("24 min");
    expect(s.lastWeek!.liz).toMatchObject({ leads: 16, booked: 5, medianHours: 0.4 });
  });
  it("weeks with no bookings have a null median (a gap), never 0", () => {
    const liz1123 = s.trend.find((w) => w.weekStart === "2026-11-23")!.liz!;
    expect(liz1123.booked).toBe(0);
    expect(liz1123.medianHours).toBeNull();
    const forced = parseSpeedToApptRows([{ week_start: "2026-12-14", week_end: "2026-12-20", scope: "team", booked: 0, median_hours_to_book: 0 }]);
    expect(forced[0].medianHours).toBeNull();
  });
});

describe("weekToDate24h", () => {
  it("uses the _aged columns, always shows N, and tags a small sample", () => {
    const s = buildSpeedToAppt(speedToApptRows);
    expect(weekToDate24h(s.thisWeek!.team)).toEqual({ text: "n/a, no leads 24h old yet", n: 0, smallSample: true });
    const [w] = parseSpeedToApptRows([{ week_start: "2026-12-14", week_end: "2026-12-20", scope: "team", is_current_week: true, leads: 9, booked: 2, leads_aged_24h: 3, pct_within_24h_aged: "33.3", pct_within_24h: "11.1" }]);
    expect(weekToDate24h(w)).toEqual({ text: "33.3% booked within 24h", n: 3, smallSample: true });
    const [big] = parseSpeedToApptRows([{ week_start: "2026-12-14", week_end: "2026-12-20", scope: "team", leads: 9, leads_aged_24h: 6, pct_within_24h_aged: "50.0" }]);
    expect(weekToDate24h(big).smallSample).toBe(false);
  });
});
