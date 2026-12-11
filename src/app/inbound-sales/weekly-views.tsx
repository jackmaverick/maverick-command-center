"use client";

import { useEffect, useState } from "react";
import { CircleHelp, TrendingUp } from "lucide-react";
import { addDays, pctVsAvg, type InboundWeeklyResponse, type WeekCohort } from "@/lib/inbound-sales-weekly";

export type WeeklyState = { status: "loading" } | { status: "error" } | { status: "ready"; data: InboundWeeklyResponse };

export function useWeeklyData(): WeeklyState {
  const [state, setState] = useState<WeeklyState>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    fetch("/api/inbound-sales/weekly", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<InboundWeeklyResponse>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => { cancelled = true; };
  }, []);
  return state;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
export const weekRange = (weekStart: string) => `${shortDate(weekStart)}–${shortDate(addDays(weekStart, 6))}`;
export const n1 = (value: number) => (Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1));

export function Delta({ value, avg, suffix = "vs avg", points = false }: { value: number; avg: number; suffix?: string; points?: boolean }) {
  if (points) {
    const diff = Math.round(value - avg);
    const tone = diff > 0 ? "text-emerald-300" : diff < 0 ? "text-rose-300" : "text-slate-400";
    return <span className={tone}>{diff > 0 ? "+" : ""}{diff} pts {suffix}</span>;
  }
  const pct = pctVsAvg(value, avg);
  if (pct === null) return <span className="text-slate-500">— {suffix}</span>;
  const rounded = Math.round(pct);
  const tone = rounded > 0 ? "text-emerald-300" : rounded < 0 ? "text-rose-300" : "text-slate-400";
  return <span className={tone}>{rounded > 0 ? "+" : ""}{rounded}% {suffix}</span>;
}

function Skeleton({ label }: { label: string }) {
  return <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500" role="status">{label}</div>;
}

/** This week vs last week, day by day (Mon–Sun, Central), with the average for that weekday. */
export function WeeklyCrmChart({ state }: { state: WeeklyState }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (state.status === "loading") return <Skeleton label="Loading this week vs last week…" />;
  if (state.status === "error") return <Skeleton label="Could not load the daily comparison. Refresh to retry." />;
  const { crm } = state.data;
  const max = Math.max(4, ...crm.days.flatMap((d) => [d.thisWeek ?? 0, d.lastWeek, d.avg]));
  const chartMax = Math.ceil(max / 2) * 2;
  const W = 980, left = 44, right = 960, top = 24, base = 258;
  const slot = (right - left) / 7;
  const y = (v: number) => base - v / chartMax * (base - top);
  const barW = 26;
  const active = crm.days[hovered ?? Math.min(crm.daysElapsed, 7) - 1];
  const todayIdx = crm.daysElapsed - 1;
  const desc = crm.days.map((d) => `${d.label}: this week ${d.thisWeek ?? "not yet"}, last week ${d.lastWeek}, average ${n1(d.avg)}`).join("; ");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
        <span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-teal-300" />This week ({weekRange(crm.thisWeekStart)})</span>
        <span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-slate-500" />Last week ({weekRange(crm.lastWeekStart)})</span>
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-amber-300" />Weekday average ({crm.weeksInAverage} complete weeks)</span>
      </div>
      <svg viewBox={`0 0 ${W} 300`} className="mt-3 w-full" role="img" aria-labelledby="crm-chart-title crm-chart-desc">
        <title id="crm-chart-title">CRM creations by day, this week vs last week</title>
        <desc id="crm-chart-desc">{desc}</desc>
        {[0, 1, 2, 3, 4].map((step) => { const v = chartMax * step / 4; return <g key={step}><line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 12} y={y(v) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{n1(v)}</text></g>; })}
        {crm.days.map((d, i) => {
          const cx = left + slot * i + slot / 2;
          const isHover = hovered === i;
          return (
            <g key={d.label} tabIndex={0} role="img" aria-label={`${d.label}: this week ${d.thisWeek ?? "not yet"}, last week ${d.lastWeek}, average ${n1(d.avg)}`} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} className="outline-none">
              <title>{`${d.label} · This week ${d.thisWeek ?? "not yet"} · Last week ${d.lastWeek} · Avg ${n1(d.avg)}`}</title>
              <rect x={cx - slot / 2 + 4} y={top} width={slot - 8} height={base - top} fill={isHover ? "#ffffff" : "transparent"} opacity={isHover ? 0.04 : 1} rx="6" />
              <rect x={cx - barW - 2} y={y(d.lastWeek)} width={barW} height={base - y(d.lastWeek)} rx="3" fill="#64748b" opacity={isHover ? 1 : 0.8} />
              {d.thisWeek !== null && <rect x={cx + 2} y={y(d.thisWeek)} width={barW} height={base - y(d.thisWeek)} rx="3" fill="#5eead4" opacity={isHover ? 1 : 0.92} />}
              {d.thisWeek === null && <rect x={cx + 2} y={base - 2} width={barW} height="2" rx="1" fill="#334155" />}
              <text x={cx - barW / 2 - 2} y={y(d.lastWeek) - 5} textAnchor="middle" fill="#94a3b8" fontSize="11">{d.lastWeek}</text>
              {d.thisWeek !== null && <text x={cx + barW / 2 + 2} y={y(d.thisWeek) - 5} textAnchor="middle" fill="#99f6e4" fontSize="11" fontWeight="600">{d.thisWeek}</text>}
              <text x={cx} y="282" textAnchor="middle" fill={i === todayIdx ? "#5eead4" : "#94a3b8"} fontSize="12" fontWeight={i === todayIdx ? 700 : 400}>{d.label}{i === todayIdx ? " · today" : ""}</text>
            </g>
          );
        })}
        <polyline fill="none" stroke="#fcd34d" strokeWidth="2" strokeDasharray="5 4" points={crm.days.map((d, i) => `${left + slot * i + slot / 2},${y(d.avg)}`).join(" ")} />
        {crm.days.map((d, i) => <circle key={d.label} cx={left + slot * i + slot / 2} cy={y(d.avg)} r="3.5" fill="#fcd34d" />)}
      </svg>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]">
        <span className="text-slate-400">{active.label} {shortDate(active.thisDate)} vs {shortDate(active.lastDate)}</span>
        <span><span className="text-teal-200">This week {active.thisWeek ?? "—"}</span><span className="mx-2 text-slate-600">/</span><span className="text-slate-300">Last week {active.lastWeek}</span><span className="mx-2 text-slate-600">/</span><span className="text-amber-200">Avg {n1(active.avg)}</span></span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg bg-black/20 p-3"><p className="text-[11px] text-slate-400">This week so far ({crm.daysElapsed} of 7 days)</p><p className="mt-1 text-2xl font-semibold text-teal-200">{crm.thisWeekToDate}</p><p className="mt-1 text-[11px]"><Delta value={crm.thisWeekToDate} avg={crm.avgThroughToday} suffix={`vs avg for these days (${n1(crm.avgThroughToday)})`} /></p></div>
        <div className="rounded-lg bg-black/20 p-3"><p className="text-[11px] text-slate-400">Last week ({weekRange(crm.lastWeekStart)})</p><p className="mt-1 text-2xl font-semibold">{crm.lastWeekTotal}</p><p className="mt-1 text-[11px]"><Delta value={crm.lastWeekTotal} avg={crm.avgWeek} suffix={`vs weekly avg (${n1(crm.avgWeek)})`} /></p></div>
        <div className="rounded-lg bg-black/20 p-3"><p className="text-[11px] text-slate-400">Weekly average</p><p className="mt-1 text-2xl font-semibold text-amber-200">{n1(crm.avgWeek)}</p><p className="mt-1 text-[11px] text-slate-500">{crm.weeksInAverage} complete weeks, {shortDate(crm.averageStart)}–{shortDate(crm.averageEnd)}</p></div>
      </div>
      <p className="mt-3 text-[10px] leading-5 text-slate-500">CRM jobs created by Central-time day, spam and storm-alert prospects excluded (the same basis as the leads KPI); not deduplicated leads. The table on the left is the raw Dec 7 extraction. Hover or focus a day to inspect. The average for a weekday is its mean across the complete Mon–Sun weeks above.</p>
    </div>
  );
}

export type TrendSeries = {
  id: "leads" | "booked";
  label: string;
  unit: string;
  kind: "count" | "percent";
  caveat: string;
};

/**
 * KPI id → verified weekly series. Anything missing here renders a compact "not measurable yet" note.
 * To plug in Sales Metrics Manager's exact SQL: change COHORT_SQL in /api/inbound-sales/weekly/route.ts and add
 * the new series id here and in WeekCohort (src/lib/inbound-sales-weekly.ts). Nothing else on the page changes.
 */
export const TREND_SERIES: Record<string, TrendSeries> = {
  leads: { id: "leads", label: "Created CRM jobs (spam and storm-alert prospects excluded)", unit: "jobs per week", kind: "count", caveat: "Proxy for Total inbound leads: jobs created that week from metrics.v_sales_funnel_jobs. Not deduplicated; source/identity rules still need approval." },
  booked: { id: "booked", label: "Share of the week's created jobs that reached a scheduled-appointment status (strict)", unit: "% of created jobs", kind: "percent", caveat: "Booked rate, strict definition (Jack, Dec 11): cohort of jobs created that week whose stage history moved into a strict scheduled-appointment status (appt_set_strict in metrics.v_sales_funnel_jobs). Appointment-type tasks alone do not count. Recent weeks keep rising as appointments get booked, so the current week is understated." },
};

const value = (w: WeekCohort, s: TrendSeries) => (s.kind === "count" ? w.leads : w.leads > 0 ? w.booked / w.leads * 100 : 0);
export function seriesAverage(data: InboundWeeklyResponse, s: TrendSeries): number | null {
  return s.id === "leads" ? data.cohorts.avg.leads : data.cohorts.avg.bookedRate;
}
export function seriesLastWeek(data: InboundWeeklyResponse, s: TrendSeries): { weekStart: string; value: number } | null {
  const done = data.cohorts.weeks.filter((w) => w.complete);
  const w = done[done.length - 1];
  return w ? { weekStart: w.weekStart, value: value(w, s) } : null;
}
export const formatSeriesValue = (v: number, s: TrendSeries) => (s.kind === "percent" ? `${v.toFixed(1)}%` : n1(v));

/** Weekly stats trend for the selected KPI: the 13 average weeks plus this week, vs the weekly average. */
export function TrendChart({ state, metricId, metricTitle, needs }: { state: WeeklyState; metricId: string; metricTitle: string; needs: string }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const series = TREND_SERIES[metricId];
  if (!series) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.025] p-4 text-xs leading-5 text-slate-400">
        <CircleHelp className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden="true" />
        <div><p className="font-medium text-slate-200">{metricTitle}: no verified weekly series yet</p><p className="mt-1">Needs: {needs}. Shown as — on the scorecard, never as 0. Once the audited query is in, it appears here as a weekly bar chart against the weekly average.</p>{metricId === "close" && <p className="mt-2 text-teal-200">40% target · reference only (held-appointment basis)</p>}</div>
      </div>
    );
  }
  if (state.status === "loading") return <Skeleton label="Loading weekly trend…" />;
  if (state.status === "error") return <Skeleton label="Could not load the weekly trend. Refresh to retry." />;
  const data = state.data;
  const weeks = data.cohorts.weeks;
  const avg = seriesAverage(data, series) ?? 0;
  const values = weeks.map((w) => value(w, series));
  const chartMax = Math.max(series.kind === "percent" ? 10 : 4, ...values, avg) * 1.15;
  const W = 980, left = 44, right = 960, top = 24, base = 240;
  const slot = (right - left) / weeks.length;
  const y = (v: number) => base - v / chartMax * (base - top);
  const idx = hovered ?? weeks.length - 1;
  const a = weeks[idx];
  const fmt = (v: number) => formatSeriesValue(v, series);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
        <span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-teal-300/80" />Complete week</span>
        <span className="flex items-center gap-2"><span className="size-2 rounded-sm border border-dashed border-teal-300 bg-teal-300/20" />Week in progress</span>
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-amber-300" />Weekly average ({data.cohorts.weeksInAverage} complete weeks): {fmt(avg)}</span>
      </div>
      <svg viewBox={`0 0 ${W} 280`} className="mt-3 w-full" role="img" aria-label={`${metricTitle} by week, last 13 complete weeks plus this week, against the weekly average of ${fmt(avg)}`}>
        {[0, 1, 2, 3, 4].map((step) => { const v = chartMax * step / 4; return <g key={step}><line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 12} y={y(v) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{series.kind === "percent" ? `${Math.round(v)}%` : n1(v)}</text></g>; })}
        {weeks.map((w, i) => {
          const v = values[i];
          const x = left + slot * i + slot * 0.2;
          const bw = slot * 0.6;
          return (
            <g key={w.weekStart} tabIndex={0} role="img" aria-label={`Week of ${weekRange(w.weekStart)}: ${fmt(v)}${w.complete ? "" : " (in progress)"}`} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} className="outline-none">
              <title>{`${weekRange(w.weekStart)}: ${fmt(v)}${w.complete ? "" : " (week in progress)"}`}</title>
              <rect x={x - 4} y={top} width={bw + 8} height={base - top} fill="transparent" />
              <rect x={x} y={y(v)} width={bw} height={Math.max(base - y(v), 1)} rx="3" fill="#5eead4" fillOpacity={w.complete ? (i === idx ? 1 : 0.8) : 0.25} stroke={w.complete ? "none" : "#5eead4"} strokeDasharray={w.complete ? undefined : "4 3"} />
              <text x={x + bw / 2} y={y(v) - 5} textAnchor="middle" fill="#99f6e4" fontSize="11">{fmt(v)}</text>
              <text x={x + bw / 2} y="262" textAnchor="middle" fill="#94a3b8" fontSize="11">{shortDate(w.weekStart)}</text>
            </g>
          );
        })}
        <line x1={left} x2={right} y1={y(avg)} y2={y(avg)} stroke="#fcd34d" strokeWidth="2" strokeDasharray="5 4" />
      </svg>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]">
        <span className="text-slate-400">Week of {weekRange(a.weekStart)}{a.complete ? "" : " · in progress"}</span>
        <span className="text-teal-200">{fmt(values[idx])} <span className="ml-2"><Delta value={values[idx]} avg={avg} points={series.kind === "percent"} /></span></span>
      </div>
      <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-slate-400"><TrendingUp className="mt-0.5 size-3.5 shrink-0 text-teal-300" aria-hidden="true" /><span><strong className="font-medium text-slate-300">{series.label}.</strong> {series.caveat} Rates are recalculated from counts, never averaged across weeks.</span></p>
    </div>
  );
}

/** Lead sources for the selected week (This week default, Last week one click away); only sources with leads. */
export function SourceMix({ state }: { state: WeeklyState }) {
  const [week, setWeek] = useState<"thisWeek" | "lastWeek">("thisWeek");
  if (state.status !== "ready") return <p className="text-xs text-slate-500">{state.status === "loading" ? "Loading lead sources…" : "Could not load lead sources."}</p>;
  const rows = state.data.sources[week];
  const total = rows.reduce((n, row) => n + row.count, 0);
  const max = Math.max(...rows.map((row) => row.count), 1);
  const range = week === "thisWeek" ? `${weekRange(state.data.crm.thisWeekStart)} (so far)` : weekRange(state.data.crm.lastWeekStart);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#121b27] p-1" role="group" aria-label="Source week">
          {([["thisWeek", "This week"], ["lastWeek", "Last week"]] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setWeek(key)} aria-pressed={week === key} className={`rounded-lg px-4 py-1.5 text-xs transition-colors ${week === key ? "bg-teal-300 text-[#082326]" : "text-slate-400 hover:bg-white/10 hover:text-white"}`}>{label}</button>
          ))}
        </div>
        <span className="text-[11px] text-slate-400">{range} · {total} lead{total === 1 ? "" : "s"}</span>
      </div>
      {rows.length === 0 ? <p className="text-xs text-slate-500">No leads yet this week.</p> : (
        <div className="grid gap-x-8 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <div key={row.label}>
              <div className="mb-1.5 flex justify-between gap-3 text-[11px]"><span className="text-slate-300">{row.label}</span><span className="font-mono text-slate-200">{row.count}</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className={`h-full rounded-full ${row.label === "Unknown" ? "bg-amber-200/65" : "bg-teal-300/55"}`} style={{ width: `${row.count / max * 100}%` }} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
