import { NextResponse } from "next/server";
import { chicagoToday } from "@/lib/inbound-sales-weekly";
import { wantsFresh } from "@/lib/fresh-query";
import { createLastGoodCache } from "@/lib/last-good-cache";
import { inboundLastGoodStore } from "@/lib/runtime-cache-store";
import { loadReview } from "@/lib/lead-review-data";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const cache = createLastGoodCache<Awaited<ReturnType<typeof loadReview>>>({
  store: inboundLastGoodStore(),
  freshMs: 300000,
  ttlSec: 3600,
});
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const today = chicagoToday();
  try {
    const result = await cache.get(
      "lead-review-v1-" + today,
      () => loadReview(today),
      wantsFresh(request) ? "fresh" : "swr",
    );
    return NextResponse.json(
      {
        ...result.value,
        fetched_at: result.fetchedAt,
        stale: result.stale,
        refresh_error: result.refreshError,
      },
      { headers },
    );
  } catch {
    return NextResponse.json({ error: "Lead review unavailable" }, { headers, status: 503 });
  }
}
