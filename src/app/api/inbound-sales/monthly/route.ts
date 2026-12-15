import { NextResponse } from "next/server";
import { withInboundReadOnly } from "@/lib/inbound-sales-db";
import { COHORT_SQL, LIZ_CALLS_DAILY_SQL, SOURCE_MONTHLY_SQL } from "@/lib/inbound-sales-sql";
import { chicagoToday, WEBSITE_LABELS, type DailyCohortRow } from "@/lib/inbound-sales-weekly";
import { buildMonthlyResponse, buildWindows, LIZ_START_DAY, type DailyCallRow, type InboundMonthlyResponse, type MonthSourceRow } from "@/lib/inbound-sales-monthly";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/*
 * /monthly-pace API. READ-ONLY: every statement is a plain SELECT. No JobNimbus-synced table is written.
 * Returns daily/monthly aggregate counts only: no homeowner names, phone numbers, emails or addresses.
 * Same definitions as /api/inbound-sales/weekly (shared SQL in src/lib/inbound-sales-sql.ts):
 *  1. cohorts: metrics.v_sales_funnel_jobs (spam and storm-alert prospects excluded) by Chicago creation day; booked = strict.
 *  2. calls: Liz's customer-facing calls by Chicago day (team, subs, suppliers excluded dynamically; conversation rule as weekly).
 *  3. sources: the same filtered view grouped by creation month.
 * Goals: none exist yet (see MONTHLY_GOALS), so the page paces against the trailing 3 complete months.
 */
export async function GET() {
  try {
    const today = chicagoToday();
    const w = buildWindows(today);
    const lizFrom = [w.queryFrom, LIZ_START_DAY].sort()[1];
    const { cohorts, calls, sources } = await withInboundReadOnly(async (read) => ({
      cohorts: await read<DailyCohortRow>(COHORT_SQL, [w.queryFrom, [...WEBSITE_LABELS]]),
      calls: await read<DailyCallRow>(LIZ_CALLS_DAILY_SQL, [lizFrom]),
      sources: await read<MonthSourceRow>(SOURCE_MONTHLY_SQL, [w.queryFrom]),
    }));
    const body: InboundMonthlyResponse = buildMonthlyResponse({ today, cohorts, calls, sources, generatedAt: new Date().toISOString() });
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[inbound-sales/monthly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load monthly inbound data" }, { status: 500 });
  }
}
