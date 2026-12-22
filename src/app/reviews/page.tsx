"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  HeartPulse,
  Radio,
  RefreshCw,
  Star,
  XCircle,
} from "lucide-react";
import { ApiErrorState } from "@/components/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  ReviewsActivityDay,
  ReviewsActivityWeek,
  ReviewsQueueRow,
  ReviewsRun,
  ReviewsSettings,
  ReviewsSummary,
  ReviewsTemplate,
  ReviewsWorker,
} from "@/app/api/reviews/route";

interface ReviewsResponse {
  available: true;
  generatedAt: string;
  timezone: string;
  summary: ReviewsSummary;
  settings: ReviewsSettings;
  templates: ReviewsTemplate[];
  runs: ReviewsRun[];
  worker: ReviewsWorker;
  activity: { daily: ReviewsActivityDay[]; weekly: ReviewsActivityWeek[] };
  queue: ReviewsQueueRow[];
  commandCenter: {
    campaignActive: number;
    eligibleNotEnrolled: number;
    customersReviewed: number;
    googleReviews30d: number;
    avgStars: number | null;
    latestReviewAt: string | null;
    sendEnabled: boolean | null;
  } | null;
}

const REFRESH_MS = 60_000;
const TZ = "America/Chicago";

function formatCT(value: string | null, withTime = true) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year: new Date(value).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
}

function weekLabel(week: string) {
  const [, m, d] = week.split("-").map(Number);
  return `${m}/${d}`;
}

function Chip({
  children,
  tone = "grey",
}: {
  children: React.ReactNode;
  tone?: "green" | "red" | "amber" | "grey";
}) {
  const t = {
    green: "border-[#238636] bg-[#0f2d1c] text-[#3fb950]",
    red: "border-[#da3633] bg-[#2d1515] text-[#f85149]",
    amber: "border-[#9e6a03] bg-[#2d220f] text-[#d29922]",
    grey: "border-[#30363d] bg-[#21262d] text-[#8b949e]",
  }[tone];
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${t}`}>
      {children}
    </span>
  );
}

function Stat({
  label,
  value,
  tone,
  detail,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <p className="text-xs uppercase tracking-wide text-[#6e7681]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? "text-[#e6edf3]"}`}>{value}</p>
      {detail && <p className="mt-1 text-xs text-[#8b949e]">{detail}</p>}
    </div>
  );
}

function yn(v: boolean | null | undefined) {
  return v === null || v === undefined ? "—" : v ? "yes" : "no";
}

function ModeBanner({ summary }: { summary: ReviewsSummary }) {
  const live = summary.mode === "live";
  const off = summary.mode === "off";
  const Icon = live ? Radio : off ? XCircle : EyeOff;
  const tone = live
    ? "border-[#238636] bg-[#0f2d1c] text-[#3fb950]"
    : off
      ? "border-[#da3633] bg-[#2d1515] text-[#f85149]"
      : "border-[#9e6a03] bg-[#2d220f] text-[#d29922]";
  return (
    <div className={`flex flex-wrap items-start gap-3 rounded-lg border p-4 ${tone}`}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">
          {live ? "Live" : off ? "Off" : "Shadow / test mode"} — Google Reviews request campaign
        </p>
        <p className="mt-1 text-sm opacity-90">{summary.modeReason}</p>
        <p className="mt-1 text-xs opacity-80">
          This page is read-only. Turning on live asks is done in the review-system settings / template
          approvals, not here.
        </p>
      </div>
    </div>
  );
}

function ActivityBars({
  rows,
  labelKey,
}: {
  rows: { key: string; realSends: number; shadowEnrollments: number; googleReviews: number }[];
  labelKey: "day" | "week";
}) {
  const max = Math.max(
    1,
    ...rows.map((r) => r.realSends + r.shadowEnrollments + r.googleReviews),
  );
  return (
    <div>
      <div className="flex h-28 items-end gap-1" role="img" aria-label="Reviews activity">
        {rows.map((r) => {
          const title = `${r.key}: ${r.realSends} real asks, ${r.shadowEnrollments} shadow enrollments, ${r.googleReviews} Google reviews`;
          return (
            <div key={r.key} title={title} className="flex h-full flex-1 flex-col justify-end gap-px">
              {r.googleReviews > 0 && (
                <div
                  className="w-full rounded-t-sm bg-[#58a6ff]/80"
                  style={{ height: `${(r.googleReviews / max) * 100}%` }}
                />
              )}
              {r.shadowEnrollments > 0 && (
                <div
                  className={`w-full bg-[#d29922]/80 ${r.googleReviews > 0 ? "" : "rounded-t-sm"}`}
                  style={{ height: `${(r.shadowEnrollments / max) * 100}%` }}
                />
              )}
              {r.realSends > 0 && (
                <div
                  className={`w-full bg-[#3fb950] ${r.googleReviews + r.shadowEnrollments > 0 ? "" : "rounded-t-sm"}`}
                  style={{ height: `${(r.realSends / max) * 100}%` }}
                />
              )}
              {r.realSends + r.shadowEnrollments + r.googleReviews === 0 && (
                <div className="h-px w-full bg-[#30363d]" />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-[#6e7681]">
        {rows.map((r, i) => (
          <span key={r.key} className="flex-1 text-center">
            {i % 3 === 0 || i === rows.length - 1
              ? labelKey === "week"
                ? weekLabel(r.key)
                : r.key.slice(5)
              : ""}
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#8b949e]">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#3fb950]" /> Real asks delivered
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#d29922]" /> Shadow enrollments
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#58a6ff]" /> Verified Google reviews
        </span>
      </div>
    </div>
  );
}

function QueueTable({ rows, nowMs }: { rows: ReviewsQueueRow[]; nowMs: number }) {
  if (rows.length === 0) {
    return <p className="text-sm text-[#8b949e]">No active or pending asks in the queue.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-[#30363d]">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-[#161b22] text-xs uppercase tracking-wide text-[#6e7681]">
          <tr>
            <th className="px-3 py-2 font-medium">Homeowner</th>
            <th className="px-3 py-2 font-medium">Address</th>
            <th className="px-3 py-2 font-medium">Job</th>
            <th className="px-3 py-2 font-medium">Listing</th>
            <th className="px-3 py-2 font-medium">Next</th>
            <th className="px-3 py-2 font-medium">Joined</th>
            <th className="px-3 py-2 font-medium">Due</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const overdue = r.nextStepAt != null && Date.parse(r.nextStepAt) < nowMs;
            return (
              <tr key={r.id} className="border-t border-[#21262d] text-[#e6edf3]">
                <td className="px-3 py-2">
                  <div className="font-medium">{r.homeowner ?? "—"}</div>
                  {r.joinedInShadow && (
                    <div className="mt-0.5">
                      <Chip tone="amber">shadow</Chip>
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-[#8b949e]">{r.street ?? "—"}</td>
                <td className="px-3 py-2">{r.jobNumber ?? "—"}</td>
                <td className="px-3 py-2 text-[#8b949e]">{r.profileName ?? "—"}</td>
                <td className="px-3 py-2">
                  {r.nextChannel ?? "—"}
                  {r.currentStep != null ? ` · step ${r.currentStep}` : ""}
                </td>
                <td className="px-3 py-2 text-[#8b949e]">{formatCT(r.joinedAt)}</td>
                <td className={`px-3 py-2 ${overdue ? "text-[#f0883e]" : "text-[#8b949e]"}`}>
                  {formatCT(r.nextStepAt)}
                </td>
                <td className="px-3 py-2">
                  <div>{r.status}</div>
                  {r.statusReason && (
                    <div className="mt-0.5 text-xs text-[#6e7681]">{r.statusReason}</div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-24 bg-[#21262d]" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 bg-[#21262d]" />
        ))}
      </div>
      <Skeleton className="h-48 bg-[#21262d]" />
    </div>
  );
}

export default function ReviewsPage() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { data, isLoading, isFetching, error, refetch, dataUpdatedAt } = useQuery<ReviewsResponse>({
    queryKey: ["reviews"],
    queryFn: async () => {
      const response = await fetch("/api/reviews", { cache: "no-store" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Failed to load reviews dashboard");
      }
      return response.json();
    },
    staleTime: 0,
    gcTime: 0,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  if (error) {
    return (
      <div className="p-1">
        <ApiErrorState title="Reviews unavailable" message={error.message} onRetry={() => refetch()} />
      </div>
    );
  }

  if (isLoading || !data) return <Loading />;

  const { summary, settings, templates, runs, worker, activity, queue, commandCenter } = data;
  const windowLabel = settings.window
    ? `${settings.window.start ?? "?"}–${settings.window.end ?? "?"} ${(settings.window.tz ?? TZ).replace("America/", "")}`
    : "—";
  const workerAge =
    worker.lastBeatAt != null ? Math.max(0, (nowMs - Date.parse(worker.lastBeatAt)) / 1000) : null;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#e6edf3]">Google Reviews</h1>
          <p className="mt-1 text-sm text-[#8b949e]">
            Operational status for the review-request campaign — live vs shadow, worker health,
            real asks vs held shadow enrollments, and who is coming up next.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#6e7681]">
          <span>
            Updated{" "}
            {dataUpdatedAt
              ? new Date(dataUpdatedAt).toLocaleTimeString("en-US", {
                  timeZone: TZ,
                  hour: "numeric",
                  minute: "2-digit",
                  second: "2-digit",
                })
              : "—"}
          </span>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#161b22] px-2 py-1 text-[#e6edf3] hover:border-[#8b949e]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="space-y-6">
        <ModeBanner summary={summary} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Mode"
            value={summary.mode === "live" ? "Live" : summary.mode === "off" ? "Off" : "Shadow"}
            tone={
              summary.mode === "live"
                ? "text-[#3fb950]"
                : summary.mode === "off"
                  ? "text-[#f85149]"
                  : "text-[#d29922]"
            }
            detail={summary.modeReason}
          />
          <Stat
            label="Worker"
            value={summary.workerHealthy ? "Healthy" : "Stale / error"}
            tone={summary.workerHealthy ? "text-[#3fb950]" : "text-[#f85149]"}
            detail={
              worker.lastBeatAt
                ? `Last beat ${formatCT(worker.lastBeatAt)}${workerAge != null ? ` (${Math.round(workerAge)}s ago)` : ""}`
                : "No heartbeat"
            }
          />
          <Stat
            label="Templates approved"
            value={`${summary.templatesApproved}/${summary.templatesTotal}`}
            tone={summary.templatesReady ? "text-[#3fb950]" : "text-[#d29922]"}
            detail={summary.templatesReady ? "All active templates approved" : "Approvals still needed"}
          />
          <Stat
            label="Coming up next"
            value={summary.upcomingAsks.toLocaleString()}
            tone="text-[#e6edf3]"
            detail={`${summary.activeMembers} active/pending · ${summary.dueNow} due now · ${summary.overdue24h} overdue >24h`}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Real asks, 14 days"
            value={summary.realSends14d.toLocaleString()}
            tone="text-[#3fb950]"
            detail="rv_sends / rv_member_steps / rv_reply_sends"
          />
          <Stat
            label="Shadow enrollments, 14 days"
            value={summary.shadowEnrollments14d.toLocaleString()}
            tone="text-[#d29922]"
            detail="Joined while send_enabled was off"
          />
          <Stat
            label="Google reviews, 14 days"
            value={summary.googleReviews14d.toLocaleString()}
            tone="text-[#58a6ff]"
            detail={`Avg ${summary.avgStars ?? "—"}★ · ${summary.googleReviewsTotal.toLocaleString()} all-time`}
          />
          <Stat
            label="Latest run"
            value={summary.latestRunMode ?? "—"}
            detail={formatCT(summary.latestRunAt)}
          />
        </div>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <h2 className="mb-3 text-sm font-semibold text-[#e6edf3]">Settings & flags</h2>
          <div className="flex flex-wrap gap-1.5">
            <Chip tone={settings.sendEnabled ? "green" : "amber"}>
              send_enabled: {yn(settings.sendEnabled)}
            </Chip>
            <Chip tone={settings.emailEnabled ? "green" : "grey"}>
              email_enabled: {yn(settings.emailEnabled)}
            </Chip>
            <Chip tone={settings.replyLinkEnabled ? "green" : "grey"}>
              reply_link_enabled: {yn(settings.replyLinkEnabled)}
            </Chip>
            <Chip tone={settings.referralEnabled ? "green" : "grey"}>
              referral_enabled: {yn(settings.referralEnabled)}
            </Chip>
            <Chip>daily_cap: {settings.dailyCap ?? "—"}</Chip>
            <Chip>window: {windowLabel}</Chip>
            <Chip>max_paid_age_days: {settings.maxPaidAgeDays ?? "—"}</Chip>
            <Chip>expiry_days: {settings.expiryDays ?? "—"}</Chip>
          </div>
          {commandCenter && (
            <p className="mt-3 text-xs text-[#8b949e]">
              Eligible not enrolled: {commandCenter.eligibleNotEnrolled.toLocaleString()} · Customers
              reviewed: {commandCenter.customersReviewed.toLocaleString()} · Reviews last 30d:{" "}
              {commandCenter.googleReviews30d.toLocaleString()}
            </p>
          )}
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <section
            className={`rounded-lg border p-4 ${
              worker.stale || (worker.status !== null && worker.status !== "ok")
                ? "border-[#da3633] bg-[#2d1515]"
                : "border-[#30363d] bg-[#161b22]"
            }`}
          >
            <div className="mb-3 flex items-center gap-2 text-[#e6edf3]">
              <HeartPulse
                className={`h-4 w-4 ${worker.stale ? "text-[#f85149]" : "text-[#3fb950]"}`}
              />
              <h2 className="text-sm font-semibold">{worker.label}</h2>
              <Chip tone={worker.stale ? "red" : "green"}>
                {worker.stale ? "STALE" : "fresh"}
              </Chip>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs text-[#8b949e]">
              <div>
                Status: <span className="text-[#e6edf3]">{worker.status ?? "—"}</span>
              </div>
              <div>
                Mode: <span className="text-[#e6edf3]">{worker.mode ?? "—"}</span>
              </div>
              <div>
                Beat every: <span className="text-[#e6edf3]">{worker.beatEveryS}s</span>
              </div>
              <div>
                Stale after: <span className="text-[#e6edf3]">{worker.staleAfterS}s</span>
              </div>
            </dl>
            {Object.keys(worker.detail).length > 0 && (
              <p className="mt-2 text-[11px] text-[#6e7681]">
                {Object.entries(worker.detail)
                  .filter(([, v]) => v != null)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(" · ")}
              </p>
            )}
          </section>

          <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
            <h2 className="mb-3 text-sm font-semibold text-[#e6edf3]">Recent rv_runs</h2>
            {runs.length === 0 ? (
              <p className="text-sm text-[#8b949e]">No runs recorded.</p>
            ) : (
              <ul className="space-y-2">
                {runs.slice(0, 5).map((r, i) => (
                  <li
                    key={`${r.startedAt}-${i}`}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#e6edf3]">{r.mode ?? "—"}</span>
                    <span className="text-[#8b949e]">{formatCT(r.startedAt)}</span>
                    {r.error ? (
                      <span className="w-full text-[#f85149]">{r.error}</span>
                    ) : (
                      <span className="w-full text-[#6e7681]">
                        {r.stats && typeof r.stats === "object"
                          ? Object.entries(r.stats)
                              .filter(([, v]) => typeof v === "number" || typeof v === "string")
                              .slice(0, 6)
                              .map(([k, v]) => `${k} ${String(v)}`)
                              .join(" · ")
                          : "ok"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <h2 className="mb-1 text-sm font-semibold text-[#e6edf3]">Templates</h2>
          <p className="mb-3 text-xs text-[#8b949e]">
            Live asks require approved templates. Unapproved copy stays in shadow even if send_enabled
            is flipped on elsewhere.
          </p>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-[#6e7681]">
                <tr>
                  <th className="px-2 py-1 font-medium">ID</th>
                  <th className="px-2 py-1 font-medium">Step</th>
                  <th className="px-2 py-1 font-medium">Channel</th>
                  <th className="px-2 py-1 font-medium">Active</th>
                  <th className="px-2 py-1 font-medium">Approved</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id} className="border-t border-[#21262d]">
                    <td className="px-2 py-1.5 text-[#e6edf3]">{t.id}</td>
                    <td className="px-2 py-1.5 text-[#8b949e]">{t.step}</td>
                    <td className="px-2 py-1.5 text-[#8b949e]">{t.channel}</td>
                    <td className="px-2 py-1.5">{yn(t.active)}</td>
                    <td className="px-2 py-1.5">
                      {t.approved ? (
                        <span className="inline-flex items-center gap-1 text-[#3fb950]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t.approvedBy ?? "yes"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#d29922]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          no
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <div className="mb-3 flex items-center gap-2">
            <Star className="h-4 w-4 text-[#58a6ff]" />
            <h2 className="text-sm font-semibold text-[#e6edf3]">Last 14 days</h2>
          </div>
          <ActivityBars
            rows={activity.daily.map((d) => ({
              key: d.day,
              realSends: d.realSends,
              shadowEnrollments: d.shadowEnrollments,
              googleReviews: d.googleReviews,
            }))}
            labelKey="day"
          />
        </section>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <h2 className="mb-3 text-sm font-semibold text-[#e6edf3]">Week by week (12 weeks)</h2>
          <ActivityBars
            rows={activity.weekly.map((w) => ({
              key: w.week,
              realSends: w.realSends,
              shadowEnrollments: w.shadowEnrollments,
              googleReviews: w.googleReviews,
            }))}
            labelKey="week"
          />
        </section>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <h2 className="mb-1 text-sm font-semibold text-[#e6edf3]">Coming up next</h2>
          <p className="mb-3 text-xs text-[#8b949e]">
            Active / pending / held members queued for an ask. Shadow-joined rows are marked; they
            will not receive a real send until the campaign is live and templates are approved.
          </p>
          <QueueTable rows={queue} nowMs={nowMs} />
        </section>
      </div>
    </div>
  );
}
