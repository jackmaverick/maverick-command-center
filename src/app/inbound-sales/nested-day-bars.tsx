"use client";

import { niceStep } from "./csr-views";
import { fillNestedDays, nestedRate, type NestedCount, type NestedDay } from "@/lib/nested-day-bars";

export type NestedBarCopy = {
  title: string;
  caption: string;
  outerName: string;
  innerName: string;
  rateLabel: string;
};

/**
 * Dotted outer bar with a filled inner bar drawn from zero.
 * The same layout will later show daily inbound leads (dotted) against leads Liz handled (filled).
 */
export function NestedDayBarCard({ copy, rows, today, stale = false }: { copy: NestedBarCopy; rows: NestedCount[]; today: string; stale?: boolean }) {
  const days = fillNestedDays(rows, today);
  const rate = nestedRate(days);
  const max = Math.max(4, ...days.map((day) => day.outer), ...days.map((day) => day.inner));
  const step = niceStep(max);
  const chartMax = step * 4;
  const W = 980;
  const left = 44;
  const right = 960;
  const top = 28;
  const base = 240;
  const slot = (right - left) / days.length;
  const y = (value: number) => base - (value / chartMax) * (base - top);
  const desc = days.map((day) => `${day.weekday} ${day.dateLabel}: ${copy.outerName} ${day.outer}, ${copy.innerName} ${day.inner}${day.inProgress ? " (in progress)" : ""}`).join("; ");

  return (
    <section aria-labelledby="nested-day-heading" className="overflow-hidden rounded-2xl border border-white/10 bg-[#111a26]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5 sm:p-6">
        <div>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300">Liz · daily</p>
          <h2 id="nested-day-heading" className="text-xl font-medium">{copy.title}{stale ? " (cached)" : ""}</h2>
          <p className="mt-1 text-xs text-slate-400">{copy.caption}</p>
        </div>
        <span className="rounded-md border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">Last 7 days · Central</span>
      </div>
      <div className="px-5 pb-5 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
          <span className="flex items-center gap-2"><span className="size-2 rounded-sm border border-dotted border-slate-300" />{copy.outerName}</span>
          <span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-teal-300" />{copy.innerName}</span>
          <span className="flex items-center gap-2"><span className="size-2 rounded-sm border border-dashed border-teal-300 bg-teal-300/20" />Today · in progress</span>
        </div>
        <svg viewBox={`0 0 ${W} 280`} className="mt-3 w-full" role="img" aria-labelledby="nested-day-heading nested-day-desc">
          <desc id="nested-day-desc">{desc}</desc>
          {[0, 1, 2, 3, 4].map((tick) => {
            const value = step * tick;
            return <g key={tick}><line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 10} y={y(value) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{value}</text></g>;
          })}
          {days.map((day, index) => <DayBar key={day.day} day={day} index={index} left={left} slot={slot} base={base} top={top} y={y} />)}
        </svg>
        <p className="mt-3 text-xs text-slate-300">{copy.rateLabel} <span className="font-mono text-teal-100">{rate}</span> <span className="text-slate-500">· {copy.innerName.toLowerCase()} ÷ {copy.outerName.toLowerCase()} over these 7 days</span></p>
      </div>
    </section>
  );
}

function DayBar({ day, index, left, slot, base, top, y }: { day: NestedDay; index: number; left: number; slot: number; base: number; top: number; y: (value: number) => number }) {
  const x = left + slot * index + slot * 0.18;
  const width = slot * 0.64;
  const innerWidth = width * 0.62;
  const innerX = x + (width - innerWidth) / 2;
  const outerHeight = Math.max(base - y(day.outer), day.outer > 0 ? 1 : 2);
  const innerHeight = day.inner > 0 ? Math.max(base - y(day.inner), 1) : 0;
  return (
    <g>
      <title>{`${day.weekday} ${day.dateLabel}: ${day.label}${day.inProgress ? " (in progress)" : ""}`}</title>
      <rect x={x} y={y(day.outer)} width={width} height={outerHeight} rx="3" fill={day.inProgress ? "#5eead4" : "none"} fillOpacity={day.inProgress ? 0.12 : 0} stroke={day.inProgress ? "#5eead4" : "#cbd5e1"} strokeWidth="1.5" strokeDasharray={day.inProgress ? "4 3" : "1.5 2.5"} />
      {innerHeight > 0 ? <rect x={innerX} y={y(day.inner)} width={innerWidth} height={innerHeight} rx="2" fill="#5eead4" fillOpacity={day.inProgress ? 0.35 : 0.92} stroke={day.inProgress ? "#5eead4" : "none"} strokeDasharray={day.inProgress ? "4 3" : undefined} /> : null}
      <text x={x + width / 2} y={y(Math.max(day.outer, day.inner)) - 6} textAnchor="middle" fill="#99f6e4" fontSize="11">{day.label}</text>
      <text x={x + width / 2} y="262" textAnchor="middle" fill={day.inProgress ? "#5eead4" : "#94a3b8"} fontSize="11" fontWeight={day.inProgress ? 700 : 400}>{day.weekday}{day.inProgress ? " · today" : ""}</text>
      <text x={x + width / 2} y="276" textAnchor="middle" fill="#64748b" fontSize="10">{day.dateLabel}</text>
    </g>
  );
}

export const LIZ_OUTBOUND_DAILY_COPY: NestedBarCopy = {
  title: "Liz outbound calls, daily",
  caption: "Outbound calls she placed, and how many became a conversation. The outline is every outbound call. The filled bar is a conversation.",
  outerName: "Outbound",
  innerName: "Conversations",
  rateLabel: "Connect rate",
};
