import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { cachedReport } from "@/lib/report-cache";

export const dynamic = "force-dynamic";

async function loadReport() {
  try {
    // Match Dashboard's billed invoice basis and Central reporting boundaries.
    const [totals] = await query(`
      WITH bounds AS (
        SELECT now() AT TIME ZONE 'America/Chicago' AS local_now
      ), invoices AS (
        SELECT i.total, to_timestamp(coalesce(i.date_invoice, i.jn_date_created))
          AT TIME ZONE 'America/Chicago' AS billed, b.local_now
        FROM metrics.v_billed_invoices i CROSS JOIN bounds b
      )
      SELECT
        coalesce(sum(total) FILTER (WHERE billed >= date_trunc('month',local_now)),0)::float8 AS monthly,
        coalesce(sum(total) FILTER (WHERE billed >= date_trunc('year',local_now)),0)::float8 AS ytd,
        coalesce(sum(total),0)::float8 AS annual
      FROM invoices
      WHERE billed >= local_now - interval '1 year' AND billed < local_now
    `);
    return NextResponse.json(totals);
  } catch (error) {
    console.error("[sales/revenue-per-employee]", error instanceof Error ? error.message : "Query failed");
    return NextResponse.json({ error: "Revenue unavailable" }, { status: 503 });
  }
}

export const GET = cachedReport(["/api/sales/revenue-per-employee"], 300, loadReport);
