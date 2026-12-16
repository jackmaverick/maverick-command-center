"use client";

import { useState, type ReactNode } from "react";
import { MessageSquareText, Phone, TrendingUp } from "lucide-react";
import {
  METRIC_SERIES, SERIES, type CallMeasure, type CsrKpiWeek, type CsrWeekly, type SeriesDef, type SeriesKind,
} from "@/lib/inbound-sales-csr";
import { Delta, Skeleton, n1, shortDate, weekRange, type WeeklyState } from "./weekly-views";

/** Axis step so four steps cover the data with round tick labels (1, 2, 2.5, 5 × a power of ten). */
export function niceStep(max: number): number {
  const raw = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

export function fmtMinutes(min: number): string {
  if (min < 1) return "<1 min";
  if (min < 120) return n1(min) + " min";
  return n1(min / 60) + " hr";
}
export function formatKind(v: number, kind: SeriesKind): string {
  if (kind === "percent") return v.toFixed(1) + "%";
  if (kind === "money") return "$" + Math.round(v).toLocaleString("en-US");
  if (kind === "minutes") return fmtMinutes(v);
  return n1(v);
}
const fmtOrDash = (v: number | null, kind: SeriesKind) => (v === null ? "—" : formatKind(v, kind));
const pct = (v: number | null) => (v === null ? "—" : v.toFixed(1) + "%");

/** One KPI line: last complete week (headline), weekly average with delta, and this week so far. */
export function SeriesStat({ def, csr, big = false }: { def: SeriesDef; csr: CsrWeekly; big?: boolean }) {
  const last = csr.lastWeek ? def.get(csr.lastWeek) : null;
  const avg = def.avg(csr.avg);
  const now = csr.thisWeek ? def.get(csr.thisWeek) : null;
  const liz = def.key === "bookings" || def.key === "bookedRate";
  return (
    <div className={big ? "" : "mt-3 border-t border-white/10 pt-3"}>
      {!big && <p className="mb-1 text-[11px] text-slate-400">{def.key === "bookedRate" ? "Booked rate" : def.label}</p>}
      <div className="flex items-end gap-3">
        <span className={"whitespace-nowrap font-light leading-none text-white " + (big ? "text-4xl" : "text-2xl")} aria-label={last === null ? "Unavailable" : undefined}>{fmtOrDash(last, def.kind)}</span>
        <span className="pb-0.5 text-[11px] text-slate-400">last week{csr.lastWeek ? " · " + weekRange(csr.lastWeek.weekStart) : ""}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-300">Weekly avg <span className="font-mono text-amber-200">{fmtOrDash(avg, def.kind)}</span>{liz && csr.avg.lizWeeksInAverage > 0 ? <span className="text-slate-500"> ({csr.avg.lizWeeksInAverage} wk since Liz started)</span> : null}</span>
        {last !== null && avg !== null ? <Delta value={last} avg={avg} points={def.kind === "percent"} lowerIsBetter={def.lowerIsBetter} /> : <span className="text-slate-500">— vs avg</span>}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">This week so far: <span className="text-slate-300">{fmtOrDash(now, def.kind)}</span> <span className="text-slate-600">(in progress)</span></p>
    </div>
  );
}

/** Extra count lines under each tile (all aggregate counts). `liz` drops the all-staff comparison. */
export function tileNotes(id: string, w: CsrKpiWeek | null, scope: "default" | "liz" = "default"): string[] {
  if (!w) return [];
  switch (id) {
    case "booked": {
      const lizBooked = "Liz booked " + w.bookingsInspections + " inspection" + (w.bookingsInspections === 1 ? "" : "s") + " · " + w.bookingsSalesAppts + " sales appointment" + (w.bookingsSalesAppts === 1 ? "" : "s");
      if (scope === "liz") return [lizBooked, "Liz Zick only"];
      return [
        lizBooked,
        "All staff: " + w.bookingsAllCreators + " bookings (" + w.bookingsAllInspections + " inspections, " + w.bookingsAllSalesAppts + " sales) · " + pct(w.bookedRatePct) + " of leads",
      ];
    }
    case "held":
      return [w.apptsHeld + " held of " + w.apptsDue + " appointments due"];
    case "close":
      return [w.heldCohortSold + " sold of " + w.heldJobsFirstTime + " first-held jobs"];
    case "ticket":
      return [w.soldJobsWithAmount + " signed sale" + (w.soldJobsWithAmount === 1 ? "" : "s") + " with an amount"];
    case "canceled":
      return [w.canceledSoldJobs + " of " + w.soldJobs + " sold jobs canceled"];
    case "speed":
      return ["Coverage " + pct(w.speedCoveragePct) + " of leads (" + w.speedCovered + " of " + w.inboundLeads + ") · " + pct(w.speedWithin15Pct) + " of responded leads answered within 15 min"];
    default:
      return [];
  }
}

const TILE_NOTE: Record<string, string> = {
  leads: "Spam, test, duplicate, out-of-area, admin and storm-alert jobs removed. Counts CRM jobs created, not deduplicated people.",
  booked: "Liz-only funnel: first appointment per lead, credited to the task creator (Assigned To is ignored). Not Michelle.",
  held: "Appointment tasks checked off ÷ appointments due so far.",
  close: "Sold ÷ held, each job counted once in its first held week. Recent weeks are immature and keep rising.",
  ticket: "Approved estimate (else last estimate) of jobs that entered a sold status that week.",
  canceled: "Sold that week, later Lost or Dead. Small counts: read the count, not the percent.",
  speed: "Median minutes from first inbound call/text to first human response. Web-form, Hatch and ReferPro leads have no intake time yet (coverage note above).",
};

export function KpiTileBody({ id, state, scope = "default" }: { id: string; state: WeeklyState; scope?: "default" | "liz" }) {
  if (state.status !== "ready") return <><div className="mt-5"><span className="text-4xl font-light leading-none text-slate-500">…</span></div><p className="mt-4 text-[11px] text-slate-500">{state.status === "loading" ? "Loading weekly data" : "Could not load weekly data"}</p></>;
  const csr = state.data.csr;
  const keys = METRIC_SERIES[id] ?? [];
  return (
    <div className="mt-4">
      {keys.map((k, i) => <SeriesStat key={k} def={SERIES[k]} csr={csr} big={i === 0} />)}
      {csr.lastWeek || csr.thisWeek ? (
        <div className="mt-3 space-y-0.5 border-t border-white/10 pt-2 text-[11px] leading-5 text-slate-400">
          {csr.lastWeek && tileNotes(id, csr.lastWeek, scope).map((t, i) => <p key={"l" + i}><span className="text-slate-500">Last week · </span>{t}</p>)}
          {csr.thisWeek && tileNotes(id, csr.thisWeek, scope).map((t, i) => <p key={"t" + i}><span className="text-slate-500">This week · </span>{t}</p>)}
        </div>
      ) : null}
      <p className="mt-2 text-[10px] leading-4 text-slate-500">{TILE_NOTE[id]}</p>
    </div>
  );
}

/** Weekly bars for one series across the 17 weeks in v_csr_weekly_kpis, against the weekly average. */
export function CsrTrendChart({ csr, series }: { csr: CsrWeekly; series: SeriesDef }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const weeks = csr.weeks;
  if (weeks.length === 0) return <p className="text-xs text-slate-500">No weekly data yet.</p>;
  const avg = series.avg(csr.avg);
  const values = weeks.map((w) => series.get(w));
  const known = values.filter((v): v is number => v !== null);
  const step = niceStep(Math.max(series.kind === "percent" ? 10 : 4, ...known, avg ?? 0) * 1.08);
  const chartMax = step * 4;
  const W = 980, left = 56, right = 960, top = 24, base = 240;
  const slot = (right - left) / weeks.length;
  const y = (v: number) => base - (v / chartMax) * (base - top);
  const idx = hovered ?? weeks.length - 1;
  const a = weeks[idx];
  const fmt = (v: number | null) => fmtOrDash(v, series.kind);
  const stacked = Boolean(series.parts);
  const partColors = ["#5eead4", "#fbbf24"];
  return (
    <div className="mt-2 first:mt-0">
      <p className="mb-1 text-xs font-medium text-slate-200">{series.label} <span className="font-normal text-slate-500">· {series.unit}</span></p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-400">
        {stacked ? series.parts!(weeks[weeks.length - 1]).map((p, i) => <span key={p.label} className="flex items-center gap-2"><span className="size-2 rounded-sm" style={{ background: partColors[i] }} />{p.label}</span>) : <span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-teal-300" />Completed week</span>}
        <span className="flex items-center gap-2"><span className="size-2 rounded-sm border border-dashed border-teal-300 bg-teal-300/20" />Week in progress</span>
        {avg !== null ? <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-amber-300" />Weekly average: {fmt(avg)}</span> : null}
      </div>
      <svg viewBox={"0 0 " + W + " 280"} className="mt-3 w-full" role="img" aria-label={series.label + " by week, last " + weeks.length + " weeks" + (avg !== null ? ", weekly average " + fmt(avg) : "")}>
        {[0, 1, 2, 3, 4].map((s) => { const v = step * s; return <g key={s}><line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x={left - 10} y={y(v) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{series.kind === "percent" ? Math.round(v) + "%" : series.kind === "money" ? "$" + n1(v / 1000) + "k" : n1(v)}</text></g>; })}
        {weeks.map((w, i) => {
          const v = values[i];
          const x = left + slot * i + slot * 0.15;
          const bw = slot * 0.7;
          const parts = series.parts ? series.parts(w) : null;
          const opacity = w.isCurrent ? 0.3 : i === idx ? 1 : 0.85;
          let acc = 0;
          return (
            <g key={w.weekStart} tabIndex={0} role="img" aria-label={"Week of " + weekRange(w.weekStart) + ": " + fmt(v) + (w.isCurrent ? " (in progress)" : "")} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} className="outline-none">
              <title>{weekRange(w.weekStart) + ": " + fmt(v) + (w.isCurrent ? " (week in progress)" : "")}</title>
              <rect x={x - 3} y={top} width={bw + 6} height={base - top} fill="transparent" />
              {v === null ? <rect x={x} y={base - 2} width={bw} height="2" fill="#334155" /> : parts ? parts.map((p, pi) => { const h = (p.value / chartMax) * (base - top); const yy = base - ((acc += p.value) / chartMax) * (base - top); return h > 0 ? <rect key={p.label} x={x} y={yy} width={bw} height={h} fill={partColors[pi]} fillOpacity={opacity} stroke={w.isCurrent ? partColors[pi] : "none"} strokeDasharray={w.isCurrent ? "4 3" : undefined} /> : null; }) : <rect x={x} y={y(v)} width={bw} height={Math.max(base - y(v), 1)} rx="3" fill="#5eead4" fillOpacity={opacity} stroke={w.isCurrent ? "#5eead4" : "none"} strokeDasharray={w.isCurrent ? "4 3" : undefined} />}
              {v !== null && <text x={x + bw / 2} y={y(v) - 5} textAnchor="middle" fill="#99f6e4" fontSize="10">{fmt(v)}</text>}
              <text x={x + bw / 2} y="262" textAnchor="middle" fill="#94a3b8" fontSize="10">{shortDate(w.weekStart)}</text>
            </g>
          );
        })}
        {avg !== null && <line x1={left} x2={right} y1={y(avg)} y2={y(avg)} stroke="#fcd34d" strokeWidth="2" strokeDasharray="5 4" />}
      </svg>
      <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]">
        <span className="text-slate-400">Week of {weekRange(a.weekStart)}{a.isCurrent ? " · in progress" : ""}</span>
        <span className="text-teal-200">{fmt(values[idx])}{values[idx] !== null && avg !== null ? <span className="ml-2"><Delta value={values[idx]!} avg={avg} points={series.kind === "percent"} lowerIsBetter={series.lowerIsBetter} /></span> : null}</span>
      </div>
      <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-slate-400"><TrendingUp className="mt-0.5 size-3.5 shrink-0 text-teal-300" aria-hidden="true" /><span>{series.caveat} Rates come from the counts, never an average of weekly percentages.</span></p>
    </div>
  );
}

export function TrendWorkspace({ state, metricId }: { state: WeeklyState; metricId: string }) {
  if (state.status === "loading") return <Skeleton label="Loading weekly trend…" />;
  if (state.status === "error") return <Skeleton label="Could not load the weekly trend. Refresh to retry." />;
  const keys = METRIC_SERIES[metricId] ?? [];
  return <div className="space-y-8">{keys.map((k) => <CsrTrendChart key={k} csr={state.data.csr} series={SERIES[k]} />)}</div>;
}

const CALL_ROWS: { key: CallMeasure; label: string; note: string; strong?: boolean }[] = [
  { key: "outboundMade", label: "Outbound calls made", note: "every customer-facing call Liz placed" },
  { key: "outboundConnected", label: "Outbound calls connected", note: "completed, not voicemail-like, customer spoke (transcript proxy until Quo answered-at is stored)" },
  { key: "outboundConversations", label: "Outbound calls with a conversation", note: "customer said 15+ words or took 2+ turns; never a voicemail" },
  { key: "inboundAnswered", label: "Inbound calls answered by Liz", note: "inbound, completed" },
  { key: "totalCalls", label: "Total calls", note: "outbound made + inbound answered", strong: true },
];

export function LizCallsSection({ state }: { state: WeeklyState }) {
  const calls = state.status === "ready" ? state.data.csr.calls : null;
  const csr = state.status === "ready" ? state.data.csr : null;
  return (
    <section aria-labelledby="liz-calls-heading" className="rounded-2xl border border-teal-300/30 bg-[#112731] p-6">
      <div className="flex flex-wrap items-center gap-2"><Phone className="size-4 text-teal-300" aria-hidden="true" /><p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Liz · sales calls · live</p></div>
      <h2 id="liz-calls-heading" className="mt-2 text-xl font-semibold">Customer-facing calls this week vs last week</h2>
      <p className="mt-2 max-w-3xl text-xs leading-5 text-slate-300">Calls Liz placed or answered on her own Quo line and Maverick Main with homeowners, realtors and insurance agents. Production-side calls (Maverick team, subcontractors, suppliers and vendors, internal Quo lines) are excluded. Weeks run Monday–Sunday, Central time, and reset Monday morning.</p>
      {state.status === "loading" && <p className="mt-5 text-xs text-slate-500" role="status">Loading Liz&apos;s calls…</p>}
      {state.status === "error" && <p className="mt-5 text-xs text-slate-500">Could not load Liz&apos;s calls. Refresh to retry.</p>}
      {calls && csr && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead><tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2 font-medium">Measure</th><th className="py-2 text-right font-medium">This week{csr.thisWeek ? " · " + weekRange(csr.thisWeek.weekStart) : ""} (so far)</th><th className="py-2 text-right font-medium">Last week{csr.lastWeek ? " · " + weekRange(csr.lastWeek.weekStart) : ""}</th><th className="py-2 text-right font-medium">Weekly avg</th></tr></thead>
            <tbody>
              {CALL_ROWS.map((row) => (
                <tr key={row.key} className="border-b border-white/[0.06]">
                  <td className="py-2.5"><span className={row.strong ? "font-medium text-white" : "text-slate-200"}>{row.label}</span><span className="block text-[10px] text-slate-500">{row.note}</span></td>
                  <td className="py-2.5 text-right font-mono text-base text-teal-200">{calls.thisWeek ? calls.thisWeek[row.key] : "—"}</td>
                  <td className="py-2.5 text-right font-mono text-base">{calls.lastWeek ? calls.lastWeek[row.key] : "—"}</td>
                  <td className="py-2.5 text-right"><span className="font-mono text-base text-amber-200">{calls.avg ? n1(calls.avg[row.key]) : "—"}</span>{calls.avg && calls.lastWeek ? <span className="block text-[10px]"><Delta value={calls.lastWeek[row.key]} avg={calls.avg[row.key]} suffix="last wk vs avg" /></span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] leading-4 text-slate-500">Weekly average = {calls.weeksInAverage} complete week{calls.weeksInAverage === 1 ? "" : "s"} since Liz started{calls.averageStart ? " (from " + shortDate(calls.averageStart) + ")" : ""}, growing to 13. {calls.thisWeek && calls.lastWeek ? "Team, vendor and internal-line calls kept out: " + calls.thisWeek.excluded + " this week, " + calls.lastWeek.excluded + " last week. " : ""}Calls with no transcript yet count as calls but not as conversations.</p>
        </div>
      )}
    </section>
  );
}

const rangeLabel = (weekStart: string) => weekRange(weekStart);

function BulletList({ title, items, tone }: { title: string; items: string[]; tone: "good" | "improve" }) {
  return (
    <div className={"rounded-xl border p-4 " + (tone === "good" ? "border-emerald-300/20 bg-emerald-300/[0.04]" : "border-amber-200/20 bg-amber-200/[0.04]")}>
      <h3 className={"text-xs font-semibold uppercase tracking-wider " + (tone === "good" ? "text-emerald-300" : "text-amber-200")}>{title}</h3>
      {items.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nothing noted.</p> : <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-5 text-slate-200">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
    </div>
  );
}

export function CoachingCard({ state }: { state: WeeklyState }): ReactNode {
  const coaching = state.status === "ready" ? state.data.csr.coaching : null;
  return (
    <section aria-labelledby="coaching-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-6">
      <div className="flex flex-wrap items-center gap-2"><MessageSquareText className="size-4 text-teal-300" aria-hidden="true" /><p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Weekly coaching</p></div>
      <h2 id="coaching-heading" className="mt-2 text-xl font-semibold">Liz&apos;s weekly coaching card</h2>
      {state.status === "loading" && <p className="mt-4 text-xs text-slate-500" role="status">Loading coaching notes…</p>}
      {state.status === "error" && <p className="mt-4 text-xs text-slate-500">Could not load coaching notes. Refresh to retry.</p>}
      {state.status === "ready" && !coaching && (
        <p className="mt-4 rounded-xl border border-dashed border-white/10 p-4 text-xs leading-5 text-slate-400">No coaching notes yet. The first weekly review of Liz&apos;s calls will appear here once it has been written.</p>
      )}
      {coaching && (
        <div className="mt-4">
          <p className="text-[11px] text-slate-400">Week of {rangeLabel(coaching.weekStart)}{coaching.callsReviewed !== null ? " · " + coaching.callsReviewed + " calls reviewed" : ""}{coaching.updatedBy ? " · by " + coaching.updatedBy : ""}</p>
          {coaching.summary ? <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-300">{coaching.summary}</p> : null}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <BulletList title="What went well" items={coaching.wentWell} tone="good" />
            <BulletList title="What to improve" items={coaching.toImprove} tone="improve" />
          </div>
        </div>
      )}
    </section>
  );
}
