import { beforeEach, describe, expect, it, vi } from "vitest";

const queryReadOnly = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ queryReadOnly }));

import { LIZ_BY_DAY_FIXTURE, LIZ_BY_DAY_SQL, clearLizByDayCache, isMissingRelation, lizDayLabel, loadLizByDay, outboundSeries, readLizByDayResponse, selectLizByDay } from "./liz-daily";

beforeEach(async () => {
  queryReadOnly.mockReset();
  await clearLizByDayCache();
});

describe("Liz by day", () => {
  it("keeps the Mon 12/14 and Tue 12/15 fixture inside the current week and drops everyone else", () => {
    const rows = selectLizByDay([
      { day: "2026-12-13", csr_name: "Liz Zick", calls: 1, outbound: 1, outbound_conversations: 0, inbound_answered: 0, unique_customers: 1 },
      { ...LIZ_BY_DAY_FIXTURE[0], csr_name: "Liz Zick", calls: "28" as unknown as number },
      { day: "2026-12-15", csr_name: "Someone Else", calls: 9, outbound: 9, outbound_conversations: 9, inbound_answered: 9, unique_customers: 9 },
      LIZ_BY_DAY_FIXTURE[1],
      { day: "2026-12-17", csr_name: "Liz Zick", calls: 4, outbound: 4, outbound_conversations: 1, inbound_answered: 0, unique_customers: 4 },
    ], "2026-12-16");
    expect(rows).toEqual(LIZ_BY_DAY_FIXTURE);
    expect(lizDayLabel("2026-12-14")).toBe("Mon Dec 14");
    expect(lizDayLabel("2026-12-15")).toBe("Tue Dec 15");
  });

  it("queries the previous Monday through today for Liz with a 25s read-only timeout and does not put unique customers on the chart series", async () => {
    queryReadOnly.mockResolvedValue(LIZ_BY_DAY_FIXTURE);
    expect(LIZ_BY_DAY_SQL).toContain("metrics.v_csr_calls");
    expect(LIZ_BY_DAY_SQL).toContain("staff_name = $1");
    const body = await loadLizByDay("2026-12-16");
    expect(body.table).toEqual(LIZ_BY_DAY_FIXTURE);
    expect(body.series).toEqual([
      { day: "2026-12-14", outbound: 20, outbound_conversations: 2 },
      { day: "2026-12-15", outbound: 32, outbound_conversations: 13 },
    ]);
    expect(outboundSeries(LIZ_BY_DAY_FIXTURE)[0]).not.toHaveProperty("unique_customers");
    expect(queryReadOnly).toHaveBeenCalledWith(LIZ_BY_DAY_SQL, ["Liz Zick", "2026-12-07", "2026-12-16"], 25000);
  });

  it("treats a missing relation as unavailable and hides the table", () => {
    const missing = Object.assign(new Error('relation "metrics.v_csr_calls" does not exist'), { code: "42P01" });
    expect(isMissingRelation(missing)).toBe(true);
    expect(readLizByDayResponse({ available: false, rows: null })).toEqual({ rows: null, stale: false });
    expect(readLizByDayResponse({ available: true, rows: LIZ_BY_DAY_FIXTURE, stale: true })).toEqual({ rows: LIZ_BY_DAY_FIXTURE, stale: true });
  });
});
