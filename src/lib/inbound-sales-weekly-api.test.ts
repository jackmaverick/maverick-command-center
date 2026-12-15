import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRows, coachingRow, kpiRows } from "./inbound-sales-csr.fixture";
import { speedToApptRows } from "./inbound-sales-speed-to-appt.fixture";

let activeReads = 0;
let peakReads = 0;
const calls: { sql: string; params?: unknown[] }[] = [];
vi.mock("@/lib/inbound-sales-db", () => ({
  withInboundReadOnly: async (load: (read: (sql: string, params?: unknown[]) => Promise<unknown[]>) => Promise<unknown>) => load(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    activeReads++;
    peakReads = Math.max(peakReads, activeReads);
    await Promise.resolve();
    activeReads--;
    if (sql.includes("v_csr_weekly_kpis")) return kpiRows;
    if (sql.includes("v_csr_calls_weekly")) return callRows;
    if (sql.includes("csr_weekly_coaching")) return [coachingRow];
    if (sql.includes("v_csr_speed_to_appt_weekly")) return speedToApptRows;
    if (sql.includes("v_csr_speed_to_lead")) return [{ median_min: 13.3, responded: 131 }];
    if (sql.includes("created_ct < $2")) return [{ label: "Website", last_week: 4, this_week: 5 }, { label: "Unknown", last_week: 2, this_week: 0 }];
    if (sql.includes("v_csr_clean_leads")) return [{ day: "2026-12-07", leads: 9, website: 1 }, { day: "2026-12-01", leads: 3, website: 0 }];
    throw new Error("unexpected query: " + sql);
  }),
}));

import { getWeeklyCached, loadWeekly, weeklyCache, WEEKLY_CACHE_TTL_MS } from "./inbound-sales-weekly-api";

beforeEach(() => {
  calls.length = 0;
  activeReads = 0;
  peakReads = 0;
  weeklyCache.clear();
});

describe("loadWeekly", () => {
  it("runs the seven read-only queries once and assembles the response", async () => {
    const r = await loadWeekly("2026-12-11");
    expect(calls).toHaveLength(7);
    expect(peakReads).toBe(1);
    expect(r.csr.lastWeek?.inboundLeads).toBe(18);
    expect(r.csr.avg.speedMedianMin).toBe(13.3);
    expect(r.csr.calls.thisWeek?.totalCalls).toBe(72);
    expect(r.csr.coaching?.csrName).toBe("Liz Zick");
    expect(r.crm.days[0]).toMatchObject({ label: "Mon", thisWeek: 9, lastWeek: 0 });
    expect(r.crm.days[1]).toMatchObject({ label: "Tue", thisWeek: 0, lastWeek: 3 });
    expect(r.sources.thisWeek).toEqual([{ label: "Website", count: 5 }]);
    expect(r.sources.lastWeek).toEqual([{ label: "Website", count: 4 }, { label: "Unknown", count: 2 }]);
    expect(r.speedToAppt.lastWeek?.team).toMatchObject({ leads: 16, booked: 8, medianHours: 0.4, pctWithin24h: 43.8 });
    expect(r.speedToAppt.trend).toHaveLength(8);
  });
  it("asks the views for the right windows (pooled speed = the 13 complete weeks before this Monday)", async () => {
    await loadWeekly("2026-12-11");
    const speed = calls.find((c) => c.sql.includes("v_csr_speed_to_lead"))!;
    expect(speed.params).toEqual(["2026-09-07", "2026-12-07"]);
    const src = calls.find((c) => c.sql.includes("created_ct < $2"))!;
    expect(src.params).toEqual(["2026-11-30", "2026-12-07"]);
    const appt = calls.find((c) => c.sql.includes("v_csr_speed_to_appt_weekly"))!;
    expect(appt.params).toEqual(["2026-10-19"]); // this Monday (Dec 7) - 49 days = current week + 7 prior
    expect(appt.sql.trim().toUpperCase().startsWith("SELECT")).toBe(true);
  });
  it("puts no phone number, email or homeowner name in the payload", async () => {
    const json = JSON.stringify(await loadWeekly("2026-12-11"));
    expect(json).not.toMatch(/\d{3}[-. )]+\d{3}[-. ]\d{4}/);
    expect(json).not.toContain("@");
  });
});

describe("getWeeklyCached", () => {
  it("serves the second call from the 5-minute cache without touching the database", async () => {
    expect(WEEKLY_CACHE_TTL_MS).toBe(300000);
    const first = await getWeeklyCached("2026-12-11");
    const queriesAfterFirst = calls.length;
    const second = await getWeeklyCached("2026-12-11");
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.value).toBe(first.value);
    expect(calls.length).toBe(queriesAfterFirst);
  });
  it("does not serve one day's numbers on the next day (Monday reset)", async () => {
    await getWeeklyCached("2026-12-13");
    const mon = await getWeeklyCached("2026-12-14");
    expect(mon.cached).toBe(false);
    expect(mon.value.csr.thisWeek).not.toBeNull();
  });
  it("runs the queries once for simultaneous cold requests", async () => {
    await Promise.all([getWeeklyCached("2026-12-11"), getWeeklyCached("2026-12-11"), getWeeklyCached("2026-12-11")]);
    expect(calls).toHaveLength(7);
  });
});
