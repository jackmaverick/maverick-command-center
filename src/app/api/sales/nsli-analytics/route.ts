import { NextRequest, NextResponse } from "next/server";
import { getNsliAnalytics } from "@/lib/nsli-analytics";
import { withServerCache, DEFAULT_TTL_MS } from "@/lib/server-cache";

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

export async function GET(request: NextRequest) {
  try {
    const raw = request.nextUrl.searchParams.get("record_type") ?? "ALL";
    const recordType = raw.trim() || "ALL";

    if (recordType.length > 64) {
      return NextResponse.json({ error: "Invalid record_type" }, { status: 400 });
    }

    // Allow known types plus any type present in the live view (validated after query).
    if (!DEFAULT_RECORD_TYPES.has(recordType) && !/^[A-Za-z0-9][A-Za-z0-9 _/-]{0,62}$/.test(recordType)) {
      return NextResponse.json({ error: "Invalid record_type" }, { status: 400 });
    }

    const cacheKey = `nsli-analytics:${recordType}`;
    const payload = await withServerCache(cacheKey, DEFAULT_TTL_MS, () =>
      getNsliAnalytics(recordType),
    );

    if (!payload.recordTypes.includes(recordType)) {
      return NextResponse.json(
        { error: "record_type not found", recordTypes: payload.recordTypes },
        { status: 404 },
      );
    }

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "private, s-maxage=300, stale-while-revalidate=60" },
    });
  } catch (error) {
    console.error(
      "[sales/nsli-analytics]",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: "Could not load NSLI analytics" },
      { status: 500 },
    );
  }
}
