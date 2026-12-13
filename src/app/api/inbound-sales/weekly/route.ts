import { NextResponse } from "next/server";
import { getWeeklyCached } from "@/lib/inbound-sales-weekly-api";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
// The two heavy CSR views take ~8 s and ~4 s cold and run in parallel; this leaves room on a slow day.
export const maxDuration = 60;

/*
 * /inbound-sales weekly API (behind the command-center auth proxy). READ-ONLY, aggregate counts and coaching text only.
 * The response is cached in memory for 5 minutes (see inbound-sales-weekly-api.ts) and sent with private, max-age=300.
 */
export async function GET() {
  try {
    const { value, cached, stale, ageMs } = await getWeeklyCached();
    return NextResponse.json(value, {
      headers: {
        "Cache-Control": "private, max-age=300",
        "X-Weekly-Cache": stale ? "stale" : cached ? "hit" : "miss",
        "X-Weekly-Cache-Age": String(Math.round(ageMs / 1000)),
      },
    });
  } catch (error) {
    console.error("[inbound-sales/weekly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load weekly inbound data" }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
