"use client";

import { useEffect, useState } from "react";
import { Delta, n1, shortDate } from "@/app/inbound-sales/weekly-views";
import { addDays } from "@/lib/inbound-sales-weekly";
import type { InboundMonthlyResponse, MetricId, MonthlyMetric, MonthlySource, RateBucket } from "@/lib/inbound-sales-monthly";

export type MonthlyState = { status: "loading" } | { status: "error" } | { status: "ready"; data: InboundMonthlyResponse };

export function useMonthlyData(): MonthlyState {
  const [state, setState] = useState<MonthlyState>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    fetch("/api/inbound-sales/monthly", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<InboundMonthlyResponse>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => { cancelled = true; };
  }, []);
  return state;
}

const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (monthStart: string) => `${MONTHS_LONG[Number(monthStart.slice(5, 7)) - 1]} ${monthStart.slice(0, 4)}`;
export const monthShort = (monthStart: string) => MONTHS_SHORT[Number(monthStart.slice(5, 7)) - 1];
export const pct1 = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`);

export const METRIC_LABELS: Record<MetricId, string> = {
  leads: "Total inbound leads",
  booked: "Strict booked jobs",
  lizTotalCalls: "Liz · total calls",
  lizOutbound: "Liz · outbound calls",
  lizOutboundConversations: "Liz · outbound with a conversation",
  lizInboundAnswered: "Liz · inbound answered",
};

function Skeleton({ label }: { label: string }) {
  return <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-slate-500" role="status">{label}</div>;
}

/** Which benchmark a metric is paced against, in words. */
export function benchmarkLabel(m: MonthlyMetric): string {
  if (m.benchmarkKind === "goal") return `goal ${n1(m.goal ?? 0)}`;
  if (m.benchmarkKind === "trailing-average") return `trailing ${m.trailingMonthsUsed}-month avg ${n1(m.trailingAvg ?? 0)}`;
  return "no benchmark yet";
}

export function TargetStatus({ state }: { state: MonthlyState }) {
  if (state.status !== "ready") return null;
  const { windows, goalsSet } = state.data;
  const first = monthShort(windows.trailingStarts[0]);
  const last = monthShort(windows.lastStart);
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <span className={`rounded-full border px-3 py-1 ${goalsSet ? "border-teal-300/30 bg-teal-300/5 text-teal-200" : "border-amber-200/20 bg-amber-200/5 text-amber-200"}`}>
        {goalsSet ? "Monthly goals set for some metrics · others pace against the trailing average" : "No monthly goals set yet"}
      </span>
      <span className="text-slate-400">Pacing against the trailing {windows.trailingStarts.length} complete months ({first}–{last}) · Central time. The 40% close ratio target is reference only.</span>
    </div>
  );
}

/** Month-to-date vs pace card for a count metric. */
export function CountKpi({ metricId, state }: { metricId: MetricId; state: MonthlyState }) {
  if (state.status !== "ready") return <p className="mt-5 text-[11px] text-slate-500">{state.status === "loading" ? "Loading monthly data" : "Could not load monthly data"}</p>;
  const { windows } = state.data;
  const m = state.data.metrics[metricId];
  return (
    <>
      <div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white">{n1(m.mtd)}</span><span className="pb-1 text-[11px] text-slate-400">month to date · day {windows.daysElapsed} of {windows.thisDays}</span></div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
        <div><p className="text-slate-500">Projected</p><p className="font-mono text-base text-teal-200">{n1(m.projected)}</p></div>
        <div><p className="text-slate-500">Last month</p><p className="font-mono text-base text-slate-200">{m.lastMonth === null ? "—" : n1(m.lastMonth)}</p></div>
        <div><p className="text-slate-500">3-mo avg</p><p className="font-mono text-base text-amber-200">{m.trailingAvg === null ? "—" : n1(m.trailingAvg)}</p></div>
      </div>
      <p className="mt-3 text-[11px]">{m.pctVsPace === null ? <span className="text-slate-500">— vs pace</span> : <Delta value={m.mtd} avg={m.benchmarkToDate ?? 0} suffix={`vs pace (${benchmarkLabel(m)})`} />}</p>
    </>
  );
}

export function RateKpi({ state }: { state: MonthlyState }) {
  if (state.status !== "ready") return <p className="mt-5 text-[11px] text-slate-500">{state.status === "loading" ? "Loading monthly data" : "Could not load monthly data"}</p>;
  const { bookedRate: b, windows } = state.data;
  const cell = (label: string, bucket: RateBucket) => <div><p className="text-slate-500">{label}</p><p className="font-mono text-base text-slate-200">{pct1(bucket.rate)}</p><p className="text-[10px] text-slate-600">{bucket.booked} of {bucket.leads}</p></div>;
  return (
    <>
      <div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white">{pct1(b.mtd.rate)}</span><span className="pb-1 text-[11px] text-slate-400">month to date · {b.mtd.booked} of {b.mtd.leads} jobs · day {windows.daysElapsed} of {windows.thisDays}</span></div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-[11px]">
        {cell(`Last month (${monthShort(windows.lastStart)})`, b.lastMonth)}
        <div><p className="text-slate-500">3-mo avg</p><p className="font-mono text-base text-amber-200">{pct1(b.trailingAvg.rate)}</p><p className="text-[10px] text-slate-600">{b.trailingAvg.booked} of {b.trailingAvg.leads}</p></div>
      </div>
      <p className="mt-3 text-[11px]">{b.ptsVsTrailing === null ? <span className="text-slate-500">— vs 3-month rate</span> : <Delta value={b.mtd.rate ?? 0} avg={b.trailingAvg.rate ?? 0} points suffix="vs 3-month rate" />}</p>
      <p className="mt-2 text-[10px] leading-4 text-slate-500">Strict: jobs created in the month that reached a scheduled-appointment status. Rates come from counts. The current month is understated while appointments are still being booked.</p>
    </>
  );
}

const CALL_ROWS: { id: MetricId; label: string; note: string }[] = [
  { id: "lizTotalCalls", label: "Total calls", note: "outbound + inbound answered" },
  { id: "lizOutbound", label: "Outbound calls", note: "calls Liz placed" },
  { id: "lizOutboundConversations", label: "Outbound calls with a conversation", note: "customer spoke 15+ words or 2+ turns; never a voicemail" },
  { id: "lizInboundAnswered", label: "Inbound calls answered", note: "answered by Liz, voicemails excluded" },
];

export function LizMonthlyCalls({ state }: { state: MonthlyState }) {
  const data = state.status === "ready" ? state.data : null;
  return (
    <section aria-labelledby="liz-month-heading" className="rounded-2xl border border-teal-300/30 bg-[#112731] p-6">
      <p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Liz · sales calls · live</p>
      <h2 id="liz-month-heading" className="mt-2 text-xl font-semibold">Customer-facing calls · month to date</h2>
      <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-300">Calls Liz placed or answered on her own Quo line and Maverick Main with homeowners, realtors and insurance agents. The production side is excluded: every Maverick Quo number, Maverick team members, and all subcontractors and suppliers (pulled live from JobNimbus and Quo contacts). Same rules as the Weekly / Daily tab.</p>
      {state.status === "loading" && <p className="mt-5 text-xs text-slate-500" role="status">Loading Liz&apos;s calls…</p>}
      {state.status === "error" && <p className="mt-5 text-xs text-slate-500">Could not load Liz&apos;s calls. Refresh to retry.</p>}
      {data && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead><tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2 font-medium">Measure</th><th className="py-2 text-right font-medium">{monthLabel(data.windows.thisStart)} MTD</th><th className="py-2 text-right font-medium">Projected month-end</th><th className="py-2 text-right font-medium">Last month ({monthShort(data.windows.lastStart)})</th><th className="py-2 text-right font-medium">Pace</th></tr></thead>
            <tbody>
              {CALL_ROWS.map((row) => {
                const m = data.metrics[row.id];
                return (
                  <tr key={row.id} className="border-b border-white/[0.06]">
                    <td className="py-2.5"><span className="text-slate-200">{row.label}</span><span className="block text-[10px] text-slate-500">{row.note}</span></td>
                    <td className="py-2.5 text-right font-mono text-base text-teal-200">{m.mtd}</td>
                    <td className="py-2.5 text-right font-mono text-base text-slate-200">{n1(m.projected)}</td>
                    <td className="py-2.5 text-right font-mono text-base">{m.lastMonth === null ? "—" : m.lastMonth}{m.lastMonthPartial ? <span className="block text-[10px] font-sans text-slate-500">partial · from {shortDate(data.lizStartDay)}</span> : null}</td>
                    <td className="py-2.5 text-right text-[10px]">{m.benchmarkKind === "none" ? <span className="text-slate-500">— no full prior month yet</span> : <Delta value={m.mtd} avg={m.benchmarkToDate ?? 0} suffix={`vs ${m.benchmarkKind === "goal" ? "goal pace" : "trailing avg"}`} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] leading-4 text-slate-500">Liz started {shortDate(data.lizStartDay)}, so last month is partial and there is no full prior month for an average yet. Projected month-end is linear: month to date ÷ days elapsed × days in the month. Calls with no transcript yet count as calls but not as conversations.</p>
        </div>
      )}
    </section>
  );
}

type ChartMode = "cumulative" | "daily";

/** Pace by day of month (Central): this month vs last month vs the trailing average, cumulative or daily. */
export function PaceChart({ state, metricId, mode }: { state: MonthlyState; metricId: MetricId; mode: ChartMode }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (state.status === "loading") return <Skeleton label="Loading the month's pace…" />;
  if (state.status === "error") return <Skeleton label="Could not load the pace chart. Refresh to retry." />;
  const { windows, metrics } = state.data;
  const m = metrics[metricId];
  const series = mode === "cumulative" ? m.cumulative : m.daily;
  const days = Math.max(windows.thisDays, windows.lastDays);
  const goalLine = mode === "cumulative" && m.goal !== null ? Array.from({ length: days }, (_, i) => (m.goal as number) * Math.min(i + 1, windows.thisDays) / windows.thisDays) : null;
  const paceLine = mode === "cumulative" ? m.cumulative.projected : null;
  const all = [...(series.thisMonth.filter((v) => v !== null) as number[]), ...series.lastMonth, ...series.avg.slice(0, days), ...(paceLine?.filter((v) => v !== null) as number[] ?? []), ...(goalLine ?? [])];
  const chartMax = Math.max(4, Math.ceil(Math.max(...all) / 4) * 4 || 4);
  const W = 980, left = 44, right = 960, top = 20, base = 250;
  const slot = (right - left) / days;
  const x = (i: number) => left + slot * i + slot / 2;
  const y = (v: number) => base - (v / chartMax) * (base - top);
  const line = (vals: (number | null)[], count = days) => vals.slice(0, count).map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
  const todayIdx = windows.daysElapsed - 1;
  const idx = Math.min(hovered ?? todayIdx, days - 1);
  const dayDate = (start: string, i: number) => shortDate(addDays(start, i));
  const readout = (v: number | null | undefined) => (v === null || v === undefined ? "—" : n1(v));
  const label = METRIC_LABELS[metricId];
  const desc = `${label} by day of month, ${mode}. This month through day ${windows.daysElapsed}: ${readout(series.thisMonth[todayIdx])}. Last month: ${readout(series.lastMonth[todayIdx])}. Trailing average: ${readout(series.avg[todayIdx])}.`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-teal-300" />This month ({monthLabel(windows.thisStart)})</span>
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-slate-500" />Last month ({monthLabel(windows.lastStart)})</span>
        {m.trailingMonthsUsed > 0 && <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-amber-300" />Trailing {m.trailingMonthsUsed}-month avg</span>}
        {paceLine && <span className="flex items-center gap-2"><span className="h-0.5 w-4 border-t-2 border-dashed border-teal-300/70" />Projected month-end pace</span>}
        {goalLine && <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-fuchsia-300" />Goal pace</span>}
      </div>
      <svg viewBox={`0 0 ${W} 290`} className="mt-3 w-full" role="img" aria-label={desc}>
        <title>{`${label} by day of month, ${mode}`}</title>
        <desc>{desc}</desc>
        {[0, 1, 2, 3, 4].map((step) => { const v = (chartMax * step) / 4; return <g key={step}><line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 12} y={y(v) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{n1(v)}</text></g>; })}
        {Array.from({ length: days }, (_, i) => (i === 0 || (i + 1) % 5 === 0 ? <text key={i} x={x(i)} y="272" textAnchor="middle" fill={i === todayIdx ? "#5eead4" : "#94a3b8"} fontSize="12" fontWeight={i === todayIdx ? 700 : 400}>{i + 1}</text> : null))}
        {mode === "daily" && series.thisMonth.map((v, i) => (v === null ? null : <rect key={i} x={x(i) - Math.min(slot * 0.32, 9)} y={y(v)} width={Math.min(slot * 0.64, 18)} height={Math.max(base - y(v), 0)} rx="2" fill="#5eead4" opacity={hovered === i ? 1 : 0.85} />))}
        <polyline fill="none" stroke="#64748b" strokeWidth="2" points={line(series.lastMonth, windows.lastDays)} />
        {m.trailingMonthsUsed > 0 && <polyline fill="none" stroke="#fcd34d" strokeWidth="2" strokeDasharray="5 4" points={line(series.avg)} />}
        {goalLine && <polyline fill="none" stroke="#f0abfc" strokeWidth="2" points={line(goalLine)} />}
        {paceLine && <polyline fill="none" stroke="#5eead4" strokeOpacity="0.7" strokeWidth="2" strokeDasharray="2 5" points={line(paceLine, windows.thisDays)} />}
        {mode === "cumulative" && <polyline fill="none" stroke="#5eead4" strokeWidth="2.5" points={line(series.thisMonth, windows.thisDays)} />}
        {mode === "cumulative" && <circle cx={x(todayIdx)} cy={y(m.mtd)} r="4" fill="#5eead4" />}
        {Array.from({ length: days }, (_, i) => (
          <rect key={`hit-${i}`} x={left + slot * i} y={top} width={slot} height={base - top} fill={hovered === i ? "#ffffff" : "transparent"} opacity={hovered === i ? 0.05 : 1} tabIndex={0} aria-label={`Day ${i + 1}: this month ${readout(series.thisMonth[i])}, last month ${readout(series.lastMonth[i])}, average ${readout(series.avg[i])}`} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} className="outline-none" />
        ))}
      </svg>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]">
        <span className="text-slate-400">Day {idx + 1}{idx === todayIdx ? " · today" : ""} · {dayDate(windows.thisStart, idx)} vs {idx < windows.lastDays ? dayDate(windows.lastStart, idx) : "—"}</span>
        <span><span className="text-teal-200">This month {readout(series.thisMonth[idx])}</span><span className="mx-2 text-slate-600">/</span><span className="text-slate-300">Last month {idx < windows.lastDays ? readout(series.lastMonth[idx]) : "—"}</span><span className="mx-2 text-slate-600">/</span><span className="text-amber-200">Avg {m.trailingMonthsUsed > 0 ? readout(series.avg[idx]) : "—"}</span></span>
      </div>
      <p className="mt-3 text-[10px] leading-5 text-slate-500">{metricId === "leads" || metricId === "booked" ? "CRM jobs created by Central-time day, spam and storm-alert prospects excluded; not deduplicated leads. Strict booked jobs are counted on the day the job was created." : "Liz's customer-facing calls by Central-time day."} {mode === "cumulative" ? "The dashed teal line extends this month's average daily rate to month-end." : "Bars are this month; lines are last month and the trailing average for that day of the month."}</p>
    </div>
  );
}

/** Lead sources for one month: This month / Last month toggle, sources with a count above 0 only. */
export function MonthlySourceMix({ state, which }: { state: MonthlyState; which: "thisMonth" | "lastMonth" }) {
  if (state.status !== "ready") return <p className="text-xs text-slate-500">{state.status === "loading" ? "Loading source mix…" : "Could not load the source mix."}</p>;
  const rows: MonthlySource[] = state.data.sources[which];
  if (rows.length === 0) return <p className="text-xs text-slate-500">No leads with a source yet this month.</p>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  const total = rows.reduce((a, r) => a + r.count, 0);
  return (
    <div className="grid gap-x-8 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="mb-1.5 flex justify-between gap-3 text-[11px]"><span className="text-slate-300">{row.label}</span><span className="font-mono text-slate-200">{row.count}<span className="ml-2 text-slate-500">{Math.round((row.count / total) * 100)}%</span></span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className={`h-full rounded-full ${row.label === "Unknown" ? "bg-amber-200/65" : "bg-teal-300/55"}`} style={{ width: `${(row.count / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
