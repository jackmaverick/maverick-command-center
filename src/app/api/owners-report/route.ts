import { NextRequest, NextResponse } from "next/server";
import { queryReadOnly } from "@/lib/db";
import { withServerCache, DEFAULT_TTL_MS } from "@/lib/server-cache";
import {
  OWNERS_REPORT_TZ,
  computeCpl,
  computeCps,
  computeRoi,
  computeUnknownAttributionPct,
  evidenceLinks,
  formatAttributedJobLabel,
  isMarketingSchemaMissing,
  money,
  num,
  resolveOwnersReportWindow,
  type OwnersReportWindow,
  type OwnersReportWindowKey,
} from "@/lib/owners-report";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/*
 * Owners Meeting Revenue & ROI report. READ-ONLY: every statement is SELECT via
 * queryReadOnly (BEGIN READ ONLY). JobNimbus-synced tables are never written.
 * Response rows carry homeowner + street + job number for ops; phone, email,
 * and message bodies never leave the server.
 *
 * Auth matches other dashboard GETs (command-center session proxy) — no
 * route-level write auth. Cached 5 minutes via withServerCache.
 */

const CACHE_PREFIX = "owners-report:v1:";

export interface OwnersReportKpis {
  spend: number;
  activities: number;
  volume: number;
  leads: number;
  soldJobs: number;
  revenue: number;
  billedRevenue: number;
  finalGrossProfit: number;
  soldPendingGpCount: number;
  roi: number | null;
  unknownAttributionPct: number;
}

export interface OwnersReportActivityLogRow {
  id: string;
  launchedAt: string | null;
  botName: string;
  ideaId: string;
  activityType: string;
  channel: string;
  volume: number | null;
  spend: number;
  spendStatus: string;
  vendorRef: string | null;
  summary: string | null;
  evidence: { label: string; url: string }[];
}

export interface OwnersReportAttributedJob {
  jobJnid: string;
  label: string;
  sold: boolean;
  soldValue: number;
  finalGrossProfit: number | null;
}

export interface OwnersReportIdeaRow {
  ideaId: string;
  ideaName: string;
  status: string | null;
  bots: string[];
  channels: string[];
  activities: number;
  volume: number;
  spend: number;
  leads: number;
  soldJobs: number;
  revenue: number;
  finalGrossProfit: number;
  soldPendingGpCount: number;
  roi: number | null;
  cpl: number | null;
  cps: number | null;
  activityLog: OwnersReportActivityLogRow[];
  attributedJobs: OwnersReportAttributedJob[];
}

export interface OwnersReportLeadSourceRow {
  source: string;
  leads: number;
  soldJobs: number;
  revenue: number;
  billedRevenue: number;
  finalGrossProfit: number;
  soldPendingGpCount: number;
  conversionRate: number;
}

export interface OwnersReportResponse {
  available: true;
  generatedAt: string;
  marketingSchemaReady: boolean;
  window: {
    key: OwnersReportWindowKey;
    label: string;
    from: string;
    to: string;
    timezone: typeof OWNERS_REPORT_TZ;
  };
  kpis: OwnersReportKpis;
  ideas: OwnersReportIdeaRow[];
  byLeadSource: OwnersReportLeadSourceRow[];
  recentActivities: OwnersReportActivityLogRow[];
}

type SourceAggRow = {
  source_name: string;
  leads: string | number;
  sold_jobs: string | number;
  revenue: string | number;
  billed_revenue: string | number;
  final_gp: string | number;
  sold_pending_gp: string | number;
};

type IdeaAggRow = {
  idea_id: string;
  idea_name: string | null;
  status: string | null;
  channels: string[] | null;
  spend: string | number;
  activities: string | number;
  volume: string | number;
  bots: string[] | null;
  leads: string | number;
  sold_jobs: string | number;
  revenue: string | number;
  final_gp: string | number;
  sold_pending_gp: string | number;
};

type ActivityDbRow = {
  id: string;
  launched_at: Date | string | null;
  bot_name: string;
  idea_id: string;
  activity_type: string;
  channel: string;
  volume: string | number | null;
  spend: string | number;
  spend_status: string;
  vendor_ref: string | null;
  summary: string | null;
  evidence: unknown;
};

type JobAttrRow = {
  idea_id: string;
  job_jnid: string;
  job_number: string | null;
  homeowner: string | null;
  street: string | null;
  sold: boolean | null;
  sold_value: string | number | null;
  final_gross_profit: string | number | null;
  is_final_gp_ready: boolean | null;
};

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function mapActivity(row: ActivityDbRow): OwnersReportActivityLogRow {
  return {
    id: row.id,
    launchedAt: iso(row.launched_at),
    botName: row.bot_name,
    ideaId: row.idea_id,
    activityType: row.activity_type,
    channel: row.channel,
    volume: row.volume == null ? null : num(row.volume),
    spend: money(row.spend),
    spendStatus: row.spend_status,
    vendorRef: row.vendor_ref,
    summary: row.summary,
    evidence: evidenceLinks(row.evidence),
  };
}

function mapSource(row: SourceAggRow): OwnersReportLeadSourceRow {
  const leads = num(row.leads);
  const soldJobs = num(row.sold_jobs);
  return {
    source: row.source_name,
    leads,
    soldJobs,
    revenue: money(row.revenue),
    billedRevenue: money(row.billed_revenue),
    finalGrossProfit: money(row.final_gp),
    soldPendingGpCount: num(row.sold_pending_gp),
    conversionRate: leads > 0 ? Math.round((soldJobs / leads) * 1000) / 10 : 0,
  };
}

const LEAD_SOURCE_SQL = `
SELECT
  COALESCE(NULLIF(TRIM(j.source_name), ''), 'Unknown') AS source_name,
  COUNT(*)::int AS leads,
  COUNT(*) FILTER (WHERE COALESCE(sm.sold, false))::int AS sold_jobs,
  COALESCE(SUM(COALESCE(sm.sold_value, 0)) FILTER (WHERE COALESCE(sm.sold, false)), 0) AS revenue,
  COALESCE(SUM(COALESCE(sm.billed_revenue, 0)) FILTER (WHERE COALESCE(sm.sold, false)), 0) AS billed_revenue,
  COALESCE(SUM(CASE WHEN COALESCE(gp.is_final_gp_ready, false) THEN gp.final_gross_profit ELSE 0 END), 0) AS final_gp,
  COUNT(*) FILTER (
    WHERE COALESCE(sm.sold, false) AND NOT COALESCE(gp.is_final_gp_ready, false)
  )::int AS sold_pending_gp
FROM public.jobs j
LEFT JOIN metrics.v_sales_metrics_jobs sm ON sm.job_jnid = j.jnid::text
LEFT JOIN public.v_job_final_gp gp ON gp.job_jnid = j.jnid
WHERE j.deleted_at IS NULL
  AND COALESCE(j.is_archived, false) = false
  AND NOT EXISTS (
    SELECT 1 FROM metrics.lead_exclusions le
    WHERE le.job_jnid = j.jnid AND COALESCE(le.active, true) = true
  )
  AND to_timestamp(j.jn_date_created) >= $1
  AND to_timestamp(j.jn_date_created) < $2
GROUP BY COALESCE(NULLIF(TRIM(j.source_name), ''), 'Unknown')
ORDER BY COUNT(*) DESC, source_name ASC
`;

const IDEA_AGG_SQL = `
WITH spend AS (
  SELECT
    s.idea_id,
    COALESCE(SUM(s.amount), 0) AS spend
  FROM marketing.idea_spend s
  WHERE s.spend_month >= date_trunc('month', ($1::timestamptz AT TIME ZONE 'America/Chicago'))::date
    AND s.spend_month <= date_trunc('month', (($2::timestamptz - interval '1 millisecond') AT TIME ZONE 'America/Chicago'))::date
  GROUP BY s.idea_id
),
acts AS (
  SELECT
    a.idea_id,
    COUNT(*)::int AS activities,
    COALESCE(SUM(COALESCE(a.volume, 0)), 0)::int AS volume,
    ARRAY_REMOVE(ARRAY_AGG(DISTINCT a.bot_name ORDER BY a.bot_name), NULL) AS bots
  FROM marketing.bot_activity_log a
  WHERE a.status <> 'cancelled'
    AND a.launched_at >= $1
    AND a.launched_at < $2
  GROUP BY a.idea_id
),
jobs AS (
  SELECT
    COALESCE(NULLIF(TRIM(va.idea_id), ''), 'unknown') AS idea_id,
    COUNT(*)::int AS leads,
    COUNT(*) FILTER (WHERE COALESCE(va.sold, false))::int AS sold_jobs,
    COALESCE(SUM(COALESCE(va.sold_value, 0)) FILTER (WHERE COALESCE(va.sold, false)), 0) AS revenue,
    COALESCE(SUM(CASE WHEN COALESCE(va.is_final_gp_ready, false) THEN va.final_gross_profit ELSE 0 END), 0) AS final_gp,
    COUNT(*) FILTER (
      WHERE COALESCE(va.sold, false) AND NOT COALESCE(va.is_final_gp_ready, false)
    )::int AS sold_pending_gp
  FROM marketing.v_job_attribution va
  WHERE NOT COALESCE(va.is_excluded, false)
    AND va.lead_created_at >= $1
    AND va.lead_created_at < $2
  GROUP BY COALESCE(NULLIF(TRIM(va.idea_id), ''), 'unknown')
),
idea_ids AS (
  SELECT idea_id FROM marketing.idea_registry
  UNION
  SELECT idea_id FROM spend
  UNION
  SELECT idea_id FROM acts
  UNION
  SELECT idea_id FROM jobs
)
SELECT
  i.idea_id,
  COALESCE(r.idea_name, CASE WHEN i.idea_id = 'unknown' THEN 'Unknown attribution' ELSE i.idea_id END) AS idea_name,
  r.status,
  COALESCE(r.channels, '{}'::text[]) AS channels,
  COALESCE(s.spend, 0) AS spend,
  COALESCE(a.activities, 0) AS activities,
  COALESCE(a.volume, 0) AS volume,
  COALESCE(a.bots, '{}'::text[]) AS bots,
  COALESCE(j.leads, 0) AS leads,
  COALESCE(j.sold_jobs, 0) AS sold_jobs,
  COALESCE(j.revenue, 0) AS revenue,
  COALESCE(j.final_gp, 0) AS final_gp,
  COALESCE(j.sold_pending_gp, 0) AS sold_pending_gp
FROM idea_ids i
LEFT JOIN marketing.idea_registry r ON r.idea_id = i.idea_id
LEFT JOIN spend s ON s.idea_id = i.idea_id
LEFT JOIN acts a ON a.idea_id = i.idea_id
LEFT JOIN jobs j ON j.idea_id = i.idea_id
ORDER BY
  CASE WHEN i.idea_id = 'unknown' THEN 1 ELSE 0 END,
  i.idea_id ASC
`;

const ACTIVITY_LOG_SQL = `
SELECT
  a.id::text AS id,
  a.launched_at,
  a.bot_name,
  a.idea_id,
  a.activity_type,
  a.channel,
  a.volume,
  a.spend,
  a.spend_status,
  a.vendor_ref,
  a.summary,
  a.evidence
FROM marketing.bot_activity_log a
WHERE a.status <> 'cancelled'
  AND a.launched_at >= $1
  AND a.launched_at < $2
ORDER BY a.launched_at DESC NULLS LAST
LIMIT 200
`;

const RECENT_ACTIVITY_SQL = `
SELECT
  a.id::text AS id,
  a.launched_at,
  a.bot_name,
  a.idea_id,
  a.activity_type,
  a.channel,
  a.volume,
  a.spend,
  a.spend_status,
  a.vendor_ref,
  a.summary,
  a.evidence
FROM marketing.bot_activity_log a
WHERE a.status <> 'cancelled'
  AND a.launched_at >= $1
  AND a.launched_at < $2
ORDER BY a.launched_at DESC NULLS LAST
LIMIT 25
`;

const ATTRIBUTED_JOBS_SQL = `
SELECT
  COALESCE(NULLIF(TRIM(va.idea_id), ''), 'unknown') AS idea_id,
  va.job_jnid::text AS job_jnid,
  COALESCE(va.job_number, j.number) AS job_number,
  COALESCE(
    NULLIF(TRIM(j.primary_contact_name), ''),
    NULLIF(TRIM(j.name), ''),
    NULLIF(TRIM(va.job_name), '')
  ) AS homeowner,
  COALESCE(NULLIF(TRIM(j.address_line1), ''), NULLIF(TRIM(va.address_line1), '')) AS street,
  COALESCE(va.sold, false) AS sold,
  COALESCE(va.sold_value, 0) AS sold_value,
  va.final_gross_profit,
  va.is_final_gp_ready
FROM marketing.v_job_attribution va
LEFT JOIN public.jobs j ON j.jnid::text = va.job_jnid::text
WHERE NOT COALESCE(va.is_excluded, false)
  AND va.lead_created_at >= $1
  AND va.lead_created_at < $2
ORDER BY va.lead_created_at DESC NULLS LAST
LIMIT 500
`;

function emptyKpisFromSources(
  sources: OwnersReportLeadSourceRow[],
): OwnersReportKpis {
  const leads = sources.reduce((s, r) => s + r.leads, 0);
  const soldJobs = sources.reduce((s, r) => s + r.soldJobs, 0);
  const revenue = money(sources.reduce((s, r) => s + r.revenue, 0));
  const billedRevenue = money(sources.reduce((s, r) => s + r.billedRevenue, 0));
  const finalGrossProfit = money(
    sources.reduce((s, r) => s + r.finalGrossProfit, 0),
  );
  const soldPendingGpCount = sources.reduce(
    (s, r) => s + r.soldPendingGpCount,
    0,
  );
  return {
    spend: 0,
    activities: 0,
    volume: 0,
    leads,
    soldJobs,
    revenue,
    billedRevenue,
    finalGrossProfit,
    soldPendingGpCount,
    roi: null,
    unknownAttributionPct: 0,
  };
}

function buildKpisFromIdeas(ideas: OwnersReportIdeaRow[]): OwnersReportKpis {
  const spend = money(ideas.reduce((s, r) => s + r.spend, 0));
  const activities = ideas.reduce((s, r) => s + r.activities, 0);
  const volume = ideas.reduce((s, r) => s + r.volume, 0);
  const leads = ideas.reduce((s, r) => s + r.leads, 0);
  const soldJobs = ideas.reduce((s, r) => s + r.soldJobs, 0);
  const revenue = money(ideas.reduce((s, r) => s + r.revenue, 0));
  const finalGrossProfit = money(
    ideas.reduce((s, r) => s + r.finalGrossProfit, 0),
  );
  const soldPendingGpCount = ideas.reduce(
    (s, r) => s + r.soldPendingGpCount,
    0,
  );
  const unknownLeads =
    ideas.find((r) => r.ideaId === "unknown")?.leads ?? 0;
  // billed revenue is tracked on byLeadSource; ideas path uses sold revenue for KPI strip.
  return {
    spend,
    activities,
    volume,
    leads,
    soldJobs,
    revenue,
    billedRevenue: 0,
    finalGrossProfit,
    soldPendingGpCount,
    roi: computeRoi(finalGrossProfit, spend),
    unknownAttributionPct: computeUnknownAttributionPct(unknownLeads, leads),
  };
}

async function loadByLeadSource(
  window: OwnersReportWindow,
): Promise<OwnersReportLeadSourceRow[]> {
  const rows = await queryReadOnly<SourceAggRow>(LEAD_SOURCE_SQL, [
    window.from,
    window.to,
  ]);
  return rows.map(mapSource);
}

async function loadMarketingPayload(
  window: OwnersReportWindow,
): Promise<{
  ideas: OwnersReportIdeaRow[];
  recentActivities: OwnersReportActivityLogRow[];
  kpis: OwnersReportKpis;
}> {
  const [ideaRows, activityRows, jobRows, recentRows] = await Promise.all([
    queryReadOnly<IdeaAggRow>(IDEA_AGG_SQL, [window.from, window.to]),
    queryReadOnly<ActivityDbRow>(ACTIVITY_LOG_SQL, [window.from, window.to]),
    queryReadOnly<JobAttrRow>(ATTRIBUTED_JOBS_SQL, [window.from, window.to]),
    queryReadOnly<ActivityDbRow>(RECENT_ACTIVITY_SQL, [window.from, window.to]),
  ]);

  const activitiesByIdea = new Map<string, OwnersReportActivityLogRow[]>();
  for (const row of activityRows) {
    const mapped = mapActivity(row);
    const list = activitiesByIdea.get(mapped.ideaId) ?? [];
    list.push(mapped);
    activitiesByIdea.set(mapped.ideaId, list);
  }

  const jobsByIdea = new Map<string, OwnersReportAttributedJob[]>();
  for (const row of jobRows) {
    const ideaId = row.idea_id || "unknown";
    const list = jobsByIdea.get(ideaId) ?? [];
    list.push({
      jobJnid: row.job_jnid,
      label: formatAttributedJobLabel({
        homeowner: row.homeowner,
        street: row.street,
        jobNumber: row.job_number,
      }),
      sold: Boolean(row.sold),
      soldValue: money(row.sold_value),
      finalGrossProfit:
        row.is_final_gp_ready === true ? money(row.final_gross_profit) : null,
    });
    jobsByIdea.set(ideaId, list);
  }

  const ideas: OwnersReportIdeaRow[] = ideaRows.map((row) => {
    const spend = money(row.spend);
    const leads = num(row.leads);
    const soldJobs = num(row.sold_jobs);
    const finalGrossProfit = money(row.final_gp);
    return {
      ideaId: row.idea_id,
      ideaName: row.idea_name ?? row.idea_id,
      status: row.status,
      bots: row.bots ?? [],
      channels: row.channels ?? [],
      activities: num(row.activities),
      volume: num(row.volume),
      spend,
      leads,
      soldJobs,
      revenue: money(row.revenue),
      finalGrossProfit,
      soldPendingGpCount: num(row.sold_pending_gp),
      roi: computeRoi(finalGrossProfit, spend),
      cpl: computeCpl(spend, leads),
      cps: computeCps(spend, soldJobs),
      activityLog: activitiesByIdea.get(row.idea_id) ?? [],
      attributedJobs: jobsByIdea.get(row.idea_id) ?? [],
    };
  });

  const kpis = buildKpisFromIdeas(ideas);
  // Prefer billed revenue from lead-source funnel (same window) when available —
  // filled by caller. Keep idea-derived billed at 0 here.

  return {
    ideas,
    recentActivities: recentRows.map(mapActivity),
    kpis,
  };
}

async function loadOwnersReportPayload(
  window: OwnersReportWindow,
): Promise<OwnersReportResponse> {
  const byLeadSource = await loadByLeadSource(window);
  const sourceKpis = emptyKpisFromSources(byLeadSource);

  try {
    const marketing = await loadMarketingPayload(window);
    return {
      available: true,
      generatedAt: new Date().toISOString(),
      marketingSchemaReady: true,
      window: {
        key: window.key,
        label: window.label,
        from: window.fromKey,
        to: window.toKey,
        timezone: OWNERS_REPORT_TZ,
      },
      kpis: {
        ...marketing.kpis,
        // Prefer live billed revenue from CRM lead-source funnel.
        billedRevenue: sourceKpis.billedRevenue,
        // If marketing has no attributed leads yet, keep CRM funnel lead totals
        // visible in the KPI strip so the page is still useful.
        leads: marketing.kpis.leads > 0 ? marketing.kpis.leads : sourceKpis.leads,
        soldJobs:
          marketing.kpis.soldJobs > 0
            ? marketing.kpis.soldJobs
            : sourceKpis.soldJobs,
        revenue:
          marketing.kpis.revenue > 0
            ? marketing.kpis.revenue
            : sourceKpis.revenue,
        finalGrossProfit:
          marketing.kpis.finalGrossProfit > 0
            ? marketing.kpis.finalGrossProfit
            : sourceKpis.finalGrossProfit,
        soldPendingGpCount:
          marketing.kpis.soldPendingGpCount > 0
            ? marketing.kpis.soldPendingGpCount
            : sourceKpis.soldPendingGpCount,
        roi: computeRoi(
          marketing.kpis.finalGrossProfit > 0
            ? marketing.kpis.finalGrossProfit
            : sourceKpis.finalGrossProfit,
          marketing.kpis.spend,
        ),
      },
      ideas: marketing.ideas,
      byLeadSource,
      recentActivities: marketing.recentActivities,
    };
  } catch (err) {
    if (!isMarketingSchemaMissing(err)) throw err;
    return {
      available: true,
      generatedAt: new Date().toISOString(),
      marketingSchemaReady: false,
      window: {
        key: window.key,
        label: window.label,
        from: window.fromKey,
        to: window.toKey,
        timezone: OWNERS_REPORT_TZ,
      },
      kpis: sourceKpis,
      ideas: [],
      byLeadSource,
      recentActivities: [],
    };
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const windowParam = searchParams.get("window");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const window = resolveOwnersReportWindow(windowParam, fromParam, toParam);
    const cacheKey = `${CACHE_PREFIX}${window.key}:${window.fromKey}:${window.toKey}`;

    const payload = await withServerCache(cacheKey, DEFAULT_TTL_MS, () =>
      loadOwnersReportPayload(window),
    );

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[api/owners-report]", err);
    return NextResponse.json(
      { available: false, error: "Owners report data unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
