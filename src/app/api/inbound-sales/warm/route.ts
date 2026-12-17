import { NextRequest, NextResponse } from "next/server";
import { cronBearerMatches } from "@/lib/command-center-auth";
import { refreshMonthly } from "@/lib/inbound-sales-monthly-api";
import { refreshWeekly } from "@/lib/inbound-sales-weekly-api";
import { isMissingRelation, refreshLizByDay } from "@/lib/liz-daily";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Warms the weekly and monthly scorecard caches.
 * Schedules (UTC, pinned to CST) live in vercel.json and src/lib/inbound-warm-schedule.ts.
 * Vercel sends Authorization: Bearer $CRON_SECRET.
 */

function isAuthorized(request: NextRequest): boolean {
  if (!process.env.CRON_SECRET) return true;
  return cronBearerMatches(request);
}

async function settle(label: string, run: () => Promise<{ stale: boolean }>): Promise<{ ok: boolean; stale: boolean }> {
  try {
    const result = await run();
    return { ok: true, stale: result.stale };
  } catch (error) {
    console.error(`[inbound-sales/warm] ${label}`, error instanceof Error ? error.message : error);
    return { ok: false, stale: false };
  }
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Sequential so the two heavy scorecards don't pile onto the 5-connection pool at once.
  const weekly = await settle("weekly", () => refreshWeekly());
  const monthly = await settle("monthly", () => refreshMonthly());
  let lizByDay: { ok: boolean; stale: boolean; missing?: boolean };
  try {
    const result = await refreshLizByDay();
    lizByDay = { ok: true, stale: result.stale };
  } catch (error) {
    if (isMissingRelation(error)) lizByDay = { ok: false, stale: false, missing: true };
    else {
      console.error("[inbound-sales/warm] liz-daily", error instanceof Error ? error.message : error);
      lizByDay = { ok: false, stale: false };
    }
  }

  const ok = weekly.ok && monthly.ok;
  return NextResponse.json({ ok, weekly, monthly, lizByDay }, { status: ok ? 200 : 500 });
}
