import { NextResponse } from "next/server";
import { queryReadOnly } from "@/lib/db";
import { withServerCache, DEFAULT_TTL_MS } from "@/lib/server-cache";
import {
  ARCHIVED_OR_TEST_SQL,
  parseReferrerFromDescription,
} from "@/lib/referrals";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/*
 * Referrals / ReferPro dashboard. READ-ONLY: every statement is SELECT via
 * queryReadOnly (BEGIN READ ONLY). JobNimbus-synced tables are never written.
 * Response rows carry homeowner + street + job number for ops; phone, email,
 * and message bodies never leave the server.
 */

const TZ = "America/Chicago";
const CACHE_KEY = "referrals:overview:v1";
const REFERPRO_SOURCE = "ReferPro";

export interface ReferralsKpis {
  leads: number;
  soldJobs: number;
  soldRevenue: number;
  finalGp: number;
  conversionRate: number;
}

export interface ReferProLeadRow {
  jnid: string;
  jobNumber: string | null;
  homeowner: string | null;
  street: string | null;
  status: string | null;
  referrer: string | null;
  createdAt: string | null;
  soldValue: number;
  finalGp: number | null;
  sold: boolean;
  archivedOrTest: boolean;
}

export interface ReferralSourceRow {
  source: string;
  leads: number;
  soldJobs: number;
  revenue: number;
  finalGp: number;
  conversionRate: number;
}

export interface ReferralsResponse {
  available: true;
  generatedAt: string;
  timezone: string;
  referProUrl: string;
  kpis: ReferralsKpis;
  archivedOrTestCount: number;
  leads: ReferProLeadRow[];
  archivedOrTestLeads: ReferProLeadRow[];
  sources: ReferralSourceRow[];
}

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function money(v: unknown): number {
  return Math.round(num(v) * 100) / 100;
}

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

type JobRow = {
  jnid: string;
  number: string | null;
  name: string | null;
  primary_contact_name: string | null;
  address_line1: string | null;
  status_name: string | null;
  description: string | null;
  created_at: Date | string | null;
  sold: boolean | null;
  sold_value: string | number | null;
  final_gross_profit: string | number | null;
  is_final_gp_ready: boolean | null;
  archived_or_test: boolean;
};

type SourceAggRow = {
  source_name: string;
  leads: string | number;
  sold_jobs: string | number;
  revenue: string | number;
  final_gp: string | number;
};

function mapLead(row: JobRow): ReferProLeadRow {
  const homeowner =
    (row.primary_contact_name && row.primary_contact_name.trim()) ||
    (row.name && row.name.trim()) ||
    null;
  return {
    jnid: row.jnid,
    jobNumber: row.number,
    homeowner,
    street: row.address_line1?.trim() || null,
    status: row.status_name,
    referrer: parseReferrerFromDescription(row.description),
    createdAt: iso(row.created_at),
    soldValue: money(row.sold_value),
    finalGp:
      row.is_final_gp_ready === true ? money(row.final_gross_profit) : null,
    sold: Boolean(row.sold),
    archivedOrTest: Boolean(row.archived_or_test),
  };
}

function buildKpis(live: ReferProLeadRow[]): ReferralsKpis {
  const leads = live.length;
  const soldJobs = live.filter((r) => r.sold).length;
  const soldRevenue = money(
    live.filter((r) => r.sold).reduce((sum, r) => sum + r.soldValue, 0),
  );
  const finalGp = money(
    live.reduce((sum, r) => sum + (r.finalGp ?? 0), 0),
  );
  return {
    leads,
    soldJobs,
    soldRevenue,
    finalGp,
    conversionRate: leads > 0 ? round1((soldJobs / leads) * 100) : 0,
  };
}

async function loadReferralsPayload(): Promise<ReferralsResponse> {
  const [referProRows, sourceRows] = await Promise.all([
    queryReadOnly<JobRow>(
      `SELECT
         j.jnid,
         j.number,
         j.name,
         j.primary_contact_name,
         j.address_line1,
         j.status_name,
         j.description,
         to_timestamp(j.jn_date_created) AS created_at,
         COALESCE(sm.sold, false) AS sold,
         COALESCE(sm.sold_value, 0) AS sold_value,
         gp.final_gross_profit,
         gp.is_final_gp_ready,
         (${ARCHIVED_OR_TEST_SQL}) AS archived_or_test
       FROM public.jobs j
       LEFT JOIN metrics.v_sales_metrics_jobs sm ON sm.job_jnid = j.jnid::text
       LEFT JOIN public.v_job_final_gp gp
         ON gp.job_jnid = j.jnid AND gp.is_final_gp_ready = true
       WHERE j.source_name = $1
         AND j.deleted_at IS NULL
       ORDER BY j.jn_date_created DESC NULLS LAST`,
      [REFERPRO_SOURCE],
    ),
    queryReadOnly<SourceAggRow>(
      `SELECT
         COALESCE(NULLIF(TRIM(j.source_name), ''), 'Unknown') AS source_name,
         COUNT(*)::int AS leads,
         COUNT(*) FILTER (WHERE COALESCE(sm.sold, false))::int AS sold_jobs,
         COALESCE(SUM(COALESCE(sm.sold_value, 0)) FILTER (WHERE COALESCE(sm.sold, false)), 0) AS revenue,
         COALESCE(SUM(CASE WHEN gp.is_final_gp_ready THEN gp.final_gross_profit ELSE 0 END), 0) AS final_gp
       FROM public.jobs j
       LEFT JOIN metrics.v_sales_metrics_jobs sm ON sm.job_jnid = j.jnid::text
       LEFT JOIN public.v_job_final_gp gp
         ON gp.job_jnid = j.jnid AND gp.is_final_gp_ready = true
       WHERE j.deleted_at IS NULL
         AND (j.source_name ILIKE '%referral%' OR j.source_name = $1)
         AND NOT (${ARCHIVED_OR_TEST_SQL})
       GROUP BY COALESCE(NULLIF(TRIM(j.source_name), ''), 'Unknown')
       ORDER BY COUNT(*) DESC, source_name ASC`,
      [REFERPRO_SOURCE],
    ),
  ]);

  const mapped = referProRows.map(mapLead);
  const leads = mapped.filter((r) => !r.archivedOrTest);
  const archivedOrTestLeads = mapped.filter((r) => r.archivedOrTest);

  const sources: ReferralSourceRow[] = sourceRows.map((row) => {
    const leadCount = num(row.leads);
    const soldJobs = num(row.sold_jobs);
    return {
      source: row.source_name,
      leads: leadCount,
      soldJobs,
      revenue: money(row.revenue),
      finalGp: money(row.final_gp),
      conversionRate:
        leadCount > 0 ? round1((soldJobs / leadCount) * 100) : 0,
    };
  });

  return {
    available: true,
    generatedAt: new Date().toISOString(),
    timezone: TZ,
    referProUrl: "https://app.referpro.com/dashboard",
    kpis: buildKpis(leads),
    archivedOrTestCount: archivedOrTestLeads.length,
    leads,
    archivedOrTestLeads,
    sources,
  };
}

export async function GET() {
  try {
    const payload = await withServerCache(CACHE_KEY, DEFAULT_TTL_MS, () =>
      loadReferralsPayload(),
    );
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[api/referrals]", err);
    return NextResponse.json(
      { available: false, error: "Referrals data unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
