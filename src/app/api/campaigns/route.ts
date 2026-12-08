import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  chicagoWeekKeys,
  deriveCampaignStatus,
  fillWeeks,
  isHeartbeatStale,
  LIVE_WINDOW_DAYS,
  type CampaignStatus,
  type StatusInput,
  type WeekCount,
} from "@/lib/campaigns/status";

export const dynamic = "force-dynamic";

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
// Seq rows on test jobs are excluded everywhere seq counts are shown (there is no test flag).
const SEQ_NOT_TEST = `NOT COALESCE(j.name ~* 'test' OR j.customer ~* 'test' OR j.primary_contact_name ~* 'test', false)`;
const wk = (col: string) => `to_char(date_trunc('week', (${col}) AT TIME ZONE '${TZ}'), 'YYYY-MM-DD')`;

type WeekRow = { key: string; wk: string; real: number | null; not_sent: number | null; step_off?: number | null };

export interface CampaignRow {
  id: string;
  name: string;
  group: string;
  source: string;
  manual: boolean;
  status: CampaignStatus;
  statusReason: string;
  lastRealSendAt: string | null;
  sendsVisible: boolean;
  real12w: number | null;
  notSent12w: number;
  stepOff12w: number;
  /** All-time real sends (seq rows only; null where not tracked). */
  sentAllTime: number | null;
  /** Rows due but not sent: queued past send time (seq) / pending >1h past due (scheduled). */
  duePast: number | null;
  /** Rows queued/pending with a send time in the future. */
  upcoming: number | null;
  notSentLabel: string;
  weekly: WeekCount[];
  issues: string[];
  working: string[];
}

export interface WorkerRow {
  service: string;
  label: string;
  version: string | null;
  mode: string | null;
  lastBeatAt: string | null;
  stale: boolean;
  detail: Record<string, number | null>;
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
  other_scheduled: "Other scheduled outreach",
};

const OUTBOUND_LABELS: Record<string, { name: string; group: string }> = {
  repair_collections: { name: "Repair collections", group: "Collections" },
  "storm-hail-1in": { name: "Storm hail 1-inch email", group: "Storm / marketing" },
};

export async function GET() {
  try {
    const now = new Date();
    const weekKeys = chicagoWeekKeys(now);

    const [
      seqCampaigns,
      seqWeekly,
      seqTotals,
      seqReasons,
      seqEnroll,
      heartbeats,
      jnDay0Weekly,
      jnDay0Totals,
      schedWeekly,
      schedTotals,
      schedIssues,
      outWeekly,
      outTotals,
      rvWeekly,
      rvTotals,
      legacyReview,
      hatch,
      mainTexts,
    ] = await Promise.all([
      query<{
        key: string;
        name: string;
        owner_bot: string | null;
        enabled: boolean;
        send_live: boolean;
        off_reason: string | null;
        steps_total: number;
        steps_enabled: number;
      }>(
        `SELECT c.key, c.name, c.owner_bot, c.enabled,
                COALESCE((c.settings->>'send_live')::boolean, false) AS send_live,
                c.settings->>'off_reason' AS off_reason,
                (SELECT count(*) FROM public.seq_campaign_steps s WHERE s.campaign_key = c.key)::int AS steps_total,
                (SELECT count(*) FROM public.seq_campaign_steps s WHERE s.campaign_key = c.key AND s.step_enabled)::int AS steps_enabled
           FROM public.seq_campaigns c
          ORDER BY c.key`,
      ),
      // Real = has sent_at (or status 'sent'). Not sent = due and skipped/cancelled,
      // or still queued past its send time (that is how shadow mode leaves a row).
      // Real = sent_at set OR status 'sent' (provider_message_id is never populated).
      // Step off = skipped because the step is switched off: a config choice, shown separately, never "broken".
      // Not sent = other skips/cancels, or still queued past its send time (how shadow mode leaves a row).
      query<WeekRow>(
        `SELECT o.campaign_key AS key, ${wk("COALESCE(o.sent_at, o.send_at)")} AS wk,
                count(*) FILTER (WHERE o.sent_at IS NOT NULL OR o.status = 'sent')::int AS real,
                count(*) FILTER (WHERE o.sent_at IS NULL AND o.status <> 'sent'
                                   AND COALESCE(o.skip_reason, '') <> 'step_disabled'
                                   AND (o.status IN ('skipped','cancelled','failed') OR (o.status = 'queued' AND o.send_at < now())))::int AS not_sent,
                count(*) FILTER (WHERE o.sent_at IS NULL AND o.status = 'skipped' AND o.skip_reason = 'step_disabled')::int AS step_off
           FROM public.seq_outreach o
           LEFT JOIN public.jobs j ON j.jnid = o.job_jnid
          WHERE ${SEQ_NOT_TEST}
            AND COALESCE(o.sent_at, o.send_at) >= ${WINDOW_START} AND COALESCE(o.sent_at, o.send_at) <= now()
          GROUP BY 1, 2`,
      ),
      query<{
        key: string;
        last_sent: Date | null;
        sent_all_time: number;
        real_recent: number;
        failed_recent: number;
        queued_past_due: number;
        upcoming: number;
        test_rows: number;
      }>(
        `SELECT o.campaign_key AS key,
                max(o.sent_at) FILTER (WHERE ${SEQ_NOT_TEST}) AS last_sent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND (o.sent_at IS NOT NULL OR o.status = 'sent'))::int AS sent_all_time,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.sent_at >= ${RECENT})::int AS real_recent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'failed' AND o.send_at >= ${RECENT})::int AS failed_recent,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at < now())::int AS queued_past_due,
                count(*) FILTER (WHERE ${SEQ_NOT_TEST} AND o.status = 'queued' AND o.sent_at IS NULL AND o.send_at >= now())::int AS upcoming,
                count(*) FILTER (WHERE NOT (${SEQ_NOT_TEST}))::int AS test_rows
           FROM public.seq_outreach o
           LEFT JOIN public.jobs j ON j.jnid = o.job_jnid
          GROUP BY 1`,
      ),
      query<{ key: string; reason: string; n: number }>(
        `SELECT o.campaign_key AS key, COALESCE(o.skip_reason, o.status) AS reason, count(*)::int AS n
           FROM public.seq_outreach o
           LEFT JOIN public.jobs j ON j.jnid = o.job_jnid
          WHERE ${SEQ_NOT_TEST}
            AND o.status IN ('skipped','cancelled') AND COALESCE(o.skip_reason, '') <> 'step_disabled'
            AND o.send_at >= ${WINDOW_START} AND o.send_at <= now()
          GROUP BY 1, 2`,
      ),
      query<{ key: string; active: number; enrolled_12w: number }>(
        `SELECT e.campaign_key AS key,
                count(*) FILTER (WHERE e.state = 'active')::int AS active,
                count(*) FILTER (WHERE e.entered_at >= ${WINDOW_START})::int AS enrolled_12w
           FROM public.seq_enrollments e
           LEFT JOIN public.jobs j ON j.jnid = e.job_jnid
          WHERE ${SEQ_NOT_TEST}
          GROUP BY 1`,
      ),
      query<{
        service: string;
        version: string | null;
        last_beat_at: Date | null;
        expected_interval_s: number | null;
        mode: string | null;
        due: number | null;
        sent: number | null;
        shadow: number | null;
        errors: number | null;
        held: number | null;
        delivered: number | null;
      }>(
        `SELECT service, version, last_beat_at, expected_interval_s,
                detail->>'mode' AS mode,
                (detail->>'due')::int AS due, (detail->>'sent')::int AS sent,
                (detail->>'shadow')::int AS shadow, (detail->>'errors')::int AS errors,
                (detail->>'held')::int AS held, (detail->>'delivered')::int AS delivered
           FROM public.service_heartbeats
          WHERE service IN ('mac-mini:seq-send-worker', 'mac-mini:review-system')`,
      ),
      // JobNimbus automation Day 0 claim email. activity_date stores CT wall-clock time
      // tagged +00, so re-read it as CT. Sends to an internal maverickexteriors address are tests.
      query<WeekRow & { tests: number }>(
        `WITH a AS (
           SELECT ((activity_date AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}') AS sent_at,
                  content ~* 'to:[^\\n]{0,80}@maverickexteriors' AS internal
             FROM public.activities
            WHERE performed_by_name = 'Automation (Job)' AND deleted_at IS NULL
              AND (subject ILIKE '%claim number matters%' OR content ILIKE '%why the claim number matters%'))
         SELECT 'jn_day0_claim_email' AS key, ${wk("sent_at")} AS wk,
                count(*) FILTER (WHERE NOT internal)::int AS real, 0 AS not_sent,
                count(*) FILTER (WHERE internal)::int AS tests
           FROM a WHERE sent_at >= ${WINDOW_START} GROUP BY 2`,
      ),
      query<{ last_sent: Date | null; real_recent: number }>(
        `WITH a AS (
           SELECT ((activity_date AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}') AS sent_at,
                  content ~* 'to:[^\\n]{0,80}@maverickexteriors' AS internal
             FROM public.activities
            WHERE performed_by_name = 'Automation (Job)' AND deleted_at IS NULL
              AND (subject ILIKE '%claim number matters%' OR content ILIKE '%why the claim number matters%'))
         SELECT max(sent_at) FILTER (WHERE NOT internal) AS last_sent,
                count(*) FILTER (WHERE NOT internal AND sent_at >= ${RECENT})::int AS real_recent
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
        upcoming: number;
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
                count(*) FILTER (WHERE status = 'pending' AND scheduled_for >= now())::int AS upcoming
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
      }>(
        `SELECT campaign_slug AS key,
                max(sent_at) FILTER (WHERE status NOT IN ('failed','queued')) AS last_sent,
                count(*) FILTER (WHERE sent_at >= ${RECENT} AND status NOT IN ('failed','queued'))::int AS real_recent,
                count(*) FILTER (WHERE status = 'failed' AND created_at >= ${RECENT})::int AS failed_recent,
                count(*) FILTER (WHERE status = 'queued' AND created_at < now() - interval '1 hour')::int AS stuck_queued,
                count(*) FILTER (WHERE status = 'failed')::int AS failed_total,
                count(*) FILTER (WHERE status = 'bounced')::int AS bounced_total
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
         sh AS (SELECT ${wk("at")} AS wk, count(DISTINCT contact_jnid || '|' || step)::int AS n
                  FROM public.rv_shadow_log
                 WHERE at >= ${WINDOW_START} AND decision IN ('would_send','hold','skip')
                 GROUP BY 1)
         SELECT 'rv_review_system' AS key, COALESCE(r.wk, sh.wk) AS wk,
                COALESCE(r.n, 0) AS real, COALESCE(sh.n, 0) AS not_sent
           FROM r FULL OUTER JOIN sh ON r.wk = sh.wk`,
      ),
      query<{
        send_enabled: boolean | null;
        send_enabled_updated: Date | null;
        last_sent: Date | null;
        real_recent: number;
        shadow_rows_12w: number;
      }>(
        `WITH real AS (
           SELECT sent_at FROM public.rv_sends WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_member_steps WHERE sent_at IS NOT NULL
           UNION ALL SELECT sent_at FROM public.rv_reply_sends WHERE sent_at IS NOT NULL)
         SELECT (SELECT (value)::text::boolean FROM public.rv_settings WHERE key = 'send_enabled') AS send_enabled,
                (SELECT updated_at FROM public.rv_settings WHERE key = 'send_enabled') AS send_enabled_updated,
                (SELECT max(sent_at) FROM real) AS last_sent,
                (SELECT count(*) FROM real WHERE sent_at >= ${RECENT})::int AS real_recent,
                (SELECT count(*) FROM public.rv_shadow_log WHERE at >= ${WINDOW_START})::int AS shadow_rows_12w`,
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
      // Hatch: only enrollment webhooks reach us; outbound messages are not visible.
      query<WeekRow & { last_event: Date | null; total: number }>(
        `SELECT 'hatch' AS key, ${wk("COALESCE(occurred_at, received_at)")} AS wk, NULL::int AS real,
                count(*)::int AS not_sent,
                (SELECT max(COALESCE(occurred_at, received_at)) FROM public.hatch_webhook_events WHERE event_type = 'contact.in_campaign') AS last_event,
                (SELECT count(*) FROM public.hatch_webhook_events WHERE event_type = 'contact.in_campaign')::int AS total
           FROM public.hatch_webhook_events
          WHERE event_type = 'contact.in_campaign' AND COALESCE(occurred_at, received_at) >= ${WINDOW_START}
          GROUP BY 2
         UNION ALL
         SELECT 'hatch', NULL, NULL, 0,
                (SELECT max(COALESCE(occurred_at, received_at)) FROM public.hatch_webhook_events WHERE event_type = 'contact.in_campaign'),
                (SELECT count(*) FROM public.hatch_webhook_events WHERE event_type = 'contact.in_campaign')::int`,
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
    const workers: WorkerRow[] = heartbeats.map((h) => ({
      service: h.service,
      label:
        h.service === "mac-mini:seq-send-worker"
          ? "Seq send worker (Mac mini) · drives the seq campaigns"
          : "Review system (Mac mini) · drives the Review-request row only",
      version: h.version,
      mode: h.mode,
      lastBeatAt: iso(h.last_beat_at),
      stale: isHeartbeatStale(iso(h.last_beat_at), h.expected_interval_s, now),
      detail: {
        due: h.due,
        sent: h.sent,
        shadow: h.shadow,
        errors: h.errors,
        held: h.held,
        delivered: h.delivered,
      },
    }));
    const seqWorker = workers.find((w) => w.service === "mac-mini:seq-send-worker");
    const rvWorker = workers.find((w) => w.service === "mac-mini:review-system");
    const seqHb = seqWorker ? { stale: seqWorker.stale, mode: seqWorker.mode } : { stale: true, mode: null };
    const rvHb = rvWorker ? { stale: rvWorker.stale, mode: rvWorker.mode } : { stale: true, mode: null };

    const campaigns: CampaignRow[] = [];
    const push = (
      base: Omit<
        CampaignRow,
        "status" | "statusReason" | "real12w" | "notSent12w" | "stepOff12w" | "sentAllTime" | "duePast" | "upcoming"
      > &
        Partial<Pick<CampaignRow, "sentAllTime" | "duePast" | "upcoming">>,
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
        sentAllTime: null,
        duePast: null,
        upcoming: null,
        ...base,
        status: s.status,
        statusReason: s.reason,
        real12w,
        notSent12w,
        stepOff12w,
      });
    };

    // ---------- Seq engine campaigns ----------
    const seqW = groupWeeks(seqWeekly);
    const seqT = new Map(seqTotals.map((r) => [r.key, r]));
    const seqE = new Map(seqEnroll.map((r) => [r.key, r]));
    for (const c of seqCampaigns) {
      const weekly = fillWeeks(weekKeys, seqW.get(c.key) ?? []);
      const t = seqT.get(c.key);
      const e = seqE.get(c.key);
      const reasons = seqReasons.filter((r) => r.key === c.key);
      const issues: string[] = [];
      const working: string[] = [];
      const config: StatusInput["config"] =
        !c.enabled || c.steps_enabled === 0 ? "off" : c.send_live ? "on" : "shadow";
      if (c.off_reason && config === "off") issues.push(`Off: ${c.off_reason}`);
      if (config === "off" && c.enabled && c.steps_enabled === 0) issues.push("All steps are disabled.");
      if (config !== "off" && c.steps_enabled < c.steps_total)
        issues.push(`${c.steps_total - c.steps_enabled} of ${c.steps_total} steps disabled.`);
      const stepOff = sum(weekly, "stepOff");
      if (t?.queued_past_due)
        issues.push(
          config === "shadow"
            ? `${t.queued_past_due} row(s) came due and are held in shadow (queued past send time).`
            : `${t.queued_past_due} queued row(s) past their send time.`,
        );
      if (stepOff) issues.push(`Skipped: step off ${stepOff} (12 wk). Config choice, not a send failure.`);
      if (reasons.length) issues.push(`Top skip/cancel reasons (12 wk): ${topReasons(reasons)}.`);
      if (!t?.sent_all_time && (sum(weekly, "notSent") > 0 || num(t?.queued_past_due) > 0))
        issues.push("Has never delivered a message.");
      if (e?.enrolled_12w) working.push(`${e.enrolled_12w} enrolled in 12 weeks, ${e.active} active now.`);
      if (t?.upcoming) working.push(`${t.upcoming} queued row(s) coming due.`);
      if (t?.test_rows) working.push(`${t.test_rows} test-job row(s) excluded from all counts.`);
      push(
        {
          id: `seq:${c.key}`,
          name: c.name,
          group: SEQ_GROUP[c.key] ?? (c.key.startsWith("cold_rehash") ? "Cold leads" : "Other seq campaigns"),
          source: `Seq engine (seq_campaigns.${c.key})${c.owner_bot ? ` · owner ${c.owner_bot}` : ""}`,
          manual: false,
          lastRealSendAt: iso(t?.last_sent),
          sendsVisible: true,
          notSentLabel: "shadow / skipped / cancelled",
          weekly,
          issues,
          working,
          sentAllTime: num(t?.sent_all_time),
          duePast: num(t?.queued_past_due),
          upcoming: num(t?.upcoming),
        },
        {
          config,
          // Only mac-mini:seq-send-worker drives seq campaigns.
          heartbeat: config === "off" ? null : seqHb,
          realRecent: num(t?.real_recent),
          failedRecent: num(t?.failed_recent),
          queuedPastDue: num(t?.queued_past_due),
        },
      );
    }

    // ---------- JobNimbus automation Day 0 claim email ----------
    {
      const weekly = fillWeeks(weekKeys, jnDay0Weekly);
      const tests = jnDay0Weekly.reduce((a, r) => a + num(r.tests), 0);
      const t = jnDay0Totals[0];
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
      const weekly = fillWeeks(weekKeys, rvWeekly);
      const issues: string[] = [];
      if (t?.send_enabled === false)
        issues.push(
          `rv_settings.send_enabled = false${t.send_enabled_updated ? ` since ${new Date(t.send_enabled_updated).toLocaleDateString("en-US", { timeZone: TZ, month: "numeric", day: "numeric" })}` : ""}.`,
        );
      if (!t?.last_sent) issues.push("Has never delivered a review request.");
      push(
        {
          id: "rv:review_system",
          name: "Review-request system",
          group: "Reviews",
          source: "rv_settings / rv_sends / rv_member_steps / rv_shadow_log + review-system heartbeat",
          manual: false,
          lastRealSendAt: iso(t?.last_sent),
          sendsVisible: true,
          notSentLabel: "shadow decisions (homeowner+step / wk)",
          weekly,
          issues,
          working: rvWorker && !rvWorker.stale ? ["Evaluates candidates every few minutes."] : [],
        },
        {
          config: t?.send_enabled ? "on" : "shadow",
          heartbeat: rvHb,
          realRecent: num(t?.real_recent),
          failedRecent: 0,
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
          },
          { config: "inferred", realRecent: t.real_recent, failedRecent: t.failed_recent },
        );
      }
    }

    // ---------- Hatch ----------
    {
      const rows = hatch.filter((r) => r.wk);
      const meta = hatch.find((r) => !r.wk);
      const issues = ["Hatch sends are not visible: Hatch posts no outbound-message webhooks."];
      const lastEvent = iso(meta?.last_event);
      if (lastEvent) {
        const days = Math.floor((Date.now() - Date.parse(lastEvent)) / 86_400_000);
        if (days > 7) issues.push(`No enrollment events in ${days} days.`);
      }
      push(
        {
          id: "hatch:campaigns",
          name: "Hatch campaigns (Speed To Lead etc.)",
          group: "Lead follow-up (Hatch)",
          source: "hatch_webhook_events (contact.in_campaign enrollments only)",
          manual: false,
          lastRealSendAt: null,
          sendsVisible: false,
          notSentLabel: "enrollments",
          weekly: fillWeeks(weekKeys, rows, { realVisible: false }),
          issues,
          working: meta?.total ? [`${meta.total} enrollment event(s) all-time.`] : [],
        },
        { config: "not_visible", realRecent: 0, failedRecent: 0 },
      );
    }

    // ---------- Campaigns outside seq_campaigns with no read-only source wired yet ----------
    for (const u of [
      {
        id: "unwired:speed_to_lead",
        name: "Speed to Lead",
        group: "Lead follow-up (Hatch)",
        note: "Runs in Hatch; only its enrollment webhooks reach Supabase (see the Hatch row). No send source wired yet.",
      },
      {
        id: "unwired:insurance_denial",
        name: "Insurance Denial",
        group: "Insurance follow-up",
        note: "Not in seq_campaigns and no Supabase table found for it. Source not wired yet.",
      },
    ]) {
      push(
        {
          id: u.id,
          name: u.name,
          group: u.group,
          source: "source not wired yet",
          manual: false,
          lastRealSendAt: null,
          sendsVisible: false,
          notSentLabel: "not tracked",
          weekly: fillWeeks(weekKeys, [], { realVisible: false }),
          issues: [u.note],
          working: [],
        },
        { config: "not_visible", realRecent: 0, failedRecent: 0 },
      );
      campaigns[campaigns.length - 1].statusReason = "Unknown: source not wired yet.";
    }

    const summary = campaigns.reduce(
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
