import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeProtectedCloseRate,
  computeTrueGrossCloseRate,
  formatCloseRateRangeLabel,
  resolveCloseRateWindow,
} from "./sales-period";

afterEach(() => {
  vi.useRealTimers();
});

describe("resolveCloseRateWindow", () => {
  it("uses This Week Monday–Sunday America/Chicago bounds", () => {
    // Wednesday 2026-12-30 15:00 CT = 21:00 UTC
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T21:00:00.000Z"));

    const window = resolveCloseRateWindow("week");
    expect(window.startDate).toBe("2026-12-28"); // Monday
    expect(window.endDateExclusive).toBe("2026-12-31"); // exclusive next CT day
    expect(window.label).toBe("This Week");
    expect(window.rangeLabel).toContain("Dec 28");
  });

  it("uses This Month calendar bounds in America/Chicago", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T21:00:00.000Z"));

    const window = resolveCloseRateWindow("month");
    expect(window.startDate).toBe("2026-12-01");
    expect(window.endDateExclusive).toBe("2026-12-31");
    expect(window.label).toBe("This Month");
  });

  it("uses a completed last week Mon–Sun window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T21:00:00.000Z"));

    const window = resolveCloseRateWindow("last_week");
    expect(window.startDate).toBe("2026-12-21");
    expect(window.endDateExclusive).toBe("2026-12-28");
    expect(window.rangeLabel).toMatch(/Dec 21/);
  });
});

describe("close rate math", () => {
  it("computes true gross and returns null for a zero denominator", () => {
    expect(computeTrueGrossCloseRate(54, 11)).toBe(20.4);
    expect(computeTrueGrossCloseRate(0, 0)).toBeNull();
    expect(computeTrueGrossCloseRate(0, 5)).toBeNull();
  });

  it("computes protected close and returns null for a zero held denominator", () => {
    expect(computeProtectedCloseRate(20, 8)).toBe(40);
    expect(computeProtectedCloseRate(0, 0)).toBeNull();
  });
});

describe("formatCloseRateRangeLabel", () => {
  it("formats an exclusive end as an inclusive day range", () => {
    expect(formatCloseRateRangeLabel("2026-12-01", "2026-12-31")).toBe(
      "Dec 1 – Dec 30, 2026",
    );
  });
});
