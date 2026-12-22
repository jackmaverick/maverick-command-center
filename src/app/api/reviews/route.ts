import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  chicagoWeekKeys,
  fillWeeks,
  type WeekCount,
} from "@/lib/campaigns/status";
import {
  ENGINE_SERVICES,
  expectedIntervalS,
  isServiceStale,
  serviceStaleAfterS,
} from "@/lib/campaigns/classify";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

/*
 * Google Reviews operational dashboard. READ-ONLY: every statement is SELECT.
 * JobNimbus-synced tables are only ever read. Queue rows intentionally include
 * homeowner / street / job number for ops; phone, email, and message bodies
 * never leave the server.
 */

const TZ = "America/Chicago";
const WINDOW_START = `((date_trunc('week', now() AT TIME ZONE '${TZ}') - interval '11 weeks') AT TIME ZONE '${TZ}')`;
const DAYS_14 = `(now() - interval '14 days')`;
const wk = (col: string) => `to_char(date_trunc('week', (${col}) AT TIME ZONE '${TZ}'), 'YYYY-MM-DD')`;

const QUEUE_FILTER = `status IN ('active', 'pending', 'held')
  AND COALESCE(status_reason, '') <> 'proof_test_row'
  AND (job_number IS NOT NULL OR COALESCE(homeowner, '') NOT ILIKE 'TEST%')`;

export interface ReviewsSettings {
  sendEnabled: boolean | null;
  sendEnabledUpdatedAt: string | null;
  emailEnabled: boolean | null;
  replyLinkEnabled: boolean | null;
  referralEnabled: boolean | null;
  dailyCap: number | null;
  window: {
    tz: string | null;
    days: number[] | null;
    start: string | null;
    end: string | null;
  } | null;
  maxPaidAgeDays: number | null;
  expiryDays: number | null;
}

export interface ReviewsTemplate {
  id: string;
  step: string;
  channel: string;
  active: boolean;
  approved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface ReviewsRun {
  startedAt: string | null;
  finishedAt: string | null;
  mode: string | null;
  error: string | null;
  stats: Record<string, unknown> | null;
}

export interface ReviewsWorker {
  service: string;
  label: string;
  version: string | null;
  status: string | null;
  mode: string | null;
  lastBeatAt: string | null;
  beatEveryS: number;
  staleAfterS: number;
  stale: boolean;
  detail: Record<string, number | null>;
}

export interface ReviewsActivityDay {
  day: string;
  realSends: number;
  shadowEnrollments: number;
  googleReviews: number;
}

export interface ReviewsActivityWeek {
  week: string;
  realSends: number;
  shadowEnrollments: number;
  googleReviews: number;
}

export interface ReviewsQueueRow {
  id: string;
  homeowner: string | null;
  street: string | null;
  jobNumber: string | null;
  profileName: string | null;
  status: string;
  statusReason: string | null;
  nextChannel: string | null;
  currentStep: number | null;
  nextStepAt: string | null;
  joinedAt: string | null;
  joinedInShadow: boolean;
  lastTouchAt: string | null;
  touchesSent: number;
  touchesMax: number | null;
}

export interface ReviewsSummary {
  mode: "live" | "shadow" | "off";
  modeReason: string;
  templatesApproved: number;
  templatesTotal: number;
  templatesReady: boolean;
  activeMembers: number;
  upcomingAsks: number;
  dueNow: number;
  overdue24h: number;
  realSends14d: number;
  shadowEnrollments14d: number;
  googleReviews14d: number;
  googleReviewsTotal: number;
  avgStars: number | null;
  latestReviewAt: string | null;
  latestRunAt: string | null;
  latestRunMode: string | null;
  workerHealthy: boolean;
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

function asBool(v: unknown): boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (s === "true" || s === "1") return true;
  if (s === "false" || s === "0") return false;
  return null;
}

function asNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseWindow(value: unknown): ReviewsSettings["window"] {
  if (!value || typeof value !== "object") return null;
  const w = value as Record<string, unknown>;
  return {
    tz: typeof w.tz === "string" ? w.tz : null,
    days: Array.isArray(w.days) ? w.days.map((d) => Number(d)).filter((d) => Number.isFinite(d)) : null,
    start: typeof w.start === "string" ? w.start : null,
    end: typeof w.end === "string" ? w.end : null,
  };
}

export async function GET() {
  try {
    const now = new Date();
    const weekKeys = chicagoWeekKeys(now);
    const reviewWorkerMeta = ENGINE_SERVICES.find((s) => s.service === "mac-mini:review-system");

    const [
      settingsRows,
      templates,
      runs,
      heartbeats,
      queueTotals,
      activityDaily,
      activityWeekly,
      queueRows,
      commandCenter,
      googleTotals,
    ] = await Promise.all([
      query<{ key: string; value: unknown; updated_at: Date | null }>(
        `SELECT key, value, updated_at FROM public.rv_settings
          WHERE key IN (
            'send_enabled', 'email_enabled', 'reply_link_enabled', 'referral_enabled',
            'daily_cap', 'window', 'max_paid_age_days', 'expiry_days'
          )`,
      ),
      query<{
        id: string;
        step: string;
        channel: string;
        active: boolean;
        approved_by: string | null;
        approved_at: Date | null;
      }>(
        `SELECT id, step, channel, active, approved_by, approved_at
           FROM public.rv_templates
          ORDER BY step, channel, id`,
      ),
      query<{
        started_at: Date | null;
        finished_at: Date | null;
        mode: string | null;
        error: string | null;
        stats: Record<string, unknown> | null;
      }>(
        `SELECT started_at, finished_at, mode, error, stats
           FROM public.rv_runs
          ORDER BY started_at DESC
          LIMIT 8`,
      ),
      query<{
        service: string;
        version: string | null;
        status: string | null;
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
        `SELECT service, version, status, last_beat_at, expected_interval_s,
                detail->>'mode' AS mode,
                (detail->>'due')::int AS due, (detail->>'sent')::int AS sent,
                (detail->>'shadow')::int AS shadow, (detail->>'errors')::int AS errors,
                (detail->>'held')::int AS held, (detail->>'delivered')::int AS delivered
           FROM public.service_heartbeats
          WHERE service = 'mac-mini:review-system'`,
      ),
      query<{
        active_members: number;
        upcoming: number;
        due_now: number;
        overdue_24h: number;
        next_at: Date | null;
      }>(
        `SELECT count(*)::int AS active_members,
                count(*) FILTER (WHERE next_step_at IS NOT NULL AND next_step_at >= now())::int AS upcoming,
                count(*) FILTER (WHERE next_step_at IS NOT NULL AND next_step_at < now()
                  AND next_step_at >= now() - interval '24 hours')::int AS due_now,
                count(*) FILTER (WHERE next_step_at IS NOT NULL AND next_step_at < now() - interval '24 hours')::int AS overdue_24h,
                min(next_step_at) FILTER (WHERE next_step_at IS NOT NULL AND next_step_at >= now()) AS next_at
           FROM public.rv_members_v
          WHERE ${QUEUE_FILTER}`,
      ),
      query<{ day: string; real_sends: number; shadow_enrollments: number; google_reviews: number }>(
        `WITH days AS (
           SELECT generate_series(
             ((now() AT TIME ZONE '${TZ}')::date - 13),
             (now() AT TIME ZONE '${TZ}')::date,
             interval '1 day'
           )::date AS d
         ),
         real AS (
           SELECT ((sent_at AT TIME ZONE '${TZ}')::date) AS d, count(*)::int AS n
             FROM (
               SELECT sent_at FROM public.rv_sends WHERE sent_at IS NOT NULL AND sent_at >= ${DAYS_14}
               UNION ALL
               SELECT sent_at FROM public.rv_member_steps WHERE sent_at IS NOT NULL AND sent_at >= ${DAYS_14}
               UNION ALL
               SELECT sent_at FROM public.rv_reply_sends WHERE sent_at IS NOT NULL AND sent_at >= ${DAYS_14}
             ) s
            GROUP BY 1
         ),
         shadow AS (
           SELECT ((joined_at AT TIME ZONE '${TZ}')::date) AS d, count(*)::int AS n
             FROM public.rv_campaign_members
            WHERE joined_at >= ${DAYS_14} AND joined_in_shadow
            GROUP BY 1
         ),
         reviews AS (
           SELECT ((COALESCE(review_created_at, review_date, created_at) AT TIME ZONE '${TZ}')::date) AS d,
                  count(*)::int AS n
             FROM public.google_reviews
            WHERE COALESCE(review_created_at, review_date, created_at) >= ${DAYS_14}
            GROUP BY 1
         )
         SELECT to_char(days.d, 'YYYY-MM-DD') AS day,
                COALESCE(real.n, 0)::int AS real_sends,
                COALESCE(shadow.n, 0)::int AS shadow_enrollments,
                COALESCE(reviews.n, 0)::int AS google_reviews
           FROM days
           LEFT JOIN real ON real.d = days.d
           LEFT JOIN shadow ON shadow.d = days.d
           LEFT JOIN reviews ON reviews.d = days.d
          ORDER BY days.d`,
      ),
      query<{ wk: string; real_sends: number; shadow_enrollments: number; google_reviews: number }>(
        `WITH real AS (
           SELECT ${wk("sent_at")} AS wk, count(*)::int AS n
             FROM (
               SELECT sent_at FROM public.rv_sends WHERE sent_at IS NOT NULL AND sent_at >= ${WINDOW_START}
               UNION ALL
               SELECT sent_at FROM public.rv_member_steps WHERE sent_at IS NOT NULL AND sent_at >= ${WINDOW_START}
               UNION ALL
               SELECT sent_at FROM public.rv_reply_sends WHERE sent_at IS NOT NULL AND sent_at >= ${WINDOW_START}
             ) s
            GROUP BY 1
         ),
         shadow AS (
           SELECT ${wk("joined_at")} AS wk, count(*)::int AS n
             FROM public.rv_campaign_members
            WHERE joined_at >= ${WINDOW_START} AND joined_in_shadow
            GROUP BY 1
         ),
         reviews AS (
           SELECT ${wk("COALESCE(review_created_at, review_date, created_at)")} AS wk, count(*)::int AS n
             FROM public.google_reviews
            WHERE COALESCE(review_created_at, review_date, created_at) >= ${WINDOW_START}
            GROUP BY 1
         )
         SELECT COALESCE(real.wk, shadow.wk, reviews.wk) AS wk,
                COALESCE(real.n, 0)::int AS real_sends,
                COALESCE(shadow.n, 0)::int AS shadow_enrollments,
                COALESCE(reviews.n, 0)::int AS google_reviews
           FROM real
           FULL OUTER JOIN shadow ON real.wk = shadow.wk
           FULL OUTER JOIN reviews ON COALESCE(real.wk, shadow.wk) = reviews.wk`,
      ),
      query<{
        id: string;
        homeowner: string | null;
        street: string | null;
        job_number: string | null;
        profile_name: string | null;
        status: string;
        status_reason: string | null;
        next_channel: string | null;
        current_step: number | null;
        next_step_at: Date | null;
        joined_at: Date | null;
        joined_in_shadow: boolean;
        last_touch_at: Date | null;
        touches_sent: number | null;
        touches_max: number | null;
      }>(
        `SELECT id, homeowner, street, job_number, profile_name, status, status_reason,
                next_channel, current_step, next_step_at, joined_at, joined_in_shadow,
                last_touch_at, touches_sent, touches_max
           FROM public.rv_members_v
          WHERE ${QUEUE_FILTER}
          ORDER BY next_step_at NULLS LAST, joined_at DESC
          LIMIT 100`,
      ),
      query<{
        send_enabled: boolean | null;
        campaign_active: number | null;
        google_reviews_total: number | null;
        google_reviews_30d: number | null;
        avg_stars: number | null;
        latest_review_at: Date | null;
        eligible_not_enrolled: number | null;
        customers_reviewed: number | null;
      }>(
        `SELECT send_enabled, campaign_active, google_reviews_total, google_reviews_30d,
                avg_stars, latest_review_at, eligible_not_enrolled, customers_reviewed
           FROM public.rv_command_center_v
          LIMIT 1`,
      ),
      query<{ total: number; reviews_14d: number; avg_stars: number | null }>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (
                  WHERE COALESCE(review_created_at, review_date, created_at) >= ${DAYS_14}
                )::int AS reviews_14d,
                round(avg(stars)::numeric, 2) AS avg_stars
           FROM public.google_reviews`,
      ),
    ]);

    const settingsMap = new Map(settingsRows.map((r) => [r.key, r]));
    const settings: ReviewsSettings = {
      sendEnabled: asBool(settingsMap.get("send_enabled")?.value),
      sendEnabledUpdatedAt: iso(settingsMap.get("send_enabled")?.updated_at),
      emailEnabled: asBool(settingsMap.get("email_enabled")?.value),
      replyLinkEnabled: asBool(settingsMap.get("reply_link_enabled")?.value),
      referralEnabled: asBool(settingsMap.get("referral_enabled")?.value),
      dailyCap: asNumber(settingsMap.get("daily_cap")?.value),
      window: parseWindow(settingsMap.get("window")?.value),
      maxPaidAgeDays: asNumber(settingsMap.get("max_paid_age_days")?.value),
      expiryDays: asNumber(settingsMap.get("expiry_days")?.value),
    };

    const templateRows: ReviewsTemplate[] = templates.map((t) => ({
      id: t.id,
      step: t.step,
      channel: t.channel,
      active: Boolean(t.active),
      approved: t.approved_at != null,
      approvedBy: t.approved_by,
      approvedAt: iso(t.approved_at),
    }));
    const templatesTotal = templateRows.filter((t) => t.active).length;
    const templatesApproved = templateRows.filter((t) => t.active && t.approved).length;

    const hb = heartbeats[0];
    const storedInterval = hb?.expected_interval_s ?? null;
    const beatEveryS = expectedIntervalS(storedInterval);
    const staleAfterS = serviceStaleAfterS(storedInterval);
    const lastBeatAt = iso(hb?.last_beat_at);
    const worker: ReviewsWorker = {
      service: "mac-mini:review-system",
      label: reviewWorkerMeta?.label ?? "Review system (Mac mini)",
      version: hb?.version ?? null,
      status: hb?.status ?? null,
      mode: hb?.mode ?? null,
      lastBeatAt,
      beatEveryS,
      staleAfterS,
      stale: isServiceStale(storedInterval, lastBeatAt, now),
      detail: {
        due: hb?.due ?? null,
        sent: hb?.sent ?? null,
        shadow: hb?.shadow ?? null,
        errors: hb?.errors ?? null,
        held: hb?.held ?? null,
        delivered: hb?.delivered ?? null,
      },
    };

    const runRows: ReviewsRun[] = runs.map((r) => ({
      startedAt: iso(r.started_at),
      finishedAt: iso(r.finished_at),
      mode: r.mode,
      error: r.error,
      stats: r.stats,
    }));

    const q = queueTotals[0];
    const daily: ReviewsActivityDay[] = activityDaily.map((r) => ({
      day: r.day,
      realSends: num(r.real_sends),
      shadowEnrollments: num(r.shadow_enrollments),
      googleReviews: num(r.google_reviews),
    }));

    const weeklyFilled: WeekCount[] = fillWeeks(
      weekKeys,
      activityWeekly
        .filter((r) => r.wk)
        .map((r) => ({
          wk: r.wk,
          real: num(r.real_sends),
          not_sent: num(r.shadow_enrollments),
          step_off: num(r.google_reviews),
        })),
    );
    const weekly: ReviewsActivityWeek[] = weeklyFilled.map((w) => ({
      week: w.week,
      realSends: w.real ?? 0,
      shadowEnrollments: w.notSent ?? 0,
      googleReviews: w.stepOff ?? 0,
    }));

    const queue: ReviewsQueueRow[] = queueRows.map((r) => ({
      id: r.id,
      homeowner: r.homeowner,
      street: r.street,
      jobNumber: r.job_number,
      profileName: r.profile_name,
      status: r.status,
      statusReason: r.status_reason,
      nextChannel: r.next_channel,
      currentStep: r.current_step,
      nextStepAt: iso(r.next_step_at),
      joinedAt: iso(r.joined_at),
      joinedInShadow: Boolean(r.joined_in_shadow),
      lastTouchAt: iso(r.last_touch_at),
      touchesSent: num(r.touches_sent),
      touchesMax: r.touches_max == null ? null : num(r.touches_max),
    }));

    const cc = commandCenter[0];
    const gt = googleTotals[0];
    const realSends14d = daily.reduce((a, d) => a + d.realSends, 0);
    const shadowEnrollments14d = daily.reduce((a, d) => a + d.shadowEnrollments, 0);
    const googleReviews14d = num(gt?.reviews_14d);

    let mode: ReviewsSummary["mode"] = "shadow";
    let modeReason = "rv_settings.send_enabled = false; worker evaluates but does not deliver.";
    if (settings.sendEnabled === true) {
      mode = "live";
      modeReason = "rv_settings.send_enabled = true.";
      if (templatesApproved < templatesTotal) {
        modeReason += ` Only ${templatesApproved}/${templatesTotal} active templates are approved.`;
      }
    } else if (settings.sendEnabled === null) {
      mode = "off";
      modeReason = "rv_settings.send_enabled is missing.";
    }

    const summary: ReviewsSummary = {
      mode,
      modeReason,
      templatesApproved,
      templatesTotal,
      templatesReady: templatesTotal > 0 && templatesApproved === templatesTotal,
      activeMembers: num(q?.active_members),
      upcomingAsks: num(q?.upcoming),
      dueNow: num(q?.due_now),
      overdue24h: num(q?.overdue_24h),
      realSends14d,
      shadowEnrollments14d,
      googleReviews14d,
      googleReviewsTotal: num(gt?.total ?? cc?.google_reviews_total),
      avgStars: gt?.avg_stars == null ? null : Number(gt.avg_stars),
      latestReviewAt: iso(cc?.latest_review_at),
      latestRunAt: runRows[0]?.startedAt ?? null,
      latestRunMode: runRows[0]?.mode ?? null,
      workerHealthy: !worker.stale && (worker.status === null || worker.status === "ok"),
    };

    return NextResponse.json(
      {
        available: true,
        generatedAt: now.toISOString(),
        timezone: TZ,
        summary,
        settings,
        templates: templateRows,
        runs: runRows,
        worker,
        activity: { daily, weekly },
        queue,
        commandCenter: cc
          ? {
              campaignActive: num(cc.campaign_active),
              eligibleNotEnrolled: num(cc.eligible_not_enrolled),
              customersReviewed: num(cc.customers_reviewed),
              googleReviews30d: num(cc.google_reviews_30d),
              avgStars: cc.avg_stars == null ? null : Number(cc.avg_stars),
              latestReviewAt: iso(cc.latest_review_at),
              sendEnabled: asBool(cc.send_enabled),
            }
          : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[api/reviews]", err);
    return NextResponse.json(
      { available: false, error: "Reviews data unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
