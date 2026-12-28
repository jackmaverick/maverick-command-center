import { NextResponse } from "next/server";
import { query as runQuery } from "@/lib/db";
import { NOT_A_CAMPAIGN } from "@/lib/campaigns/why";
import {
  chicagoWeekKeys,
  deriveCampaignStatus,
  fillWeeks,
  LIVE_WINDOW_DAYS,
  type CampaignStatus,
  type StatusInput,
  type WeekCount,
} from "@/lib/campaigns/status";
import {
  addToBuckets,
  classifyOutreach,
  describeLiveGuard,
  emptyBuckets,
  ENGINE_SERVICES,
  expectedIntervalS,
  isServiceStale,
  seqEffectiveState,
  serviceStaleAfterS,
  topReasonList,
  type BucketTotals,
  type OutreachFactRow,
} from "@/lib/campaigns/classify";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

/*
 * Campaigns tab API. READ-ONLY: every statement below is a plain SELECT.
 * JobNimbus-synced tables (activities) are only ever read.
 * The response carries aggregate counts and config labels only: no homeowner
 * names, phone numbers, email addresses or message bodies leave the server.
 */

const TZ = "America/Chicago";
// Start of the 12-week window: Monday 00:00 CT, 11 weeks before this week's Monday.
const WINDOW_START = `((date_trunc('week', now() AT TIME ZONE '${TZ}') - interval '11 weeks') AT TIME ZONE '${TZ}')`;
const RECENT = `(now() - interval '${LIVE_WINDOW_DAYS} days')`;
// Test/excluded jobs: mirrors the seq engine's own exclusion, not a name match. The engine skips a job when
//  (1) its number is in public.seq_job_exclusions  (seq_due_outreach, seq_check_job_exits, seq_record_live_check
//      and worker.py excluded_numbers(): "seq_job_exclusions x JOIN jobs jx ON jx.number = x.job_number"), or
//  (2) its jnid is in the campaign's settings.excluded_job_jnids (worker.py claim_live_refusal;
//      seq_claim_exclusion), or, for filing_claim, its primary contact is in settings.excluded_contact_jnids.
// Aliases: <a> = the seq row (needs job_jnid, campaign_key), j = public.jobs, c = public.seq_campaigns.
const seqExcluded = (a: string) => `(
  EXISTS (SELECT 1 FROM public.seq_job_exclusions x WHERE x.job_number = j.number)
  OR ${a}.job_jnid IN (SELECT jsonb_array_elements_text(COALESCE(c.settings->'excluded_job_jnids', '[]'::jsonb)))
  OR (c.key = 'filing_claim' AND j.primary_contact_jnid IN (SELECT jsonb_array_elements_text(COALESCE(c.settings->'excluded_contact_jnids', '[]'::jsonb)))))`;
const SEQ_JOINS = (a: string) => `LEFT JOIN public.jobs j ON j.jnid = ${a}.job_jnid LEFT JOIN public.seq_campaigns c ON c.key = ${a}.campaign_key`;
const ctDay = (col: string) => `((${col}) AT TIME ZONE '${TZ}')::date = (now() AT TIME ZONE '${TZ}')::date`;
const SEQ_NOT_TEST = `NOT COALESCE(${seqExcluded("o")}, false)`;
const SEQ_REAL = `(o.sent_at IS NOT NULL OR o.status = 'sent')`;
const wk = (col: string) => `to_char(date_trunc('week', (${col}) AT TIME ZONE '${TZ}'), 'YYYY-MM-DD')`;

type WeekRow = { key: string; wk: string; real: number | null; not_sent: number | null; step_off?: number | null };

export interface SeqEngineInfo {
  enabled: boolean;
  /** seq_campaigns.settings->>'send_live' */
  sendLive: boolean;
  /** seq_campaigns.settings->>'live_guard' (null = the engine default for that campaign). */
  liveGuard: string | null;
  guardLabel: string;
  /** enabled=false (or every step off) wins over send_live. */
  effective: "off" | "shadow" | "live";
  offReason: string | null;
  stepsEnabled: number;
  stepsTotal: number;
  /** Is the campaign's send window open right now (seq_clamp_send_at). */
  windowOpenNow: boolean | null;
}

export interface BucketBreakdown {
  total: number;
  reasons: { reason: string; n: number }[];
}

export interface NotSentBreakdown {
  /** Skips for unrecognised reasons and failures. */
  problems: BucketBreakdown;
  /** exit:*, superseded, replies, completed ... the engine ending a row on purpose. */
  normalExits: BucketBreakdown;
  /** Rows held or cancelled by hand, send time inside the 12-week window up to now. */
  holds: BucketBreakdown;
  /** Held rows whose send time is still in the future ("held, upcoming"). */
  holdsUpcoming: BucketBreakdown;
  /** Rows skipped because their step is switched off. */
  stepOff: BucketBreakdown;
}

export interface C11Info {
  /** Queued rows the engine deferred (seq_outreach.delay_reason set). */
  deferred: number;
  /** Deferred rows whose reason is one of seq_settings.conversation_bridge_reasons. */
  deferredForBridge: number;
  /** Rows held or cancelled by hand, send time in the 12-week window up to now. */
  held12w: number;
  /** Held rows whose send time is still in the future. */
  heldUpcoming: number;
  /** Channel-scoped reply stops (seq_channel_stops): active now / all time, per channel. */
  channelStops: { channel: string; active: number; total: number }[];
  /** Bridge opener will be used: seq_settings.conversation_bridge_enabled AND an approved+active opener exists. */
  bridgeApplies: boolean;
}

export interface CampaignRow {
  id: string;
  name: string;
  group: string;
  source: string;
  manual: boolean;
  /** false for rows listed but with no data source behind them yet. */
  wired: boolean;
  /** true for catch-all rows that are not campaigns (left out of the summary counts). */
  notCampaign?: boolean;
  status: CampaignStatus;
  statusReason: string;
  lastRealSendAt: string | null;
  sendsVisible: boolean;
  real12w: number | null;
  /** Real problems only (seq: failures + unrecognised skips; other sources: their own failed/skipped counts). */
  notSent12w: number;
  stepOff12w: number;
  /** All-time real sends (seq rows only; null where not tracked). */
  sentAllTime: number | null;
  /** Rows due but not sent: queued past send time (seq) / pending >1h past due (scheduled). */
  duePast: number | null;
  /** Rows queued/pending with a send time in the future. */
  upcoming: number | null;
  /** Real sends since midnight Central. */
  sentToday: number | null;
  /** Real sends in the last 7 days. */
  sent7d: number | null;
  /** Due within the last 24 hours and not yet sent. */
  dueNow: number | null;
  /** Past due by more than 24 hours and still not sent. */
  overdue24h: number | null;
  /** Next scheduled send time (ISO) and the Central date it falls on, with how many rows go that day. */
  nextAt: string | null;
  nextDay: string | null;
  nextDayCount: number | null;
  notSentLabel: string;
  /** Review system only: shadow decisions (distinct homeowner+step per week) in 12 weeks. Never counted as problems. */
  shadowDecisions12w?: number;
  weekly: WeekCount[];
  issues: string[];
  working: string[];
  engine?: SeqEngineInfo;
  breakdown?: NotSentBreakdown;
  c11?: C11Info;
}

export interface WorkerRow {
  service: string;
  label: string;
  version: string | null;
  status: string | null;
  mode: string | null;
  lastBeatAt: string | null;
  /** How often it is meant to beat (service_heartbeats.expected_interval_s, else 300 s), and when it counts as stale. */
  beatEveryS: number;
  intervalSource: string;
  staleAfterS: number;
  stale: boolean;
  detail: Record<string, number | null>;
}

export interface EngineSettingsInfo {
  sendEnabled: boolean | null;
  conversationBridgeEnabled: boolean | null;
  conversationBridgeReasons: string[];
  dailyCap: Record<string, number> | null;
  jnActionsEnabled: boolean | null;
  jnTaskRunnerEnabled: boolean | null;
  bridgeOpeners: { key: string; channel: string; approved: boolean; active: boolean; note: string | null }[];
  /** The opener the worker would use: approved AND active. */
  activeOpener: string | null;
}

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function groupWeeks(rows: WeekRow[]): Map<string, WeekRow[]> {
  const m = new Map<string, WeekRow[]>();
  for (const r of rows) {
    const list = m.get(r.key) ?? [];
    list.push(r);
    m.set(r.key, list);
  }
  return m;
}

function sum(weeks: WeekCount[], field: "real" | "notSent" | "stepOff"): number {
  return weeks.reduce((acc, w) => acc + (w[field] ?? 0), 0);
}

function topReasons(rows: { reason: string; n: number }[], limit = 4): string {
  return rows
    .sort((a, b) => b.n - a.n)
    .slice(0, limit)
    .map((r) => `${r.reason} ${r.n}`)
    .join(", ");
}

const SEQ_GROUP: Record<string, string> = {
  estimate_sent: "Estimate Sent",
  filing_claim: "Insurance follow-up",
  sent_est_insurance: "Insurance follow-up",
  waiting_on_claim: "Insurance follow-up",
  adjuster_appt_sched: "Insurance follow-up",
  undecided_filing: "Insurance follow-up",
};

const SCHEDULED_GROUPS: Record<string, string> = {
  appt_reminders: "Appointment reminders & confirmations",
  production_texts: "Production texts (delivery, install, dates confirmed)",
  contact_info_gap: "Contact-info gap asks",
  other_scheduled: "Other scheduled messages (not a campaign)",
};

const OUTBOUND_LABELS: Record<string, { name: string; group: string }> = {
  repair_collections: { name: "Repair collections", group: "Collections" },
  "storm-hail-1in": { name: "Storm hail 1-inch email", group: "Storm / marketing" },
};

// Coalesce simultaneous reads only. Every subsequent refresh gets a new report.
let active: Promise<NextResponse> | undefined;

export async function GET() {
  active ??= loadCampaigns().finally(() => { active = undefined; });
  return (await active).clone();
}

// Limit the work submitted to the five-slot pool. Waiting for a slot inside
// pg for more than five seconds otherwise aborts the entire report.
function campaignReader() {
  const lanes = Array.from({ length: 4 }, () => Promise.resolve());
  let next = 0;
  let failed = false;
  return function query<T>(sql: string): Promise<T[]> {
    const lane = next++ % lanes.length;
    const result = lanes[lane].then(() => {
      if (failed) throw new Error("Campaign read cancelled");
      return runQuery<T>(sql);
    });
    lanes[lane] = result.then(() => {}, () => { failed = true; });
    return result;
  };
}

async function loadCampaigns() {
  const query = campaignReader();
  try {
    const now = new Date();
    const weekKeys = chicagoWeekKeys(now);

    const [
      seqCampaigns,
      seqFacts,
      seqTotals,
      seqNext,
      seqDeferred,
      seqStops,
      seqEnroll,
      engineSettings,
      bridgeOpeners,
      heartbeats,
      dayZero,
      schedWeekly,
      schedTotals,
      schedIssues,
      outWeekly,
      outTotals,
      rvWeekly,
      rvTotals,
      legacyReview,
      mainTexts,
    ] = await Promise.all([
      query<{
        key: string;
        name: string;
        owner_bot: string | null;
        enabled: boolean;
        send_live: boolean;
        live_guard: string | null;
        off_reason: string | null;
        steps_total: number;
        steps_enabled: number;
        window_open: boolean | null;
      }>(
        `SELECT c.key, c.name, c.owner_bot, c.enabled,
                COALESCE((c.settings->>'send_live')::boolean, false) AS send_live,
                c.settings->>'live_guard' AS live_guard,
                c.settings->>'off_reason' AS off_reason,
                (SELECT count(*) FROM public.seq_campaign_steps s WHERE s.campaign_key = c.key)::int AS steps_total,
                (SELECT count(*) FROM public.seq_campaign_steps s WHERE s.campaign_key = c.key AND s.step_enabled)::int AS steps_enabled,
                (public.seq_clamp_send_at(now(), c.send_window) = now()) AS window_open
           FROM public.seq_campaigns c
          ORDER BY c.key`,
      ),
      // One row per (week, status, skip_reason, sent?) from the start of the 12-week window onward (exits dated
      // later than today count too: a queued row that is cancelled keeps its original send time). Bucketing into real /
      // normal exit / hold / step off / problem happens in classify.ts so the rules are unit-tested.
      query<OutreachFactRow & { key: string }>(
        `SELECT o.campaign_key AS key, ${wk("COALESCE(o.sent_at, o.send_at)")} AS wk, o.status, o.skip_reason,
                (o.sent_at IS NOT NULL) AS sent, (o.sent_at IS NULL AND o.send_at > now()) AS future, count(*)::int AS n
           FROM public.seq_outreach o
           ${SEQ_JOINS("o")}
          WHERE ${SEQ_NOT_TEST} AND o.status <> 'queued'
            AND COALESCE(o.sent_at, o.send_at) >= ${WINDOW_START}
          GROUP BY 1, 2, 3, 4, 5, 6`,
      ),
      query<{
        key: string;
        last_sent: Date | null;
        sent_all_time: number;
        sent_today: number;
        sent_7d: number;
        real_recent: number;
        failed_recent: number;
        queued_past_due: number;
        daily_cap_holds: number;
        due_now: number;
        overdue_24h: number;
        upcoming: number;
        next_at: Date | null;
        deferred: number;
        excluded_rows: number;
      }>(
        `SELECT o.campaign_key AS key,
                max(o.sent_at) FILTER (WHERE ${SEQ_NOT_TEST}) AS last_sent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND ${SEQ_REAL})::int AS sent_all_time,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.sent_at IS NOT NULL AND ${ctDay("o.sent_at")})::int AS sent_today,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.sent_at >= now() - interval '7 days')::int AS sent_7d,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.sent_at >= ${RECENT})::int AS real_recent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'failed' AND o.send_at >= ${RECENT})::int AS failed_recent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at < now())::int AS queued_past_due,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND cap.held)::int AS daily_cap_holds,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND cap.held IS NULL AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at < now() AND o.send_at >= now() - interval '24 hours')::int AS due_now,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND cap.held IS NULL AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at < now() - interval '24 hours')::int AS overdue_24h,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at >= now())::int AS upcoming,
                min(o.send_at) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at >= now()) AS next_at,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.delay_reason IS NOT NULL)::int AS deferred,
                count(*) FILTER (WHERE ${seqExcluded("o")})::int AS excluded_rows
           FROM public.seq_outreach o
           ${SEQ_JOINS("o")}
           -- Mirror seq_due_outreach across jobs. Only the scheduled day's cap can
           -- excuse a delay, and only until the next permitted window opens.
           LEFT JOIN LATERAL (
             SELECT true AS held FROM public.seq_outreach s
              WHERE o.campaign_key = 'estimate_sent' AND c.enabled
                AND coalesce((c.settings->>'send_live')::boolean, true)
                AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at < now()
                AND now() < public.seq_clamp_send_at(
                  ((o.send_at AT TIME ZONE '${TZ}')::date + 1)::timestamp AT TIME ZONE '${TZ}', c.send_window)
                AND s.status = 'sent' AND s.channel = o.channel
                AND (s.sent_at AT TIME ZONE '${TZ}')::date = (o.send_at AT TIME ZONE '${TZ}')::date
                AND (s.contact_jnid = o.contact_jnid
                  OR (o.channel = 'email' AND s.to_email = o.to_email)
                  OR (o.channel = 'text' AND s.to_phone = o.to_phone))
              LIMIT 1
           ) cap ON true
          GROUP BY 1`,
      ),
      // Upcoming queued rows per CT day, so "next scheduled" can show the date and how many go that day.
      query<{ key: string; d: string; n: number }>(
        `SELECT o.campaign_key AS key, to_char(o.send_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS d, count(*)::int AS n
           FROM public.seq_outreach o
           ${SEQ_JOINS("o")}
          WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at >= now()
          GROUP BY 1, 2`,
      ),
      // Queued rows that C11 deferred (delay_reason set), by reason.
      query<{ key: string; reason: string; n: number }>(
        `SELECT o.campaign_key AS key, o.delay_reason AS reason, count(*)::int AS n
           FROM public.seq_outreach o
           ${SEQ_JOINS("o")}
          WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.delay_reason IS NOT NULL
          GROUP BY 1, 2`,
      ),
      // Channel-scoped reply stops. "Active" mirrors seq_channel_stopped(): not cleared, and created since the
      // job's last status change.
      query<{ key: string; channel: string; active: number; total: number }>(
        `SELECT s.campaign_key AS key, s.channel,
                count(*) FILTER (WHERE s.cleared_at IS NULL
                                   AND s.created_at >= COALESCE(to_timestamp(NULLIF(j.jn_date_status_change, 0)), '-infinity'::timestamptz))::int AS active,
                count(*)::int AS total
           FROM public.seq_channel_stops s
           ${SEQ_JOINS("s")}
          WHERE NOT COALESCE(${seqExcluded("s")}, false)
          GROUP BY 1, 2`,
      ),
      query<{ key: string; active: number; enrolled_12w: number }>(
        `SELECT e.campaign_key AS key,
                count(*) FILTER (WHERE e.state = 'active')::int AS active,
                count(*) FILTER (WHERE e.entered_at >= ${WINDOW_START})::int AS enrolled_12w
           FROM public.seq_enrollments e
           ${SEQ_JOINS("e")}
          WHERE NOT COALESCE(${seqExcluded("e")}, false)
          GROUP BY 1`,
      ),
      // Engine-wide switches. Whitelisted keys only (the table also holds a token hash and templates).
      query<{ key: string; value: unknown; updated_at: Date | null }>(
        `SELECT key, value, updated_at FROM public.seq_settings
          WHERE key IN ('send_enabled', 'conversation_bridge_enabled', 'conversation_bridge_reasons', 'daily_cap',
                        'jn_actions_enabled', 'jn_task_runner_enabled')`,
      ),
      // Bridge openers: key/channel/flags/label only. The opener text (body) never leaves the database.
      query<{ key: string; channel: string; approved: boolean; active: boolean; note: string | null }>(
        `SELECT key, channel, approved, active, note FROM public.seq_bridge_openers ORDER BY key`,
      ),
      query<{
        service: string;
        version: string | null;
        status: string | null;
        last_beat_at: Date | null;
        last_ok_at: Date | null;
        expected_interval_s: number | null;
        mode: string | null;
        due: number | null;
        sent: number | null;
        shadow: number | null;
        errors: number | null;
        held: number | null;
        delivered: number | null;
      }>(
        `SELECT service, version, status, last_beat_at, last_ok_at, expected_interval_s,
                detail->>'mode' AS mode,
                (detail->>'due')::int AS due, (detail->>'sent')::int AS sent,
                (detail->>'shadow')::int AS shadow, (detail->>'errors')::int AS errors,
                (detail->>'held')::int AS held, (detail->>'delivered')::int AS delivered
           FROM public.service_heartbeats
          WHERE service IN ('mac-mini:seq-send-worker', 'mac-mini:seq-worker-watchdog', 'supabase:seq-engine-deadman', 'mac-mini:review-system')`,
      ),
      // JobNimbus automation Day 0 claim email. activity_date stores CT wall-clock time
      // tagged +00, so re-read it as CT. Sends to an internal maverickexteriors address are tests.
      query<WeekRow & { tests: number; last_sent: Date | null; real_recent: number; sent_today: number; sent_7d: number }>(
        `WITH a AS (
           SELECT ((activity_date AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}') AS sent_at,
                  content ~* 'to:[^\\n]{0,80}@maverickexteriors' AS internal
             FROM public.activities
            WHERE performed_by_name = 'Automation (Job)' AND deleted_at IS NULL
              AND (subject ILIKE '%claim number matters%' OR content ILIKE '%why the claim number matters%'))
         SELECT 'jn_day0_claim_email' AS key, ${wk("sent_at")} AS wk,
                count(*) FILTER (WHERE NOT internal)::int AS real, 0 AS not_sent,
                count(*) FILTER (WHERE internal)::int AS tests,
                NULL::timestamptz AS last_sent, 0 AS real_recent, 0 AS sent_today, 0 AS sent_7d
           FROM a WHERE sent_at >= ${WINDOW_START} GROUP BY 2
         UNION ALL
         SELECT 'jn_day0_claim_email', NULL, 0, 0, 0,
                max(sent_at) FILTER (WHERE NOT internal) AS last_sent,
                count(*) FILTER (WHERE NOT internal AND sent_at >= ${RECENT})::int AS real_recent,
                count(*) FILTER (WHERE NOT internal AND ${ctDay("sent_at")})::int AS sent_today,
                count(*) FILTER (WHERE NOT internal AND sent_at >= now() - interval '7 days')::int AS sent_7d
           FROM a`,
      ),
      query<WeekRow>(
        `WITH s AS (
           SELECT CASE WHEN outreach_type LIKE 'appt\\_%' THEN 'appt_reminders'
                       WHEN outreach_type LIKE 'prod\\_%' OR outreach_type LIKE 'gutter\\_%' THEN 'production_texts'
                       WHEN outreach_type LIKE 'contact\\_info\\_gap%' THEN 'contact_info_gap'
                       ELSE 'other_scheduled' END AS key,
                  status, CASE WHEN status = 'sent' THEN COALESCE(sent_at, scheduled_for) ELSE scheduled_for END AS at
             FROM public.scheduled_outreach)
         SELECT key, ${wk("at")} AS wk,
                count(*) FILTER (WHERE status = 'sent')::int AS real,
                count(*) FILTER (WHERE status IN ('failed','skipped','expired','dry_run_sent'))::int AS not_sent
           FROM s WHERE at >= ${WINDOW_START} AND at <= now() GROUP BY 1, 2`,
      ),
      query<{
        key: string;
        last_sent: Date | null;
        real_recent: number;
        failed_recent: number;
        stuck_sending: number;
        pending_past_due: number;
        overdue_24h: number;
        upcoming: number;
        next_at: Date | null;
        sent_today: number;
        sent_7d: number;
      }>(
        `WITH s AS (
           SELECT CASE WHEN outreach_type LIKE 'appt\\_%' THEN 'appt_reminders'
                       WHEN outreach_type LIKE 'prod\\_%' OR outreach_type LIKE 'gutter\\_%' THEN 'production_texts'
                       WHEN outreach_type LIKE 'contact\\_info\\_gap%' THEN 'contact_info_gap'
                       ELSE 'other_scheduled' END AS key, *
             FROM public.scheduled_outreach)
         SELECT key, max(sent_at) FILTER (WHERE status = 'sent') AS last_sent,
                count(*) FILTER (WHERE status = 'sent' AND sent_at >= ${RECENT})::int AS real_recent,
                count(*) FILTER (WHERE status = 'failed' AND scheduled_for >= ${RECENT})::int AS failed_recent,
                count(*) FILTER (WHERE status = 'sending' AND updated_at < now() - interval '1 hour')::int AS stuck_sending,
                count(*) FILTER (WHERE status = 'pending' AND scheduled_for < now() - interval '1 hour')::int AS pending_past_due,
                count(*) FILTER (WHERE status = 'pending' AND scheduled_for < now() - interval '24 hours')::int AS overdue_24h,
                count(*) FILTER (WHERE status = 'pending' AND scheduled_for >= now())::int AS upcoming,
                min(scheduled_for) FILTER (WHERE status = 'pending' AND scheduled_for >= now()) AS next_at,
                count(*) FILTER (WHERE status = 'sent' AND ${ctDay("sent_at")})::int AS sent_today,
                count(*) FILTER (WHERE status = 'sent' AND sent_at >= now() - interval '7 days')::int AS sent_7d
           FROM s GROUP BY 1`,
      ),
      // Per outreach_type problem counts: failures/dry-runs in the window, plus stuck rows of any age.
      query<{ key: string; reason: string; n: number }>(
        `WITH s AS (
           SELECT CASE WHEN outreach_type LIKE 'appt\\_%' THEN 'appt_reminders'
                       WHEN outreach_type LIKE 'prod\\_%' OR outreach_type LIKE 'gutter\\_%' THEN 'production_texts'
                       WHEN outreach_type LIKE 'contact\\_info\\_gap%' THEN 'contact_info_gap'
                       ELSE 'other_scheduled' END AS key, *
             FROM public.scheduled_outreach)
         SELECT key, outreach_type || ': ' || CASE WHEN status = 'sending' THEN 'stuck sending' ELSE status END AS reason,
                count(*)::int AS n
           FROM s
          WHERE (status IN ('failed','skipped','expired','dry_run_sent') AND scheduled_for >= ${WINDOW_START})
             OR (status = 'sending' AND updated_at < now() - interval '1 hour')
             OR (status = 'dry_run_sent')
          GROUP BY 1, 2`,
      ),
      query<WeekRow>(
        `SELECT campaign_slug AS key,
                ${wk("COALESCE(sent_at, created_at)")} AS wk,
                count(*) FILTER (WHERE sent_at IS NOT NULL AND status NOT IN ('failed','queued'))::int AS real,
                count(*) FILTER (WHERE status IN ('failed','queued') OR (sent_at IS NULL AND status = 'bounced'))::int AS not_sent
           FROM public.campaign_outbound_messages
          WHERE COALESCE(sent_at, created_at) >= ${WINDOW_START}
          GROUP BY 1, 2`,
      ),
      query<{
        key: string;
        last_sent: Date | null;
        real_recent: number;
        failed_recent: number;
        stuck_queued: number;
        failed_total: number;
        bounced_total: number;
        sent_today: number;
        sent_7d: number;
      }>(
        `SELECT campaign_slug AS key,
                max(sent_at) FILTER (WHERE status NOT IN ('failed','queued')) AS last_sent,
                count(*) FILTER (WHERE sent_at >= ${RECENT} AND status NOT IN ('failed','queued'))::int AS real_recent,
                count(*) FILTER (WHERE status = 'failed' AND created_at >= ${RECENT})::int AS failed_recent,
                count(*) FILTER (WHERE status = 'queued' AND created_at < now() - interval '1 hour')::int AS stuck_queued,
                count(*) FILTER (WHERE status = 'failed')::int AS failed_total,
                count(*) FILTER (WHERE status = 'bounced')::int AS bounced_total,
                count(*) FILTER (WHERE sent_at IS NOT NULL AND status NOT IN ('failed','queued') AND ${ctDay("sent_at")})::int AS sent_today,
                count(*) FILTER (WHERE sent_at >= now() - interval '7 days' AND status NOT IN ('failed','queued'))::int AS sent_7d
           FROM public.campaign_outbound_messages GROUP BY 1`,
      ),
      // Review system: real touches from rv_sends / rv_member_steps / rv_reply_sends.
      // Shadow = distinct homeowner+step decisions per week that would have sent, were held, or skipped.
      query<WeekRow>(
        `WITH real AS (
           SELECT sent_at FROM public.rv_sends WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_member_steps WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_reply_sends WHERE sent_at IS NOT NULL),
         r AS (SELECT ${wk("sent_at")} AS wk, count(*)::int AS n FROM real WHERE sent_at >= ${WINDOW_START} GROUP BY 1),
         decisions AS (
           SELECT date_trunc('week', at AT TIME ZONE '${TZ}') AS week_start,
                  contact_jnid || '|' || step AS decision_key
             FROM public.rv_shadow_log
            WHERE at >= ${WINDOW_START} AND decision IN ('would_send','hold','skip')
            GROUP BY 1, 2
         ),
         sh AS (
           SELECT to_char(week_start, 'YYYY-MM-DD') AS wk, count(decision_key)::int AS n
             FROM decisions GROUP BY week_start
         )
         SELECT 'rv_review_system' AS key, COALESCE(r.wk, sh.wk) AS wk,
                COALESCE(r.n, 0) AS real, COALESCE(sh.n, 0) AS not_sent
           FROM r FULL OUTER JOIN sh ON r.wk = sh.wk`,
      ),
      query<{
        send_enabled: boolean | null;
        send_enabled_updated: Date | null;
        email_enabled: boolean | null;
        reply_link_enabled: boolean | null;
        referral_enabled: boolean | null;
        daily_cap: number | null;
        last_sent: Date | null;
        real_recent: number;
        sent_today: number;
        sent_7d: number;
        active_members: number;
        upcoming: number;
        due_now: number;
        overdue_24h: number;
        due_past: number;
        next_at: Date | null;
        next_day: string | null;
        next_day_count: number | null;
        templates_total: number;
        templates_approved: number;
        latest_run_at: Date | null;
        latest_run_mode: string | null;
        latest_run_error: string | null;
      }>(
        `WITH real AS (
           SELECT sent_at FROM public.rv_sends WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_member_steps WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_reply_sends WHERE sent_at IS NOT NULL),
         queue AS (
           SELECT next_step_at
             FROM public.rv_members_v
            WHERE status IN ('active', 'pending', 'held')
              AND COALESCE(status_reason, '') <> 'proof_test_row'
              AND (job_number IS NOT NULL OR COALESCE(homeowner, '') NOT ILIKE 'TEST%')),
         next_day AS (
           SELECT to_char(min(next_step_at) AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS d
             FROM queue WHERE next_step_at IS NOT NULL AND next_step_at >= now())
         SELECT (SELECT (value)::text::boolean FROM public.rv_settings WHERE key = 'send_enabled') AS send_enabled,
                (SELECT updated_at FROM public.rv_settings WHERE key = 'send_enabled') AS send_enabled_updated,
                (SELECT (value)::text::boolean FROM public.rv_settings WHERE key = 'email_enabled') AS email_enabled,
                (SELECT (value)::text::boolean FROM public.rv_settings WHERE key = 'reply_link_enabled') AS reply_link_enabled,
                (SELECT (value)::text::boolean FROM public.rv_settings WHERE key = 'referral_enabled') AS referral_enabled,
                (SELECT (value)::text::numeric FROM public.rv_settings WHERE key = 'daily_cap') AS daily_cap,
                (SELECT max(sent_at) FROM real) AS last_sent,
                (SELECT count(*) FROM real WHERE sent_at >= ${RECENT})::int AS real_recent,
                (SELECT count(*) FROM real WHERE ${ctDay("sent_at")})::int AS sent_today,
                (SELECT count(*) FROM real WHERE sent_at >= now() - interval '7 days')::int AS sent_7d,
                (SELECT count(*) FROM queue)::int AS active_members,
                (SELECT count(*) FROM queue WHERE next_step_at IS NOT NULL AND next_step_at >= now())::int AS upcoming,
                (SELECT count(*) FROM queue WHERE next_step_at IS NOT NULL AND next_step_at < now()
                   AND next_step_at >= now() - interval '24 hours')::int AS due_now,
                (SELECT count(*) FROM queue WHERE next_step_at IS NOT NULL AND next_step_at < now() - interval '24 hours')::int AS overdue_24h,
                (SELECT count(*) FROM queue WHERE next_step_at IS NOT NULL AND next_step_at < now())::int AS due_past,
                (SELECT min(next_step_at) FROM queue WHERE next_step_at IS NOT NULL AND next_step_at >= now()) AS next_at,
                (SELECT d FROM next_day) AS next_day,
                (SELECT count(*)::int FROM queue q, next_day nd
                  WHERE q.next_step_at IS NOT NULL AND q.next_step_at >= now()
                    AND to_char(q.next_step_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') = nd.d) AS next_day_count,
                (SELECT count(*) FROM public.rv_templates WHERE active)::int AS templates_total,
                (SELECT count(*) FROM public.rv_templates WHERE active AND approved_at IS NOT NULL)::int AS templates_approved,
                (SELECT started_at FROM public.rv_runs ORDER BY started_at DESC LIMIT 1) AS latest_run_at,
                (SELECT mode FROM public.rv_runs ORDER BY started_at DESC LIMIT 1) AS latest_run_mode,
                (SELECT error FROM public.rv_runs ORDER BY started_at DESC LIMIT 1) AS latest_run_error`,
      ),
      query<WeekRow & { last_sent: Date | null }>(
        `SELECT 'legacy_google_review' AS key, ${wk("last_asked_at")} AS wk, count(*)::int AS real, 0 AS not_sent,
                (SELECT max(last_asked_at) FROM public.google_review_requests) AS last_sent
           FROM public.google_review_requests
          WHERE last_asked_at >= ${WINDOW_START}
          GROUP BY 2
         UNION ALL
         SELECT 'legacy_google_review', NULL, 0, 0, (SELECT max(last_asked_at) FROM public.google_review_requests)`,
      ),
      // Maverick Main line (Quo PN9crfj67P) outbound texts. Manual follow-ups are found by phrase match
      // (a lower bound). Message bodies never leave this query.
      query<{ wk: string | null; total: number; estimate_checkins: number; claim_texts: number; last_estimate: Date | null; last_claim: Date | null }>(
        `WITH m AS (
           SELECT sent_at,
                  message_text ~* '(chance to|had a chance).{0,40}(estimate|quote|proposal)' AS estimate_checkin,
                  message_text ~* 'claim' AND message_text ~* 'claim (number|#)' AS claim_text
             FROM public.sms_messages
            WHERE phone_number_id = 'PN9crfj67P' AND direction = 'outgoing' AND deleted_at IS NULL
              AND sent_at >= ${WINDOW_START} - interval '120 days')
         SELECT ${wk("sent_at")} AS wk, count(*)::int AS total,
                count(*) FILTER (WHERE estimate_checkin)::int AS estimate_checkins,
                count(*) FILTER (WHERE claim_text)::int AS claim_texts,
                NULL::timestamptz AS last_estimate, NULL::timestamptz AS last_claim
           FROM m WHERE sent_at >= ${WINDOW_START} GROUP BY 1
         UNION ALL
         SELECT NULL, 0, 0, 0, max(sent_at) FILTER (WHERE estimate_checkin), max(sent_at) FILTER (WHERE claim_text) FROM m`,
      ),
    ]);

    // ---------- Workers ----------
    const hbBy = new Map(heartbeats.map((h) => [h.service, h]));
    const workers: WorkerRow[] = ENGINE_SERVICES.map((svc) => {
      const h = hbBy.get(svc.service);
      const lastBeat = iso(h?.last_beat_at);
      const stored = h?.expected_interval_s ?? null;
      return {
        service: svc.service,
        label: svc.label,
        version: h?.version ?? null,
        status: h?.status ?? null,
        mode: h?.mode ?? null,
        lastBeatAt: lastBeat,
        beatEveryS: expectedIntervalS(stored),
        intervalSource: stored && stored > 0 ? "service_heartbeats.expected_interval_s" : "default 300s",
        staleAfterS: serviceStaleAfterS(stored),
        stale: isServiceStale(stored, lastBeat, now),
        detail: h
          ? { due: h.due, sent: h.sent, shadow: h.shadow, errors: h.errors, held: h.held, delivered: h.delivered }
          : ({} as Record<string, number | null>),
      };
    });
    const seqWorker = workers.find((w) => w.service === "mac-mini:seq-send-worker");
    const rvWorker = workers.find((w) => w.service === "mac-mini:review-system");
    const seqHb = seqWorker ? { stale: seqWorker.stale, mode: seqWorker.mode } : { stale: true, mode: null };
    const rvHb = rvWorker ? { stale: rvWorker.stale, mode: rvWorker.mode } : { stale: true, mode: null };

    // ---------- Engine-wide settings ----------
    const setting = (k: string): unknown => engineSettings.find((r) => r.key === k)?.value;
    const asBool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
    const bridgeReasons = Array.isArray(setting("conversation_bridge_reasons"))
      ? (setting("conversation_bridge_reasons") as unknown[]).map(String)
      : [];
    const dailyCapRaw = setting("daily_cap");
    const activeOpenerRow = bridgeOpeners.find((o) => o.approved && o.active);
    const engine: EngineSettingsInfo = {
      sendEnabled: asBool(setting("send_enabled")),
      conversationBridgeEnabled: asBool(setting("conversation_bridge_enabled")),
      conversationBridgeReasons: bridgeReasons,
      dailyCap:
        dailyCapRaw && typeof dailyCapRaw === "object"
          ? Object.fromEntries(Object.entries(dailyCapRaw as Record<string, unknown>).map(([k, v]) => [k, num(v)]))
          : null,
      jnActionsEnabled: asBool(setting("jn_actions_enabled")),
      jnTaskRunnerEnabled: asBool(setting("jn_task_runner_enabled")),
      bridgeOpeners: bridgeOpeners.map((o) => ({
        key: o.key,
        channel: o.channel,
        approved: o.approved,
        active: o.active,
        note: o.note,
      })),
      activeOpener: activeOpenerRow?.key ?? null,
    };

    const campaigns: CampaignRow[] = [];
    type Derived = "status" | "statusReason" | "real12w" | "notSent12w" | "stepOff12w";
    type Optional =
      | "wired" | "sentAllTime" | "duePast" | "upcoming" | "sentToday" | "sent7d" | "dueNow" | "overdue24h"
      | "nextAt" | "nextDay" | "nextDayCount" | "engine" | "breakdown" | "c11";
    const push = (
      base: Omit<CampaignRow, Derived | Optional> & Partial<Pick<CampaignRow, Optional>>,
      status: Omit<StatusInput, "lastRealSendAt" | "now" | "queuedPastDue"> & { queuedPastDue?: number },
    ) => {
      const real12w = base.sendsVisible ? sum(base.weekly, "real") : null;
      const notSent12w = sum(base.weekly, "notSent");
      const stepOff12w = base.weekly.reduce((a, w) => a + (w.stepOff ?? 0), 0);
      const s = deriveCampaignStatus({
        ...status,
        queuedPastDue: status.queuedPastDue ?? 0,
        lastRealSendAt: base.lastRealSendAt,
        now,
      });
      if (status.heartbeat?.stale) base.issues.unshift("Worker heartbeat is stale.");
      campaigns.push({
        wired: true,
        sentAllTime: null,
        duePast: null,
        upcoming: null,
        sentToday: null,
        sent7d: null,
        dueNow: null,
        overdue24h: null,
        nextAt: null,
        nextDay: null,
        nextDayCount: null,
        ...base,
        status: s.status,
        statusReason: s.reason,
        real12w,
        notSent12w,
        stepOff12w,
      });
    };

    // ---------- Seq engine campaigns ----------
    const seqF = new Map<string, (OutreachFactRow & { key: string })[]>();
    for (const r of seqFacts) {
      const list = seqF.get(r.key) ?? [];
      list.push(r);
      seqF.set(r.key, list);
    }
    const seqT = new Map(seqTotals.map((r) => [r.key, r]));
    const seqE = new Map(seqEnroll.map((r) => [r.key, r]));
    const bridgeOn = engine.conversationBridgeEnabled === true && engine.activeOpener !== null;
    for (const c of seqCampaigns) {
      const facts = seqF.get(c.key) ?? [];
      const totals: BucketTotals = emptyBuckets();
      const weekRows = new Map<string, WeekRow & { normal_exit: number; hold: number }>();
      let heldUpcoming = 0;
      const pastFacts = facts.filter((f) => !f.future);
      for (const f of facts) {
        const bucket = classifyOutreach({ status: f.status, skipReason: f.skip_reason, sentAt: f.sent ? 1 : null });
        if (bucket === "hold" && f.future) {
          heldUpcoming += f.n;
          continue;
        }
        addToBuckets(totals, bucket, f.n);
        if (!f.wk) continue;
        const w = weekRows.get(f.wk) ?? { key: c.key, wk: f.wk, real: 0, not_sent: 0, step_off: 0, normal_exit: 0, hold: 0 };
        if (bucket === "real") w.real = (w.real ?? 0) + f.n;
        else if (bucket === "problem") w.not_sent = (w.not_sent ?? 0) + f.n;
        else if (bucket === "step_off") w.step_off = (w.step_off ?? 0) + f.n;
        else if (bucket === "normal_exit") w.normal_exit += f.n;
        else if (bucket === "hold") w.hold += f.n;
        weekRows.set(f.wk, w);
      }
      const weekly = fillWeeks(weekKeys, [...weekRows.values()]);
      const breakdown: NotSentBreakdown = {
        problems: { total: totals.problem, reasons: topReasonList(facts, "problem") },
        normalExits: { total: totals.normalExit, reasons: topReasonList(facts, "normal_exit") },
        holds: { total: totals.hold, reasons: topReasonList(pastFacts, "hold") },
        holdsUpcoming: { total: heldUpcoming, reasons: topReasonList(facts.filter((f) => f.future), "hold") },
        stepOff: { total: totals.stepOff, reasons: topReasonList(facts, "step_off") },
      };
      const t = seqT.get(c.key);
      const e = seqE.get(c.key);
      const issues: string[] = [];
      const working: string[] = [];
      const effective = seqEffectiveState({ enabled: c.enabled, sendLive: c.send_live, stepsEnabled: c.steps_enabled });
      const config: StatusInput["config"] = effective === "off" ? "off" : effective === "live" ? "on" : "shadow";
      if (effective === "off") {
        issues.push(
          `OFF: enabled = false${c.send_live ? " (send_live is true, but enabled wins, so nothing sends)" : ""}.${c.off_reason ? ` ${c.off_reason}` : ""}`,
        );
        if (c.enabled && c.steps_enabled === 0) issues.push("All steps are disabled.");
      } else if (c.steps_enabled < c.steps_total) {
        issues.push(`${c.steps_total - c.steps_enabled} of ${c.steps_total} steps disabled.`);
      }
      const capped = config === "on" ? num(t?.daily_cap_holds) : 0;
      const pastDue = num(t?.queued_past_due) - capped;
      if (capped) working.push(`${capped} held by the daily limit until the next send window. Another send was recorded for the same recipient and channel on the scheduled day.`);
      if (pastDue)
        issues.push(
          config === "shadow"
            ? `${pastDue} row(s) came due and are held in shadow (queued past send time).`
            : `${pastDue} queued row(s) past their send time${c.window_open === false ? " (send window is closed right now)" : ""}.`,
        );
      if (t?.overdue_24h) issues.push(`${t.overdue_24h} row(s) overdue by more than 24 hours.`);
      if (breakdown.problems.total)
        issues.push(
          `Real problems (12 wk): ${breakdown.problems.total}${breakdown.problems.reasons.length ? ` (${breakdown.problems.reasons.map((r) => `${r.reason} ${r.n}`).join(", ")})` : ""}.`,
        );
      if (!t?.sent_all_time && (breakdown.problems.total > 0 || pastDue > 0))
        issues.push("Has never delivered a message.");
      if (e?.enrolled_12w) working.push(`${e.enrolled_12w} enrolled in 12 weeks, ${e.active} active now.`);
      if (breakdown.normalExits.total)
        working.push(
          `Normal exits (12 wk): ${breakdown.normalExits.total}, the engine ending rows on purpose${breakdown.normalExits.reasons.length ? ` (${breakdown.normalExits.reasons.slice(0, 4).map((r) => `${r.reason} ${r.n}`).join(", ")})` : ""}.`,
        );
      if (breakdown.stepOff.total) working.push(`Skipped, step off (12 wk): ${breakdown.stepOff.total}. A setting, not a failure.`);
      if (t?.excluded_rows) working.push(`${t.excluded_rows} row(s) on engine-excluded jobs left out of all counts.`);

      const next = seqNext.filter((r) => r.key === c.key).sort((a, b) => a.d.localeCompare(b.d))[0];
      const deferredRows = seqDeferred.filter((r) => r.key === c.key);
      const c11: C11Info = {
        deferred: num(t?.deferred),
        deferredForBridge: deferredRows.filter((r) => bridgeReasons.includes(r.reason)).reduce((a, r) => a + num(r.n), 0),
        held12w: totals.hold,
        heldUpcoming,
        channelStops: seqStops
          .filter((r) => r.key === c.key)
          .map((r) => ({ channel: r.channel, active: num(r.active), total: num(r.total) })),
        bridgeApplies: bridgeOn,
      };
      push(
        {
          id: `seq:${c.key}`,
          name: c.name,
          group: SEQ_GROUP[c.key] ?? (c.key.startsWith("cold_rehash") ? "Cold leads" : "Other seq campaigns"),
          source: `Seq engine (seq_campaigns.${c.key})${c.owner_bot ? ` · owner ${c.owner_bot}` : ""}`,
          manual: false,
          lastRealSendAt: iso(t?.last_sent),
          sendsVisible: true,
          notSentLabel: "real problems",
          weekly,
          issues,
          working,
          sentAllTime: num(t?.sent_all_time),
          duePast: pastDue,
          upcoming: num(t?.upcoming),
          sentToday: num(t?.sent_today),
          sent7d: num(t?.sent_7d),
          dueNow: num(t?.due_now),
          overdue24h: num(t?.overdue_24h),
          nextAt: iso(t?.next_at),
          nextDay: next?.d ?? null,
          nextDayCount: next ? num(next.n) : null,
          engine: {
            enabled: c.enabled,
            sendLive: c.send_live,
            liveGuard: c.live_guard,
            guardLabel: describeLiveGuard(c.key, c.live_guard),
            effective,
            offReason: c.off_reason,
            stepsEnabled: c.steps_enabled,
            stepsTotal: c.steps_total,
            windowOpenNow: c.window_open,
          },
          breakdown,
          c11,
        },
        {
          config,
          // Only mac-mini:seq-send-worker drives seq campaigns.
          heartbeat: config === "off" ? null : seqHb,
          realRecent: num(t?.real_recent),
          failedRecent: num(t?.failed_recent),
          queuedPastDue: pastDue,
        },
      );
    }

    // ---------- JobNimbus automation Day 0 claim email ----------
    {
      const jnDay0Weekly = dayZero.filter(r => r.wk !== null);
      const weekly = fillWeeks(weekKeys, jnDay0Weekly);
      const tests = jnDay0Weekly.reduce((a, r) => a + num(r.tests), 0);
      const t = dayZero.find(r => r.wk === null);
      const issues: string[] = ["Only the Day 0 email exists; no automated follow-up touches after it."];
      const thisWeek = weekly[weekly.length - 1]?.real ?? 0;
      if (thisWeek === 0) issues.push("Nothing sent yet this week.");
      push(
        {
          id: "jn:day0_claim_email",
          name: "Claim # Needed Day 0 email",
          group: "Insurance follow-up",
          source: "JobNimbus automation (activities, read-only)",
          manual: false,
          lastRealSendAt: iso(t?.last_sent),
          sendsVisible: true,
          notSentLabel: "not tracked",
          weekly,
          issues,
          working: tests ? [`${tests} internal test send(s) excluded from counts.`] : [],
        },
        { config: "inferred", realRecent: num(t?.real_recent), failedRecent: 0 },
      );
      campaigns[campaigns.length - 1].sentToday = num(t?.sent_today);
      campaigns[campaigns.length - 1].sent7d = num(t?.sent_7d);
    }

    // ---------- Main-line manual texts ----------
    {
      const weeklyRows = mainTexts.filter((r) => r.wk);
      const last = mainTexts.find((r) => !r.wk);
      const recentCut = Date.now() - LIVE_WINDOW_DAYS * 86_400_000;
      const lastWeeks = (field: "estimate_checkins" | "claim_texts") =>
        weeklyRows
          .filter((r) => Date.parse(`${r.wk}T12:00:00Z`) + 7 * 86_400_000 >= recentCut)
          .reduce((a, r) => a + num(r[field]), 0);
      const mk = (field: "estimate_checkins" | "claim_texts") =>
        fillWeeks(
          weekKeys,
          weeklyRows.map((r) => ({ wk: r.wk as string, real: num(r[field]), not_sent: 0 })),
        );
      push(
        {
          id: "main:estimate_checkins",
          name: "Estimate check-in texts from Main (manual)",
          group: "Estimate Sent",
          source: "sms_messages, Maverick Main line, phrase match (lower bound)",
          manual: true,
          lastRealSendAt: iso(last?.last_estimate),
          sendsVisible: true,
          notSentLabel: "n/a",
          weekly: mk("estimate_checkins"),
          issues: ["Manual staff texts, not an automated campaign. Phrase match undercounts."],
          working: [],
        },
        { config: "inferred", realRecent: lastWeeks("estimate_checkins"), failedRecent: 0 },
      );
      push(
        {
          id: "main:claim_texts",
          name: "Claim-number texts from Main (manual)",
          group: "Insurance follow-up",
          source: "sms_messages, Maverick Main line, phrase match (lower bound)",
          manual: true,
          lastRealSendAt: iso(last?.last_claim),
          sendsVisible: true,
          notSentLabel: "n/a",
          weekly: mk("claim_texts"),
          issues: ["Manual texts, not an automated campaign. Phrase match is approximate."],
          working: [],
        },
        { config: "inferred", realRecent: lastWeeks("claim_texts"), failedRecent: 0 },
      );
    }

    // ---------- Review system (rv_*) ----------
    {
      const t = rvTotals[0];
      // rv_shadow_log rows are dry-run decisions, not failures: keep them out of the problem bars and counts.
      const shadowDecisions12w = rvWeekly.reduce((a, r) => a + num(r.not_sent), 0);
      const weekly = fillWeeks(weekKeys, rvWeekly.map((r) => ({ ...r, not_sent: 0 })));
      const issues: string[] = [];
      const working: string[] = [];
      if (t?.send_enabled === false)
        issues.push(
          `rv_settings.send_enabled = false${t.send_enabled_updated ? ` since ${new Date(t.send_enabled_updated).toLocaleDateString("en-US", { timeZone: TZ, month: "numeric", day: "numeric" })}` : ""}.`,
        );
      if (!t?.last_sent) issues.push("Has never delivered a review request.");
      const templatesApproved = num(t?.templates_approved);
      const templatesTotal = num(t?.templates_total);
      if (templatesTotal > 0 && templatesApproved < templatesTotal) {
        issues.push(
          `${templatesApproved} of ${templatesTotal} active templates approved (rv_templates).`,
        );
      }
      if (t?.latest_run_error) issues.push(`Latest rv_runs error: ${t.latest_run_error}`);
      if (rvWorker && !rvWorker.stale) {
        working.push("Evaluates candidates every few minutes.");
        if (t?.latest_run_mode) working.push(`Latest run mode: ${t.latest_run_mode}.`);
      }
      if (num(t?.active_members) > 0) {
        working.push(
          `${num(t?.active_members)} active/pending member(s) in the review queue (${num(t?.upcoming)} upcoming asks).`,
        );
      }
      push(
        {
          id: "rv:review_system",
          name: "Google Reviews request",
          group: "Reviews",
          source: "rv_settings / rv_sends / rv_members_v / rv_shadow_log + review-system heartbeat",
          manual: false,
          lastRealSendAt: iso(t?.last_sent),
          sendsVisible: true,
          notSentLabel: "shadow decisions",
          shadowDecisions12w,
          weekly,
          issues,
          working,
          duePast: num(t?.due_past),
          upcoming: num(t?.upcoming),
          sentToday: num(t?.sent_today),
          sent7d: num(t?.sent_7d),
          dueNow: num(t?.due_now),
          overdue24h: num(t?.overdue_24h),
          nextAt: iso(t?.next_at),
          nextDay: t?.next_day ?? null,
          nextDayCount: t?.next_day_count == null ? null : num(t.next_day_count),
        },
        {
          config: t?.send_enabled ? "on" : "shadow",
          heartbeat: rvHb,
          realRecent: num(t?.real_recent),
          failedRecent: 0,
          queuedPastDue: num(t?.due_past),
        },
      );
    }
    {
      const rows = legacyReview.filter((r) => r.wk);
      const last = legacyReview[0]?.last_sent ?? null;
      const weekly = fillWeeks(weekKeys, rows);
      const lastIso = iso(last);
      const recent = lastIso && Date.parse(lastIso) >= Date.now() - LIVE_WINDOW_DAYS * 86_400_000 ? 1 : 0;
      push(
        {
          id: "legacy:google_review",
          name: "Google review ask (legacy)",
          group: "Reviews",
          source: "google_review_requests.last_asked_at (latest ask per request only)",
          manual: false,
          lastRealSendAt: lastIso,
          sendsVisible: true,
          notSentLabel: "n/a",
          weekly,
          issues: ["Counts only the latest ask per request, so repeat asks are undercounted."],
          working: [],
        },
        { config: "inferred", realRecent: recent, failedRecent: 0 },
      );
    }

    // ---------- Scheduled outreach (reminders, production texts) ----------
    {
      const w = groupWeeks(schedWeekly);
      for (const t of schedTotals) {
        const issues: string[] = [];
        if (t.stuck_sending) issues.push(`${t.stuck_sending} row(s) stuck in "sending".`);
        if (t.pending_past_due) issues.push(`${t.pending_past_due} pending row(s) more than 1 hour past due.`);
        const reasons = schedIssues.filter((r) => r.key === t.key);
        if (reasons.length) issues.push(`Problems: ${topReasons(reasons, 5)}.`);
        push(
          {
            id: `sched:${t.key}`,
            name: SCHEDULED_GROUPS[t.key] ?? t.key,
            group: "Reminders & production",
            source: "scheduled_outreach",
            manual: false,
            lastRealSendAt: iso(t.last_sent),
            sendsVisible: true,
            notSentLabel: "failed / skipped / expired / dry-run",
            weekly: fillWeeks(weekKeys, w.get(t.key) ?? []),
            issues,
            working: [],
            duePast: t.pending_past_due,
            upcoming: t.upcoming,
            sentToday: num(t.sent_today),
            sent7d: num(t.sent_7d),
            overdue24h: num(t.overdue_24h),
            nextAt: iso(t.next_at),
          },
          { config: "inferred", realRecent: t.real_recent, failedRecent: t.failed_recent },
        );
      }
    }

    // ---------- campaign_outbound_messages (collections, storm, crew/sub emails) ----------
    {
      const w = groupWeeks(outWeekly);
      for (const t of outTotals) {
        const label = OUTBOUND_LABELS[t.key] ?? {
          name: t.key.replace(/[-_]/g, " "),
          group: "Ops messages (crews / subs)",
        };
        const issues: string[] = [];
        if (t.stuck_queued) issues.push(`${t.stuck_queued} row(s) stuck in "queued".`);
        if (t.failed_recent) issues.push(`${t.failed_recent} failed in the last ${LIVE_WINDOW_DAYS} days.`);
        else if (t.failed_total) issues.push(`${t.failed_total} failed all-time.`);
        if (t.bounced_total) issues.push(`${t.bounced_total} bounced all-time.`);
        push(
          {
            id: `out:${t.key}`,
            name: label.name,
            group: label.group,
            source: `campaign_outbound_messages (${t.key})`,
            manual: false,
            lastRealSendAt: iso(t.last_sent),
            sendsVisible: true,
            notSentLabel: "failed / queued",
            weekly: fillWeeks(weekKeys, w.get(t.key) ?? []),
            issues,
            working: [],
            sentToday: num(t.sent_today),
            sent7d: num(t.sent_7d),
          },
          { config: "inferred", realRecent: t.real_recent, failedRecent: t.failed_recent },
        );
      }
    }

    // ---------- Campaigns outside seq_campaigns with no read-only source wired yet ----------
    // Hatch rows ("Hatch campaigns", "Speed to Lead (Hatch)") were removed: Hatch is out (Jack, Dec 8).
    push(
      {
        id: "unwired:insurance_denial",
        name: "Insurance Denial",
        group: "Insurance follow-up",
        source: "not wired",
        manual: false,
        wired: false,
        lastRealSendAt: null,
        sendsVisible: false,
        notSentLabel: "not tracked",
        weekly: fillWeeks(weekKeys, [], { realVisible: false }),
        issues: ["Not wired: not in seq_campaigns and no Supabase table records its sends yet."],
        working: [],
      },
      { config: "not_visible", realRecent: 0, failedRecent: 0 },
    );
    campaigns[campaigns.length - 1].statusReason = "Not wired: no data source for its sends yet.";

    for (const c of campaigns) if (NOT_A_CAMPAIGN.has(c.id)) c.notCampaign = true;
    const summary = campaigns.filter((c) => !c.notCampaign).reduce(
      (acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }),
      {} as Record<CampaignStatus, number>,
    );

    return NextResponse.json(
      {
        available: true,
        generatedAt: now.toISOString(),
        timezone: TZ,
        weeks: weekKeys,
        workers,
        engine,
        summary,
        campaigns,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  } catch (error) {
    console.error("[Campaigns] Unavailable", {
      errorType: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message.slice(0, 200) : undefined,
    });
    return NextResponse.json(
      { available: false, message: "Campaign data could not be loaded. Try refreshing shortly." },
      { status: 503 },
    );
  }
}
