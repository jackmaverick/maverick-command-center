"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { updatedLabel } from "@/lib/format-updated";
import { addDays, pctVsAvg, WEEKDAY_LABELS, type InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";

export type WeeklyState = { status: "loading" } | { status: "error" } | { status: "ready"; data: InboundWeeklyResponse };

export function useWeeklyData(): WeeklyState {
  const [state, setState] = useState<WeeklyState>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    // the API sends private, max-age=300 and caches server-side for 5 minutes, so the browser default is right here
    fetch("/api/inbound-sales/weekly")
      .then((res) => (res.ok ? (res.json() as Promise<InboundWeeklyResponse>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch(() => !cancelled && setState({ status: "error" }));
    return () => { cancelled = true; };
  }, []);
  return state;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
export const weekdayDateLabel = (day: string) => `${WEEKDAY_LABELS[(new Date(Date.parse(`${day}T00:00:00Z`)).getUTCDay() + 6) % 7]} ${shortDate(day)}`;

export function UpdatedLine({ at, stale, className = "mt-2 text-xs text-slate-500" }: { at?: string; stale?: boolean; className?: string }) {
  if (!at) return null;
  return <p className={className}>{updatedLabel(at, Boolean(stale))}</p>;
}

export function RefreshButton({ onClick, refreshing = false }: { onClick: () => void; refreshing?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={refreshing} aria-busy={refreshing || undefined} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10 disabled:cursor-wait disabled:opacity-70">
      {refreshing ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
      Refresh
    </button>
  );
}
export const weekRange = (weekStart: string) => `${shortDate(weekStart)}–${shortDate(addDays(weekStart, 6))}`;
export const n1 = (value: number) => (Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1));

export function Delta({ value, avg, suffix = "vs avg", points = false, lowerIsBetter = false }: { value: number; avg: number; suffix?: string; points?: boolean; lowerIsBetter?: boolean }) {
  const good = (d: number) => (lowerIsBetter ? d < 0 : d > 0);
  const bad = (d: number) => (lowerIsBetter ? d > 0 : d < 0);
  if (points) {
    const diff = Math.round(value - avg);
    const tone = good(diff) ? "text-emerald-300" : bad(diff) ? "text-rose-300" : "text-slate-400";
    return <span className={tone}>{diff > 0 ? "+" : ""}{diff} pts {suffix}</span>;
  }
  const pct = pctVsAvg(value, avg);
  if (pct === null) return <span className="text-slate-500">— {suffix}</span>;
  const rounded = Math.round(pct);
  const tone = good(rounded) ? "text-emerald-300" : bad(rounded) ? "text-rose-300" : "text-slate-400";
  return <span className={tone}>{rounded > 0 ? "+" : ""}{rounded}% {suffix}</span>;
}

export function Skeleton({ label }: { label: string }) {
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
      <p className="mt-3 text-[10px] leading-5 text-slate-500">CRM jobs created by Central-time day, with spam, test, duplicate, out-of-area, admin and storm-alert jobs excluded (the same basis as the leads KPI); not deduplicated leads. Hover or focus a day to inspect. The average for a weekday is its mean across the complete Mon–Sun weeks above.</p>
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
