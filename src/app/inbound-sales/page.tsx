"use client";

import { useState } from "react";
import {
  ArrowDownToLine, ArrowRight, CalendarDays, Check, ChevronDown,
  Clock3, Database, ShieldCheck, Target, TrendingUp, Users, Zap,
} from "lucide-react";
import { inboundSalesSnapshot as snapshot } from "@/lib/inbound-sales-snapshot";
import {
  Delta, TREND_SERIES, TrendChart, WeeklyCrmChart, formatSeriesValue, n1, seriesAverage, seriesLastWeek, shortDate, useWeeklyData, weekRange,
  type WeeklyState,
} from "./weekly-views";

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function SourceMix({ state }: { state: WeeklyState }) {
  if (state.status !== "ready") return <p className="text-xs text-slate-500">{state.status === "loading" ? "Loading source mix…" : "Could not load the source mix."}</p>;
  const rows = state.data.sources.filter((row) => row.lastWeek > 0 || row.avg >= 0.5);
  const max = Math.max(...rows.map((row) => Math.max(row.lastWeek, row.avg)), 1);
  return (
    <div className="grid gap-x-8 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="mb-1.5 flex justify-between gap-3 text-[11px]"><span className="text-slate-300">{row.label}</span><span className="font-mono text-slate-200">{row.lastWeek}<span className="ml-2 text-slate-500">avg {n1(row.avg)}</span></span></div>
          <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div className={`h-full rounded-full ${row.label === "Unknown" ? "bg-amber-200/65" : "bg-teal-300/55"}`} style={{ width: `${row.lastWeek / max * 100}%` }} />
            <div className="absolute top-0 h-full w-0.5 bg-amber-300" style={{ left: `${Math.min(row.avg / max * 100, 100)}%` }} aria-hidden="true" />
          </div>
        </div>
      ))}
    </div>
  );
}

const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function HistoricalObservations({ state }: { state: WeeklyState }) {
  // The snapshot's weekly trend ends with the Dec 7 cutoff week, so its last 13 buckets are the 13 complete weeks 9/7–12/6.
  const last13 = snapshot.weeklyTrend.slice(-13);
  const avgs: Record<string, number | null> = {
    "Created CRM jobs": average(last13.map((row) => row.all_crm_records)),
    "Website-label subset": average(last13.map((row) => row.website_label_records)),
  };
  return (
    <section aria-labelledby="observations-heading" className="overflow-hidden rounded-2xl border border-teal-300/25 bg-gradient-to-br from-[#142b34] via-[#111e2b] to-[#111a26]">
      <div className="border-b border-white/10 p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-300">Historical evidence / partial coverage</span><span className="rounded-full border border-amber-200/20 bg-amber-200/5 px-3 py-1 text-[10px] text-amber-200">Not official inbound KPIs</span></div>
        <h2 id="observations-heading" className="text-xl font-semibold tracking-tight sm:text-2xl">Observed CRM records · this week vs last week</h2>
        <p className="mt-2 max-w-4xl text-xs leading-6 text-slate-400">Verified record counts, not a verified inbound funnel. CRM creation is not inquiry arrival; stage observations are not verified held appointments or signed sales. These periods are independent event windows, not matched conversion cohorts. The table is the Dec 7 historical extraction (last complete week Nov 30–Dec 6); the chart is live.</p>
      </div>
      <div className="grid gap-6 p-5 sm:p-6 xl:grid-cols-[1fr_1.3fr]">
        <div>
          <div className="grid grid-cols-[minmax(0,1fr)_64px_76px] gap-2 border-b border-white/10 pb-3 text-[10px] uppercase tracking-wider text-slate-400"><span>Observed measure</span><span className="text-right">Last wk</span><span className="text-right">13-wk avg</span></div>
          {snapshot.observations.map((row, index) => {
            const avg = avgs[row.label] ?? null;
            return (
              <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_64px_76px] items-start gap-2 border-b border-white/[0.06] py-4">
                <div><h3 className="text-xs font-medium text-slate-200">{row.label}</h3><p className="mt-1 text-[11px] leading-5 text-slate-400">{row.note}</p></div>
                <span className={`text-right font-mono tabular-nums ${index === 0 ? "text-2xl text-teal-200" : "text-lg text-slate-200"}`}>{row.week.toLocaleString("en-US")}</span>
                <div className="text-right"><span className="font-mono text-lg tabular-nums text-amber-200">{avg === null ? "—" : n1(avg)}</span><p className="mt-0.5 text-[10px]">{avg === null ? <span className="text-slate-500">needs weekly series</span> : <Delta value={row.week} avg={avg} suffix="" />}</p></div>
              </div>
            );
          })}
          <p className="mt-4 rounded-lg border border-amber-200/10 bg-amber-200/[0.03] p-3 text-[11px] leading-5 text-amber-100/75">Do not divide these counts into booked, held, or close rates. Jobs can recur across stages; observation times may lag real transitions. No defensible signed-sales or held-appointment denominator is available.</p>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-[#0d1722]/75 p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-sm font-medium">Observed weekly CRM creations</h3><p className="mt-1 text-[11px] text-slate-400">This week vs last week, day by day · Mon–Sun, Central time</p></div><TrendingUp className="size-4 text-teal-300" aria-hidden="true" /></div>
          <div className="mt-4"><WeeklyCrmChart state={state} /></div>
        </div>
      </div>
      <div className="border-t border-white/10 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-medium">CRM source distribution <span className="ml-2 text-xs font-normal text-slate-400">/ last complete week{state.status === "ready" ? ` (${weekRange(state.data.crm.lastWeekStart)})` : ""} · <span className="text-amber-200">|</span> marks the 13-week weekly average</span></h3></div>
        <SourceMix state={state} />
        <p className="mt-5 text-[11px] leading-5 text-slate-400">Raw records are not spam/test filtered. Current source labels are not versioned. Blank sources show as Unknown. Team members&apos; personal referral labels are grouped as Team referral.</p>
      </div>
    </section>
  );
}

const metrics = [
  { id: "leads", title: "Total inbound leads", unit: "unique leads", icon: Users, caption: "The top of the inbound funnel", definition: "Count unique new inbound opportunities created in the reporting period. Deduplicate repeat inquiries; exclude outbound, spam, and existing-job service requests.", needs: "Inbound source mapping + deduplication rules" },
  { id: "booked", title: "Booked rate", unit: "% of inbound leads", icon: CalendarDays, caption: "From inquiry to a scheduled conversation", definition: "Inbound lead cohort with a booked sales appointment ÷ total eligible inbound leads in that cohort. Count a lead once, even if rescheduled.", needs: "Lead identity + appointment booking events" },
  { id: "held", title: "Appointment held rate", unit: "% of appointments due", icon: Check, caption: "Scheduled appointments that actually happen", definition: "Held sales appointments ÷ eligible appointments due in the period. Exclude rescheduled occurrences; canceled appointments and no-shows remain in the denominator.", needs: "Scheduled time + verified appointment outcomes" },
  { id: "close", title: "Close ratio", unit: "% of held opportunities", icon: Target, caption: "Turn qualified conversations into signed work", definition: "Unique signed sales ÷ unique inbound opportunities with a held appointment in the cohort. Attribute sales back to the held-appointment cohort; allow for conversion lag. Liz confirmed that the 40% target is based on completed appointments. Cohort attribution remains a draft implementation choice.", needs: "Held appointments + signed contract events" },
  { id: "ticket", title: "Avg signed sale ticket", unit: "USD per signed sale", icon: ArrowDownToLine, caption: "Contract value at the moment of signing", definition: "Total original signed contract value ÷ unique signed inbound sales in the period. Exclude unsigned estimates and later change orders; treatment of later cancellations needs approval.", needs: "Signed date + original contract value" },
  { id: "canceled", title: "Canceled sold job rate", unit: "% of signed jobs", icon: ShieldCheck, caption: "Protect the quality of the sale", definition: "Signed inbound jobs subsequently canceled ÷ signed inbound jobs in the signing cohort. Follow the cohort through the reporting cutoff; exclude unsold lost opportunities. Cancellation window needs approval.", needs: "Signing cohort + cancellation history" },
  { id: "speed", title: "Speed to lead", unit: "seconds · median", icon: Zap, caption: "Time from inquiry to first human response", definition: "Median elapsed seconds from the first inbound inquiry to the first human response. Exclude automated acknowledgments. Include elapsed after-hours time; show unanswered leads separately once available. Statistic and business-hours policy need approval.", needs: "Inquiry + first human-response timestamps" },
] as const;

const OFFICIAL_REASON: Record<string, string> = {
  leads: snapshot.officialMetrics.lead_volume.reason,
  booked: snapshot.officialMetrics.booked_rate.reason,
  held: snapshot.officialMetrics.appointment_held_rate.reason,
  close: snapshot.officialMetrics.signed_sales_held_close_rate.reason,
  ticket: snapshot.officialMetrics.average_signed_ticket.reason,
  canceled: snapshot.officialMetrics.sold_cancellations_rate.reason,
  speed: snapshot.officialMetrics.median_seconds_first_human_response.reason,
};

function KpiValue({ metricId, state }: { metricId: string; state: WeeklyState }) {
  const series = TREND_SERIES[metricId];
  if (!series) return <><div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white" aria-label="Unavailable">—</span></div><p className="mt-4 text-[11px] text-slate-400">Not measurable yet · weekly average —</p></>;
  if (state.status !== "ready") return <><div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-slate-500">…</span></div><p className="mt-4 text-[11px] text-slate-500">{state.status === "loading" ? "Loading weekly data" : "Could not load weekly data"}</p></>;
  const last = seriesLastWeek(state.data, series);
  const avg = seriesAverage(state.data, series);
  const inProgress = state.data.cohorts.weeks[state.data.cohorts.weeks.length - 1];
  return (
    <>
      <div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white">{last ? formatSeriesValue(last.value, series) : "—"}</span><span className="pb-1 text-[11px] text-slate-400">last week · {last ? weekRange(last.weekStart) : ""}</span></div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-300">Weekly avg <span className="font-mono text-amber-200">{avg === null ? "—" : formatSeriesValue(avg, series)}</span></span>
        {last && avg !== null ? <Delta value={last.value} avg={avg} points={series.kind === "percent"} /> : <span className="text-slate-500">— vs avg</span>}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">This week so far: {series.kind === "count" ? inProgress.leads : inProgress.leads > 0 ? formatSeriesValue(inProgress.booked / inProgress.leads * 100, series) : "—"} <span className="text-slate-600">(in progress)</span></p>
    </>
  );
}

function LizCallsLive({ state }: { state: WeeklyState }) {
  const rows = [
    { label: "Total calls", note: "outbound + inbound answered", key: "totalCalls" },
    { label: "Outbound calls", note: "calls Liz placed", key: "outbound" },
    { label: "Outbound calls with a conversation", note: "customer spoke 15+ words or 2+ turns; never a voicemail", key: "outboundConversations" },
    { label: "Inbound calls answered", note: "answered by Liz, voicemails excluded", key: "inboundAnswered" },
  ] as const;
  const liz = state.status === "ready" ? state.data.lizCalls : null;
  return (
    <section aria-labelledby="liz-calls-heading" className="rounded-2xl border border-teal-300/30 bg-[#112731] p-6">
      <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Liz · sales calls · live</p>
      <h2 id="liz-calls-heading" className="mt-2 text-xl font-semibold">Customer-facing calls this week vs last week</h2>
      <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-300">Calls Liz placed or answered on her own Quo line and Maverick Main with homeowners, realtors and insurance agents. The production side is excluded: every Maverick Quo number, Maverick team members, and all subcontractors and suppliers (pulled live from JobNimbus and Quo contacts). Weeks run Monday–Sunday, Central time.</p>
      {state.status === "loading" && <p className="mt-5 text-xs text-slate-500" role="status">Loading Liz&apos;s calls…</p>}
      {state.status === "error" && <p className="mt-5 text-xs text-slate-500">Could not load Liz&apos;s calls. Refresh to retry.</p>}
      {liz && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-xs">
            <thead><tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2 font-medium">Measure</th><th className="py-2 text-right font-medium">This week · {weekRange(liz.thisWeekStart)} (so far)</th><th className="py-2 text-right font-medium">Last week · {weekRange(liz.lastWeekStart)}</th><th className="py-2 text-right font-medium">Weekly avg</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.key} className="border-b border-white/[0.06]"><td className="py-2.5"><span className="text-slate-200">{row.label}</span><span className="block text-[10px] text-slate-500">{row.note}</span></td><td className="py-2.5 text-right font-mono text-base text-teal-200">{liz.thisWeek[row.key]}</td><td className="py-2.5 text-right font-mono text-base">{liz.lastWeek ? liz.lastWeek[row.key] : "—"}</td><td className="py-2.5 text-right"><span className="font-mono text-base text-amber-200">{liz.avg ? n1(liz.avg[row.key]) : "—"}</span>{liz.avg && liz.lastWeek ? <span className="block text-[10px]"><Delta value={liz.lastWeek[row.key]} avg={liz.avg[row.key]} suffix="last wk vs avg" /></span> : null}</td></tr>)}</tbody>
          </table>
          <p className="mt-2 text-[10px] text-slate-500">Weekly average = {liz.weeksInAverage} complete week{liz.weeksInAverage === 1 ? "" : "s"} since Liz started{liz.averageStart ? ` (from ${shortDate(liz.averageStart)})` : ""}, growing to 13. Calls with no transcript yet count as calls but not as conversations.</p>
        </div>
      )}
      <details className="mt-5 border-t border-white/10 pt-4"><summary className="cursor-pointer text-sm text-teal-200">Jack-approved attribution and appointment evidence</summary><ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5 text-slate-300"><li>Booked appointment: JobNimbus activity shows Liz created an appointment-type task. Credit the creator, not the assignee; count each task once. The vetted scorecard also counts the first booking status change, one per address, and credits whoever booked first (other reps such as Mia are shown separately).</li><li>Held appointment: matching appointment task checked off, a CompanyCam checklist for that visit, or photos at or around its scheduled time. Match job and appointment; unrelated production photos do not qualify.</li><li>Multiple proofs still represent one appointment. Exact photo/checklist time window remains to be defined. These rules are recorded; automated matching and booking/held totals are not implemented yet.</li></ul></details>
    </section>
  );
}

export default function InboundSalesPage() {
  const state = useWeeklyData();
  const [selectedMetric, setSelectedMetric] = useState<string>("leads");
  const selected = metrics.find((metric) => metric.id === selectedMetric)!;
  const ready = state.status === "ready" ? state.data : null;
  const lastWeekLabel = ready ? weekRange(ready.crm.lastWeekStart) : "last complete week";
  const [y, m, d] = ready ? ready.crm.today.split("-").map(Number) : [0, 0, 0];

  return (
    <div className="min-h-screen bg-[#0b1018] text-[#e6edf3]">
      <div className="mx-auto max-w-[1600px] space-y-7 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <header>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em]">
            <span className="text-teal-300">Revenue intelligence</span>
            <span className="text-slate-600">/</span>
            <span className="rounded border border-amber-300/20 bg-amber-300/5 px-2 py-1 text-amber-200">Weekly view · proxies until definitions are approved</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Inbound Sales Scorecard</h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-400">{ready ? `Last complete week ${lastWeekLabel} vs the weekly average (trailing ${ready.cohorts.weeksInAverage} complete weeks, ${shortDate(ready.crm.averageStart)}–${shortDate(ready.crm.averageEnd)}). Today is ${MONTHS_LONG[m - 1]} ${d}, ${y}.` : "Last complete week vs the weekly average (trailing 13 complete weeks)."} Weeks run Monday–Sunday, Central time. Official inbound performance remains unverified; figures marked proxy are being audited.</p>
        </header>

        <section aria-labelledby="scorecard-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="scorecard-heading" className="text-sm font-semibold">Weekly performance <span className="ml-2 font-normal text-slate-500">/ seven official KPIs · last week vs weekly average</span></h2>
            <span className="text-xs text-slate-400">Select a metric to explore its trend</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric, index) => {
              const Icon = metric.icon;
              const active = selectedMetric === metric.id;
              const proxy = Boolean(TREND_SERIES[metric.id]);
              return (
                <button type="button" key={metric.id} onClick={() => setSelectedMetric(metric.id)} aria-pressed={active} title={OFFICIAL_REASON[metric.id]} className={`group relative flex min-h-48 flex-col overflow-hidden rounded-2xl border p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-300 ${index === 0 ? "sm:col-span-2" : ""} ${active ? "border-teal-300/40 bg-gradient-to-br from-[#18343c] to-[#131e2b]" : "border-white/10 bg-[#111a26] hover:border-white/25 hover:bg-[#162130]"}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-200">{metric.title}</span>
                    <span className="flex items-center gap-2">{proxy ? <span className="rounded-full border border-amber-200/20 bg-amber-200/5 px-2 py-0.5 text-[10px] text-amber-200">Proxy</span> : null}<Icon className={`size-4 shrink-0 ${active ? "text-teal-300" : "text-slate-500"}`} aria-hidden="true" /></span>
                  </div>
                  <KpiValue metricId={metric.id} state={state} />
                  <p className="mt-auto pt-3 text-[11px] text-slate-500">{metric.unit}{metric.id === "close" ? " · target 40% (completed appointments)" : ""}</p>
                  {index === 0 && <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">Proxy: CRM jobs created that week, excluding spam and storm-alert prospects. Includes non-inbound sources and is not deduplicated.</p>}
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
            <TrendChart state={state} metricId={selected.id} metricTitle={selected.title} needs={selected.needs} />
            <p className="mt-4 text-[11px] leading-5 text-slate-500">Why it can&apos;t be official yet: {OFFICIAL_REASON[selected.id]}</p>
          </div>
        </section>

        <section aria-label="Reporting schedule and readiness" className="grid gap-4 rounded-2xl border border-white/10 bg-gradient-to-r from-[#142631] to-[#121923] p-5 lg:grid-cols-[1.1fr_1fr_1fr]">
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">Previous completed week</p><p className="mt-1 text-xs leading-5 text-slate-400">{lastWeekLabel} · Central time · average = trailing 13 complete weeks</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">Monday 7am Central refresh</p><p className="mt-1 text-xs leading-5 text-slate-400">Planned, not active · for the Monday 10am meeting</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">{ready ? "Live read-only data" : "Data"}</p><p className="mt-1 text-xs leading-5 text-slate-400">{ready ? `Pulled ${new Date(ready.generatedAt).toLocaleString("en-US", { timeZone: ready.timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} CT · CRM jobs, source mix and weekly proxies refresh on load` : "Loading…"}</p></div>
          </div>
        </section>

        <LizCallsLive state={state} />

        <HistoricalObservations state={state} />

        <section aria-labelledby="definitions-heading" className="rounded-2xl border border-white/10 bg-[#111a26]">
          <div className="flex flex-col justify-between gap-3 border-b border-white/10 p-5 sm:flex-row sm:items-center sm:p-6">
            <div><h2 id="definitions-heading" className="text-base font-semibold">The rules behind the numbers</h2><p className="mt-1.5 text-xs text-slate-400">Draft assumptions for discussion · expand any metric to review its proposed calculation.</p></div>
            <span className="w-fit rounded-full border border-amber-200/20 bg-amber-200/5 px-3 py-1 text-[10px] font-medium text-amber-200">Not yet approved</span>
          </div>
          <div className="grid px-5 sm:px-6 lg:grid-cols-2 lg:gap-x-8">
            {metrics.map((metric) => <details key={metric.id} className="group border-b border-white/[0.06] py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm text-slate-300 marker:hidden"><span>{metric.title}</span><ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" /></summary><div className="pb-1 pt-3 text-xs leading-6 text-slate-400"><p>{metric.definition}</p><p className="mt-2 text-teal-200/80">Required: {metric.needs}.</p></div></details>)}
          </div>
          <div className="m-5 rounded-xl border border-white/10 bg-[#0d1520] p-4 sm:m-6"><p className="text-xs font-medium text-slate-300">Period & denominator policy · draft</p><p className="mt-2 text-xs leading-6 text-slate-400">Weekly only: the previous completed Monday–Sunday in America/Chicago, compared with the weekly average (the trailing 13 complete weeks). The current week is shown as in progress. Rates will be recalculated from underlying counts, never averaged across weeks. Cohort-based conversions can mature after the original reporting week; the backfill and freeze policy still needs approval. A missing source or empty denominator displays —, never 0%.</p></div>
        </section>

        <section aria-label="Meeting preparation" className="grid gap-5 rounded-2xl border border-teal-300/15 bg-gradient-to-br from-[#142b30] to-[#111a26] p-5 sm:p-6 lg:grid-cols-[1fr_2fr]">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-medium text-teal-200"><ShieldCheck className="size-4" aria-hidden="true" /> Before this becomes a scorecard</div><h2 className="text-lg font-medium">Agree on the rules.<br />Then trust the trend.</h2><p className="mt-2 text-xs leading-5 text-slate-400">The 40% close target is the only specified benchmark. Other targets remain unset.</p></div>
          <ol className="grid gap-4 sm:grid-cols-3">
            {[{ title: "Confirm definitions", copy: "Approve cohorts, cancellations, attribution, and the speed-to-lead policy." }, { title: "Verify source coverage", copy: "Reconcile remaining intake gaps and link historical CRM observations to verified cohorts." }, { title: "Activate the cadence", copy: "Validate the Monday 7am Central refresh before relying on it in the 10am meeting." }].map((item, index) => <li key={item.title} className="border-t border-teal-300/15 pt-3"><span className="font-mono text-xs text-teal-300/70">0{index + 1}</span><h3 className="mt-2 text-sm font-medium">{item.title}</h3><p className="mt-2 text-xs leading-5 text-slate-400">{item.copy}</p></li>)}
          </ol>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-500"><span>Maverick Command Center <span className="mx-2 text-slate-700">/</span> Inbound sales</span><span className="flex items-center gap-2">Weekly review <ArrowRight className="size-3" aria-hidden="true" /> Official KPIs require cohort and source verification</span></footer>
      </div>
    </div>
  );
}
