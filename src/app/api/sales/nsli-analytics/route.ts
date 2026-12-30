import { NextRequest, NextResponse } from "next/server";
import { getNsliAnalytics } from "@/lib/nsli-analytics";
import { wantsFresh } from "@/lib/fresh-query";
import {
  getReportLastGoodCache,
  salesReportCacheKey,
  type LastGoodMode,
} from "@/lib/report-cache";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const DEFAULT_RECORD_TYPES = new Set([
  "ALL",
  "Retail",
  "Insurance",
  "Repairs",
  "Warranty",
  "Commercial",
  "Lite Commercial",
]);

const nsliCache = getReportLastGoodCache<
  Awaited<ReturnType<typeof getNsliAnalytics>>
>("sales-nsli", {
  onRefreshError: (error) =>
    console.error(
      "[sales/nsli-analytics] refresh",
      error instanceof Error ? error.message : error,
    ),
});

export async function GET(request: NextRequest) {
  try {
    const raw = request.nextUrl.searchParams.get("record_type") ?? "ALL";
    const recordType = raw.trim() || "ALL";
    const excludeWarranty =
      request.nextUrl.searchParams.get("exclude_warranty") === "true";

    if (recordType.length > 64) {
      return NextResponse.json({ error: "Invalid record_type" }, { status: 400 });
    }

    if (
      !DEFAULT_RECORD_TYPES.has(recordType) &&
      !/^[A-Za-z0-9][A-Za-z0-9 _/-]{0,62}$/.test(recordType)
    ) {
      return NextResponse.json({ error: "Invalid record_type" }, { status: 400 });
    }

    const cacheKey = salesReportCacheKey({
      route: "nsli-analytics",
      filters: { record_type: recordType },
      excludeWarranty,
    });
    const mode: LastGoodMode = wantsFresh(request) ? "fresh" : "swr";

    const result = await nsliCache.get(
      cacheKey,
      () => getNsliAnalytics(recordType, excludeWarranty),
      mode,
    );

    if (!excludeWarranty && !result.value.recordTypes.includes(recordType)) {
      return NextResponse.json(
        { error: "record_type not found", recordTypes: result.value.recordTypes },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    return NextResponse.json(
      {
        ...result.value,
        generatedAt: result.fetchedAt,
        stale: result.stale,
        refreshError: result.refreshError || undefined,
      },
      {
        headers: {
          "Cache-Control": result.stale
            ? "private, no-store"
            : "private, max-age=300",
          "X-Report-Cache": result.stale
            ? "stale"
            : result.cached
              ? "hit"
              : "miss",
        },
      },
    );
  } catch (error) {
    console.error(
      "[sales/nsli-analytics]",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: "Could not load NSLI analytics" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
