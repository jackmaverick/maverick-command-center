import { NextResponse } from "next/server";
import { wantsFresh } from "@/lib/fresh-query";
import { chicagoToday } from "@/lib/inbound-sales-weekly";
import { getWeeklyCached } from "@/lib/inbound-sales-weekly-api";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
// The two heavy CSR views take ~8 s and ~4 s cold and run in parallel; this leaves room on a slow day.
export const maxDuration = 60;

/*
 * /inbound-sales weekly API (behind the command-center auth proxy). READ-ONLY, aggregate counts and coaching text only.
 * A fresh payload is reused for 5 minutes. The last good payload is stored in Vercel Runtime Cache (outside process memory).
 * When the query fails or the cached payload is past 5 minutes, the last good body is served with stale: true and fetched_at,
 * and a refresh runs in the background. A 500 is returned only when nothing has been stored yet.
 * ?fresh=1 skips the cache read, runs the query, and rewrites the cache. A failed fresh query falls back to the last good payload.
 * The flag does not change auth.
 */
export async function GET(request: Request) {
  try {
    const result = await getWeeklyCached(chicagoToday(), undefined, wantsFresh(request) ? "fresh" : "swr");
    return NextResponse.json(
      { ...result.value, stale: result.stale, fetched_at: result.fetchedAt, refresh_error: result.refreshError },
      {
        headers: {
          "Cache-Control": result.stale ? "private, no-store" : "private, max-age=300",
          "X-Weekly-Cache": result.stale ? "stale" : result.cached ? "hit" : "miss",
          "X-Weekly-Cache-Age": String(Math.round(result.ageMs / 1000)),
        },
      },
    );
  } catch (error) {
    console.error("[inbound-sales/weekly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load weekly inbound data" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
