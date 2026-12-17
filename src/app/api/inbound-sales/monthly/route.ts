import { NextResponse } from "next/server";
import { wantsFresh } from "@/lib/fresh-query";
import { getMonthlyCached } from "@/lib/inbound-sales-monthly-api";
import { chicagoToday } from "@/lib/inbound-sales-weekly";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/*
 * /monthly-pace API. READ-ONLY: every statement is a plain SELECT inside queryReadOnly (25s statement timeout).
 * No JobNimbus-synced table is written. Returns daily/monthly aggregate counts only.
 * The last good payload is kept in Vercel Runtime Cache. A timeout serves that payload with stale: true
 * and revalidates in the background. A 500 is returned only when nothing has been stored yet.
 * ?fresh=1 skips the cache read and rewrites it after a successful query. Auth is unchanged.
 */
export async function GET(request: Request) {
  try {
    const result = await getMonthlyCached(chicagoToday(), undefined, wantsFresh(request) ? "fresh" : "swr");
    return NextResponse.json(
      { ...result.value, stale: result.stale, fetched_at: result.fetchedAt, refresh_error: result.refreshError },
      { headers: { "Cache-Control": result.stale ? "private, no-store" : "private, max-age=300" } },
    );
  } catch (error) {
    console.error("[inbound-sales/monthly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load monthly inbound data" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
