"use client";

import { CallActivity, type ActivityFeed } from "../liz/call-activity";
import { useState } from "react";
import { ArrowDownToLine, ArrowRight, CalendarClock, CalendarDays, Check, ChevronDown, ShieldCheck, Target, TrendingUp, Users, Zap } from "lucide-react";
import { CoachingCard, KpiTileBody, LizCallsSection, TrendWorkspace } from "./csr-views";
import { LIZ_OUTBOUND_DAILY_COPY, NestedDayBarCard } from "./nested-day-bars";
import { SpeedToApptTileBody, SpeedToApptWorkspace } from "./speed-to-appt-views";
import { RefreshButton, SourceMix, UpdatedLine, WeeklyCrmChart, shortDate, weekRange, type WeeklyState } from "./weekly-views";

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const metrics = [
  { id: "leads", title: "Total inbound leads", unit: "clean CRM jobs created", icon: Users, caption: "The top of the inbound funnel", definition: "Jobs created in the week (Central time) after metrics.lead_exclusions removes spam, test, duplicate, out-of-area, admin and storm-alert jobs. Raw CRM jobs, not deduplicated people." },
  { id: "booked", title: "Booked", unit: "bookings and % of inbound leads · Liz", icon: CalendarDays, caption: "From inquiry to a scheduled appointment, Liz's funnel", definition: "Bookings: clean-lead jobs whose first approved appointment task was created by Liz, dated by task creation; reschedules and second appointments do not count again. Booked rate: leads created that week that Liz booked at any later time ÷ that week's inbound leads. Inspections = Storm Inspection, Inspection Request, Repair Inspection Request, Insurance - Inspection Request. Sales appointments = Retail - Sales Appointment, Insurance - Sales Sit Down, Appointment - No Automations. Assigned To is ignored." },
  { id: "held", title: "Appointment held rate", unit: "% of appointments due", icon: Check, caption: "Scheduled appointments that actually happen", definition: "Approved appointment tasks scheduled in the week (only up to now) whose task is checked off (tasks.is_completed) ÷ appointments due." },
  { id: "close", title: "Protected Close Rate (Sold ÷ Held)", unit: "% of first-held jobs sold", icon: Target, caption: "Turn held appointments into signed work", definition: "Protected Close Rate = jobs sold today ÷ jobs whose first held appointment fell in the week (Sold ÷ Held); each job counts once. Distinct from True Gross (Net Sold ÷ Clean Leads) on /sales. Recent weeks are immature and keep rising as jobs close. Target: 40%." },
  { id: "ticket", title: "Avg signed sale ticket", unit: "USD per signed sale", icon: ArrowDownToLine, caption: "Contract value of the jobs sold that week", definition: "Average of the approved estimate total (else the last estimate) over jobs that first entered a sold status that week, amounts above $0 only." },
  { id: "canceled", title: "Canceled sold job rate", unit: "% of jobs sold that week", icon: ShieldCheck, caption: "Protect the quality of the sale", definition: "Jobs sold that week that later moved to Lost or Dead ÷ jobs sold that week. There is no cancel-reason field and the counts are small, so read the count." },
  { id: "speed", title: "Speed to lead", unit: "median minutes to first response", icon: Zap, caption: "Time from inquiry to first human response", definition: "Median business-hours minutes only (Mon–Fri 8:00 AM–6:00 PM CT; weekends, major US holidays, and office closures in metrics.office_closures such as Nov 25–27, Dec 23–27, and Dec 31–Jan 1 paused; after-hours leads start at next 8:00 AM CT open). Starts at first inbound contact (up to 7 days before JobNimbus job creation — unlike Speed to Appointment, which starts at job creation) to a live answered Quo call or first human outbound Quo call/text (live Gmail mailbox sync pending). Excludes Bob Blake's jobs (kept in company funnel), Storm/Hail Alert auto-jobs, and spam/non-leads." },
  { id: "appt", title: "Speed to appointment", unit: "median time from lead to booked appointment", icon: CalendarClock, caption: "Time from a new lead to its first booked appointment, all staff and Liz", definition: "Clock hours from the lead (JobNimbus job) being created to the first approved appointment task being created on that job; credit goes to the task creator. The headline is the median for the last complete week across all staff; % booked within 1h / 24h / 48h is out of all clean leads created that week, booked or not. Liz's line counts only leads whose first appointment task she created, out of the same leads. This week so far uses only leads at least 24 hours old, with N shown. A booking logged before the job record counts as 0 hours. Clock hours, not business hours: leads that arrive outside Mon-Fri 8-5 CT book much slower. Source: metrics.v_csr_speed_to_appt_weekly." },
] as const;

/** Rendered on this page. The other metric ids stay in `metrics` so a card can come back by adding its id here. */
const LIZ_METRIC_IDS = new Set(["booked", "speed"]);

export const INBOUND_SALES_POLL_PATHS = {
  weekly: "/api/inbound-sales/weekly",
  lizDaily: "/api/inbound-sales/liz-daily",
  review: "/api/inbound-sales/lead-review",
} as const;

export type OutboundDailyState = ActivityFeed & {
  series: { day: string; outbound: number; outbound_conversations: number }[] | null;
  today: string | null;
  stale?: boolean;
};

/** Day-by-day creations and lead sources, both on the same clean basis as the leads KPI. Not rendered; company-wide. */
function LeadIntake({ state }: { state: WeeklyState }) {
  return (
    <section aria-labelledby="intake-heading" className="overflow-hidden rounded-2xl border border-teal-300/25 bg-gradient-to-br from-[#142b34] via-[#111e2b] to-[#111a26]">
      <div className="grid gap-6 p-5 sm:p-6">
        <div className="min-w-0 rounded-xl border border-white/10 bg-[#0d1722]/75 p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-3"><div><h2 id="intake-heading" className="text-sm font-medium">Weekly CRM creations, day by day</h2><p className="mt-1 text-[11px] text-slate-400">This week vs last week · Mon–Sun, Central time</p></div><TrendingUp className="size-4 text-teal-300" aria-hidden="true" /></div>
          <div className="mt-4"><WeeklyCrmChart state={state} /></div>
        </div>
      </div>
      <div className="border-t border-white/10 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-medium">Lead sources <span className="ml-2 text-xs font-normal text-slate-400">/ this week or last week</span></h3></div>
        <SourceMix state={state} />
        <p className="mt-5 text-[11px] leading-5 text-slate-400">CRM jobs created that week, with spam, test, duplicate, out-of-area, admin and storm-alert jobs excluded (same basis as the leads KPI). Current source labels are not versioned. Blank sources show as Unknown. Team members&apos; personal referral labels are grouped as Team referral.</p>
      </div>
    </section>
  );
}

export function InboundSalesView({ state, onRefresh, refreshing = false, refreshError = null, outboundDaily }: { state: WeeklyState; onRefresh?: () => void; refreshing?: boolean; refreshError?: string | null; outboundDaily?: OutboundDailyState }) {
  const visibleMetrics = metrics.filter((metric) => LIZ_METRIC_IDS.has(metric.id));
  const [selectedMetric, setSelectedMetric] = useState<string>("booked");
  const selected = visibleMetrics.find((metric) => metric.id === selectedMetric) ?? visibleMetrics[0];
  // Kept in the module so the company-wide and mixed cards can be rendered again without rewriting them.
  void LeadIntake;
  void SpeedToApptTileBody;
  void SpeedToApptWorkspace;
  const ready = state.status === "ready" ? state.data : null;
  const lastWeekLabel = ready?.csr.lastWeek ? weekRange(ready.csr.lastWeek.weekStart) : "last complete week";
  const thisWeekLabel = ready?.csr.thisWeek ? weekRange(ready.csr.thisWeek.weekStart) : "";
  const [y, m, d] = ready ? ready.crm.today.split("-").map(Number) : [0, 0, 0];

  return (
    <div className="min-h-screen bg-[#0b1018] text-[#e6edf3]">
      <div className="mx-auto max-w-5xl space-y-7 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <header>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em]">
            <span className="text-teal-300">Revenue intelligence</span>
            <span className="text-slate-600">/</span>
            <span className="rounded border border-teal-300/20 bg-teal-300/5 px-2 py-1 text-teal-200">Inside sales · CSR</span>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Liz’s Weekly Review</h1>
            {onRefresh ? <RefreshButton onClick={onRefresh} refreshing={refreshing} /> : null}
          </div>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-400">{ready ? "Her bookings, speed to lead, calls, and coaching. Last complete week " + lastWeekLabel + " vs her average" + (ready.csr.avg.lizAverageStart ? " since " + shortDate(ready.csr.avg.lizAverageStart) : "") + ", plus this week so far (" + thisWeekLabel + "). Today is " + MONTHS_LONG[m - 1] + " " + d + ", " + y + "." : "Her bookings, speed to lead, calls, and coaching."} Weeks run Monday–Sunday, Central time, and reset Monday at 12:00 am.</p>
          {ready ? <UpdatedLine at={ready.fetched_at ?? ready.generatedAt} stale={ready.stale} /> : null}
          {refreshError ? <p role="status" className="mt-2 text-xs text-amber-200">{refreshError}</p> : null}
        </header>

        <CallActivity feed={outboundDaily} weekly />

        <section aria-labelledby="scorecard-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="scorecard-heading" className="text-sm font-semibold">Liz this week <span className="ml-2 font-normal text-slate-500">/ bookings and speed to lead</span></h2>
            <span className="text-xs text-slate-400">Select a metric to explore its trend</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleMetrics.map((metric) => {
              const Icon = metric.icon;
              const active = selectedMetric === metric.id;
              return (
                <button type="button" key={metric.id} onClick={() => setSelectedMetric(metric.id)} aria-pressed={active} className={"group relative flex min-h-48 flex-col overflow-hidden rounded-2xl border p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-300 " + (active ? "border-teal-300/40 bg-gradient-to-br from-[#18343c] to-[#131e2b]" : "border-white/10 bg-[#111a26] hover:border-white/25 hover:bg-[#162130]")}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-200">{metric.title}</span>
                    <span className="flex items-center gap-2">{metric.id === "close" ? <span className="rounded-full border border-teal-200/30 bg-teal-200/10 px-2 py-0.5 text-[10px] text-teal-100">Target 40%</span> : null}<Icon className={"size-4 shrink-0 " + (active ? "text-teal-300" : "text-slate-500")} aria-hidden="true" /></span>
                  </div>
                  {metric.id === "appt" ? <SpeedToApptTileBody state={state} /> : <KpiTileBody id={metric.id} state={state} scope={metric.id === "booked" ? "liz" : "default"} />}
                  <p className="mt-auto pt-3 text-[11px] text-slate-500">{metric.unit}</p>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="trend-heading" className="overflow-hidden rounded-2xl border border-white/10 bg-[#111a26]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5 sm:p-6">
            <div><div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300"><TrendingUp className="size-3.5" aria-hidden="true" /> Weekly trend</div><h2 id="trend-heading" className="text-xl font-medium">{selected.title}</h2><p className="mt-1 text-xs text-slate-400">{selected.caption}</p></div>
            <span className="rounded-md border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">Weekly · Mon–Sun, Central</span>
          </div>
          <div className="px-5 pb-5 pt-4 sm:px-6" aria-live="polite">
            {selected.id === "appt" ? <SpeedToApptWorkspace state={state} /> : <TrendWorkspace state={state} metricId={selected.id} />}
          </div>
        </section>

        <details open className="space-y-4"><summary className="cursor-pointer text-sm text-slate-300">Call history and conversation trends</summary>
        <LizCallsSection state={state} />

        {outboundDaily?.series && outboundDaily.today ? <NestedDayBarCard copy={LIZ_OUTBOUND_DAILY_COPY} rows={outboundDaily.series.map((row) => ({ day: row.day, outer: row.outbound, inner: row.outbound_conversations }))} today={outboundDaily.today} stale={outboundDaily.stale} /> : null}

        </details>
        <CoachingCard state={state} />

        <section aria-labelledby="definitions-heading" className="rounded-2xl border border-white/10 bg-[#111a26]">
          <div className="flex flex-col justify-between gap-3 border-b border-white/10 p-5 sm:flex-row sm:items-center sm:p-6">
            <div><h2 id="definitions-heading" className="text-base font-semibold">How each number is built</h2><p className="mt-1.5 text-xs text-slate-400">From the metrics views maintained by Metrics Chief · expand any metric for its calculation.</p></div>
          </div>
          <div className="grid px-5 sm:px-6 lg:grid-cols-2 lg:gap-x-8">
            {visibleMetrics.map((metric) => <details key={metric.id} className="group border-b border-white/[0.06] py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm text-slate-300 marker:hidden"><span>{metric.title}</span><ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" /></summary><div className="pb-1 pt-3 text-xs leading-6 text-slate-400"><p>{metric.definition}</p></div></details>)}
          </div>
          <div className="m-5 rounded-xl border border-white/10 bg-[#0d1520] p-4 sm:m-6"><p className="text-xs font-medium text-slate-300">Periods and averages</p><p className="mt-2 text-xs leading-6 text-slate-400">Weekly only: the last completed Monday–Sunday in America/Chicago is the headline, this week so far is shown as in progress, and the weekly average is the trailing 13 complete weeks. Rates are recalculated from counts, never averaged across weeks. Liz&apos;s bookings, booked rate and calls average only the complete weeks since she started (Nov 30), so those averages grow toward 13 weeks. Rates with an empty denominator show —, never 0%. Speed to Lead and Liz&apos;s Days worked share metrics.office_closures so weekends, US holidays, and Maverick office closures (including Nov 25–27, Dec 23–27, and Dec 31–Jan 1) never skew response medians or daily call averages.</p></div>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-500"><span>Maverick Command Center <span className="mx-2 text-slate-700">/</span> Inbound sales</span><span className="flex items-center gap-2">Weekly review <ArrowRight className="size-3" aria-hidden="true" /> Source: metrics.v_csr_weekly_kpis, v_csr_calls_weekly, v_csr_speed_to_appt_weekly, csr_weekly_coaching</span></footer>
      </div>
    </div>
  );
}
