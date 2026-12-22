import { NextResponse } from "next/server";
import { wantsFresh } from "@/lib/fresh-query";
import { chicagoToday } from "@/lib/inbound-sales-weekly";
import { getLizByDayCached, isMissingRelation } from "@/lib/liz-daily";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const unavailable = () => NextResponse.json(
  { available: false, rows: null, series: null, today: null },
  { headers: { "Cache-Control": "private, no-store" } },
);

/*
 * Liz's calls by day. READ-ONLY.
 * The table is Monday through today. The chart series is the last 7 Chicago days and omits unique_customers
 * so those daily counts are not added into a weekly unique total (that total stays on metrics.v_csr_calls_weekly).
 * A missing relation, or any other failure with no cached rows, returns available: false so the page can hide the sections.
 * ?fresh=1 skips the cache read. Auth is unchanged.
 */
export async function GET(request: Request) {
  try {
    const result = await getLizByDayCached(chicagoToday(), undefined, wantsFresh(request) ? "fresh" : "swr");
    return NextResponse.json(
      {
        available: true,
        activity: result.value.activity,
        rows: result.value.table,
        series: result.value.series,
        today: result.value.today,
        stale: result.stale,
        fetched_at: result.fetchedAt,
        refresh_error: result.refreshError,
      },
      { headers: { "Cache-Control": result.stale ? "private, no-store" : "private, max-age=300" } },
    );
  } catch (error) {
    if (isMissingRelation(error)) console.error("[liz-daily] call activity source is not available");
    else console.error("[liz-daily]", error instanceof Error ? error.message : error);
    return unavailable();
  }
}
