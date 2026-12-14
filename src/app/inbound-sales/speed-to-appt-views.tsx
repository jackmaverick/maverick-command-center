"use client";

import { useState } from "react";
import { Info, TrendingUp } from "lucide-react";
import {
  fmtApptPct, formatHoursToBook, SPEED_TO_APPT_CAVEATS, SPEED_TO_APPT_TOOLTIP, weekToDate24h,
  type ApptTrendWeek, type ApptWeek, type SpeedToAppt,
} from "@/lib/inbound-sales-speed-to-appt";
import { Skeleton, n1, shortDate, weekRange, type WeeklyState } from "./weekly-views";

const daysText = (v: number | null) => (v === null ? "n/a" : n1(v) + " days");
const avgText = (v: number | null) => (v === null ? "n/a" : n1(v) + " h");

/** The "Speed to appointment" tile: last complete week as the headline, this week so far from the _aged columns. */
export function SpeedToApptTileBody({ state }: { state: WeeklyState }) {
  if (state.status !== "ready") return <><div className="mt-5"><span className="text-4xl font-light leading-none text-slate-500">…</span></div><p className="mt-4 text-[11px] text-slate-500">{state.status === "loading" ? "Loading weekly data" : "Could not load weekly data"}</p></>;
  const s = state.data.speedToAppt;
  const team = s.lastWeek?.team ?? null;
  const liz = s.lastWeek?.liz ?? null;
  const wtd = weekToDate24h(s.thisWeek?.team ?? null);
  if (!team) return <p className="mt-4 text-xs text-slate-500">No complete week yet.</p>;
  return (
    <div className="mt-4">
      <div className="flex items-end gap-3">
        <span className="whitespace-nowrap text-4xl font-light leading-none text-white">{formatHoursToBook(team.medianHours)}</span>
        <span className="pb-0.5 text-[11px] text-slate-400">median · last week · {weekRange(team.weekStart)}</span>
        <span className="ml-auto pb-0.5 text-slate-500" title={SPEED_TO_APPT_TOOLTIP} aria-label={SPEED_TO_APPT_TOOLTIP}><Info className="size-3.5" aria-hidden="true" /></span>
      </div>
      <p className="mt-2 text-[11px] text-slate-300"><span className="font-mono text-teal-200">{fmtApptPct(team.pctWithin24h)}</span> booked within 24h <span className="text-slate-500">(N={team.leads} leads, {team.booked} booked)</span></p>
      <p className="mt-1 text-[10px] text-slate-400">1h {fmtApptPct(team.pctWithin1h)} / 48h {fmtApptPct(team.pctWithin48h)} · avg {avgText(team.avgHours)}</p>
      {liz ? <p className="mt-1 text-[10px] text-slate-400">Liz: median {formatHoursToBook(liz.medianHours)}, {liz.booked} of {liz.leads} leads booked by Liz</p> : null}
      <p className="mt-1 text-[10px] text-slate-400">Lead to appointment date: median {daysText(team.medianDaysToAppt)} (N={team.apptsWithStart})</p>
      <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-slate-500">This week so far: <span className="text-slate-300">{wtd.text}</span> <span className="text-slate-500">(N={wtd.n} lead{wtd.n === 1 ? "" : "s"} 24h old)</span>{wtd.smallSample ? <span className="ml-1.5 rounded-full border border-amber-200/30 bg-amber-200/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-amber-100">small sample</span> : null}</p>
      <p className="mt-2 text-[10px] leading-4 text-slate-500">Clock hours from lead created to first appointment task created; percent is of all new leads. Not business hours.</p>
    </div>
  );
}

// Log scale: the medians run from minutes to weeks, so a linear axis would flatten every normal week to the floor.
const FLOOR_H = 5 / 60;
const TICKS_H = [0.25, 1, 4, 24, 96, 384];
const tickLabel = (h: number) => (h < 1 ? Math.round(h * 60) + "m" : h < 24 ? h + "h" : h / 24 + "d");

/** Polyline segments that break at nulls, so a week with no bookings is a gap and never 0. */
export function lineSegments(points: ({ x: number; y: number } | null)[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let cur: { x: number; y: number }[] = [];
  for (const p of points) {
    if (p === null) { if (cur.length) out.push(cur); cur = []; continue; }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

type Window = "1h" | "24h" | "48h";
/** Week-in-progress bars use the _aged columns (leads at least that old) so young leads don't read as misses. */
function pctFor(w: ApptWeek | null, win: Window, current: boolean): number | null {
  if (!w) return null;
  if (current) return win === "1h" ? (w.leadsAged1h ? w.pctWithin1hAged : null) : win === "24h" ? (w.leadsAged24h ? w.pctWithin24hAged : null) : (w.leadsAged48h ? w.pctWithin48hAged : null);
  return win === "1h" ? w.pctWithin1h : win === "24h" ? w.pctWithin24h : w.pctWithin48h;
}

export function SpeedToApptTrend({ data }: { data: SpeedToAppt }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [win, setWin] = useState<Window>("24h");
  const weeks: ApptTrendWeek[] = data.trend;
  if (weeks.length === 0) return <p className="text-xs text-slate-500">No weekly data yet.</p>;
  const W = 980, left = 56, right = 960, top = 24, base = 220;
  const slot = (right - left) / weeks.length;
  const cx = (i: number) => left + slot * i + slot / 2;
  const lmin = Math.log(FLOOR_H), lmax = Math.log(TICKS_H[TICKS_H.length - 1]);
  const y = (h: number) => base - ((Math.log(Math.min(Math.max(h, FLOOR_H), TICKS_H[TICKS_H.length - 1])) - lmin) / (lmax - lmin)) * (base - top);
  const pt = (w: ApptWeek | null, i: number) => (w && w.medianHours !== null ? { x: cx(i), y: y(w.medianHours) } : null);
  const teamPts = weeks.map((w, i) => pt(w.team, i));
  const lizPts = weeks.map((w, i) => pt(w.liz, i));
  const path = (seg: { x: number; y: number }[]) => seg.map((p, k) => (k ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join(" ");
  const idx = hovered ?? (data.lastWeek ? weeks.findIndex((w) => w.weekStart === data.lastWeek!.weekStart) : weeks.length - 1);
  const a = weeks[Math.max(idx, 0)];
  const pcts = weeks.map((w) => pctFor(w.team, win, w.isCurrent));
  const B = 150, pTop = 16;
  const py = (v: number) => B - (v / 100) * (B - pTop);
  const hoverProps = (i: number) => ({ onMouseEnter: () => setHovered(i), onMouseLeave: () => setHovered(null), onFocus: () => setHovered(i), onBlur: () => setHovered(null), tabIndex: 0, className: "outline-none" });
  const label = (w: ApptTrendWeek) => (w.isCurrent ? shortDate(w.weekStart) + " · so far" : shortDate(w.weekStart));
  return (
    <div className="space-y-8">
      <div>
        <p className="mb-1 text-xs font-medium text-slate-200">Median time to book <span className="font-normal text-slate-500">· lead created to first appointment task, log scale</span></p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-teal-300" />Team</span>
          <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-amber-300" />Liz (her own bookings)</span>
          <span className="flex items-center gap-2"><span className="size-2 rounded-full border border-teal-300" />Week in progress (so far)</span>
          <span>No bookings = gap, not 0</span>
        </div>
        <svg viewBox={"0 0 " + W + " 270"} className="mt-3 w-full" role="img" aria-label={"Median time to book by week, last " + weeks.length + " weeks"}>
          {TICKS_H.map((h) => <g key={h}><line x1={left} x2={right} y1={y(h)} y2={y(h)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 10} y={y(h) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{tickLabel(h)}</text></g>)}
          {lineSegments(lizPts).map((seg, k) => seg.length > 1 ? <path key={"l" + k} d={path(seg)} fill="none" stroke="#fcd34d" strokeWidth="2" opacity="0.8" /> : null)}
          {lineSegments(teamPts).map((seg, k) => seg.length > 1 ? <path key={"t" + k} d={path(seg)} fill="none" stroke="#5eead4" strokeWidth="2.5" /> : null)}
          {weeks.map((w, i) => (
            <g key={w.weekStart} role="img" aria-label={"Week of " + weekRange(w.weekStart) + ": team median " + formatHoursToBook(w.team?.medianHours ?? null) + (w.isCurrent ? " (so far)" : "")} {...hoverProps(i)}>
              <title>{weekRange(w.weekStart) + ": team " + formatHoursToBook(w.team?.medianHours ?? null) + ", Liz " + formatHoursToBook(w.liz?.medianHours ?? null) + (w.isCurrent ? " (so far)" : "")}</title>
              <rect x={left + slot * i} y={top} width={slot} height={base - top} fill={i === idx ? "#ffffff08" : "transparent"} />
              {lizPts[i] && <circle cx={lizPts[i]!.x} cy={lizPts[i]!.y} r="3.5" fill={w.isCurrent ? "#0b1018" : "#fcd34d"} stroke="#fcd34d" strokeDasharray={w.isCurrent ? "2 2" : undefined} />}
              {teamPts[i] && <circle cx={teamPts[i]!.x} cy={teamPts[i]!.y} r="4.5" fill={w.isCurrent ? "#0b1018" : "#5eead4"} stroke="#5eead4" strokeDasharray={w.isCurrent ? "2 2" : undefined} />}
              {teamPts[i] && <text x={teamPts[i]!.x} y={teamPts[i]!.y - 9} textAnchor="middle" fill="#99f6e4" fontSize="10">{formatHoursToBook(w.team!.medianHours)}</text>}
              <text x={cx(i)} y="240" textAnchor="middle" fill="#94a3b8" fontSize="10">{label(w)}</text>
              <text x={cx(i)} y="256" textAnchor="middle" fill="#64748b" fontSize="9">{w.team ? "N=" + w.team.leads + " · " + w.team.booked + " booked" : ""}</text>
            </g>
          ))}
        </svg>
      </div>
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-slate-200">Leads booked within {win} <span className="font-normal text-slate-500">· team, % of all new leads that week</span></p>
          <div className="flex gap-1" role="group" aria-label="Booking window">
            {(["1h", "24h", "48h"] as Window[]).map((k) => <button key={k} type="button" aria-pressed={win === k} onClick={() => setWin(k)} className={"rounded-md border px-2 py-0.5 text-[10px] " + (win === k ? "border-teal-300/50 bg-teal-300/10 text-teal-100" : "border-white/10 text-slate-400 hover:border-white/25")}>{k}</button>)}
          </div>
        </div>
        <svg viewBox={"0 0 " + W + " 180"} className="mt-2 w-full" role="img" aria-label={"Percent of leads booked within " + win + " by week"}>
          {[0, 25, 50, 75, 100].map((v) => <g key={v}><line x1={left} x2={right} y1={py(v)} y2={py(v)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 10} y={py(v) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{v}%</text></g>)}
          {weeks.map((w, i) => {
            const v = pcts[i];
            const x = left + slot * i + slot * 0.2, bw = slot * 0.6;
            return (
              <g key={w.weekStart} role="img" aria-label={"Week of " + weekRange(w.weekStart) + ": " + fmtApptPct(v) + (w.isCurrent ? " (so far)" : "")} {...hoverProps(i)}>
                <title>{weekRange(w.weekStart) + ": " + fmtApptPct(v) + (w.isCurrent ? " (so far, leads at least " + win + " old)" : "")}</title>
                <rect x={left + slot * i} y={pTop} width={slot} height={B - pTop} fill={i === idx ? "#ffffff08" : "transparent"} />
                {v === null ? <rect x={x} y={B - 2} width={bw} height="2" fill="#334155" /> : <rect x={x} y={py(v)} width={bw} height={Math.max(B - py(v), 1)} rx="3" fill="#5eead4" fillOpacity={w.isCurrent ? 0.15 : 0.85} stroke={w.isCurrent ? "#5eead4" : "none"} strokeDasharray={w.isCurrent ? "4 3" : undefined} />}
                {v !== null && <text x={x + bw / 2} y={py(v) - 5} textAnchor="middle" fill="#99f6e4" fontSize="10">{v.toFixed(1)}%</text>}
                <text x={x + bw / 2} y="170" textAnchor="middle" fill="#94a3b8" fontSize="10">{label(w)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]">
        <span className="text-slate-400">Week of {weekRange(a.weekStart)}{a.isCurrent ? " · so far" : ""}</span>
        <span className="text-slate-300">Team <span className="text-teal-200">{formatHoursToBook(a.team?.medianHours ?? null)}</span> · Liz <span className="text-amber-200">{formatHoursToBook(a.liz?.medianHours ?? null)}</span> · {a.team ? a.team.leads + " leads, " + a.team.booked + " booked" : "no leads"} · within {win} {fmtApptPct(pcts[Math.max(idx, 0)])} · lead to appt date {daysText(a.team?.medianDaysToAppt ?? null)}</span>
      </div>
      <div className="flex items-start gap-2 text-[11px] leading-5 text-slate-400">
        <TrendingUp className="mt-0.5 size-3.5 shrink-0 text-teal-300" aria-hidden="true" />
        <div><p>{SPEED_TO_APPT_TOOLTIP} The week in progress is drawn hollow; its percentages count only leads old enough for the window.</p><ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] text-slate-500">{SPEED_TO_APPT_CAVEATS.map((c) => <li key={c}>{c}</li>)}</ul></div>
      </div>
    </div>
  );
}

export function SpeedToApptWorkspace({ state }: { state: WeeklyState }) {
  if (state.status === "loading") return <Skeleton label="Loading weekly trend…" />;
  if (state.status === "error") return <Skeleton label="Could not load the weekly trend. Refresh to retry." />;
  return <SpeedToApptTrend data={state.data.speedToAppt} />;
}
