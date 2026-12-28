"use client";

import type { ReactNode } from "react";
import { CallActivity, type ActivityFeed } from "./call-activity";
import type { MonthlyState } from "@/app/monthly-pace/monthly-views";
import type { ReviewData } from "@/lib/lead-review";
import { LIZ_OUTBOUND_DAILY_COPY, NestedDayBarCard } from "@/app/inbound-sales/nested-day-bars";
import { usePolledJson } from "@/app/inbound-sales/use-polled-json";
import { n1, RefreshButton, UpdatedLine, weekdayDateLabel, type WeeklyState } from "@/app/inbound-sales/weekly-views";
import type { InboundMonthlyResponse } from "@/lib/inbound-sales-monthly";
import type { InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { fmtMinutes } from "@/app/inbound-sales/csr-views";
import {
  buildLizScorecard, shortDay, shortHours,
  type ApptTrendPoint, type LizScorecardModel, type NumTrio, type RatioCard,
} from "@/lib/liz-scorecard";
import { fmtApptPct, formatHoursToBook, SPEED_TO_APPT_CAVEATS } from "@/lib/inbound-sales-speed-to-appt";

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toFixed(1) + "%");
const count = (v: number | null | undefined) => (v === null || v === undefined ? "—" : n1(v));
const money = (v: number | null) => (v === null ? "—" : "$" + Math.round(v).toLocaleString("en-US"));
const ofN = (num: number | null, den: number | null) => (num === null || den === null ? "—" : num + " of " + den);
const range = (start: string | null, end: string | null) => (start && end ? shortDay(start) + "–" + shortDay(end) : "—");
const small = (den: number | null) => den !== null && den < 5;

function Pill({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "amber" | "teal" }) {
  const cls = tone === "amber" ? "border-amber-200/30 bg-amber-200/10 text-amber-100" : tone === "teal" ? "border-teal-300/30 bg-teal-300/10 text-teal-100" : "border-white/15 text-slate-400";
  return <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${cls}`}>{children}</span>;
}

function Status({ text }: { text: string }) {
  return <p className="rounded-2xl border border-dashed border-white/15 px-5 py-10 text-center text-sm text-slate-400" role="status">{text}</p>;
}

function HeroPanel({ kicker, when, bookings, split, rate, rateDetail, accent }: { kicker: string; when: string; bookings: string; split: string; rate: string; rateDetail: string; accent: string }) {
  return (
    <article className={`rounded-2xl border border-white/10 bg-[#101820] p-4 ${accent}`}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{kicker}</p>
      <p className="mt-1 text-[11px] text-slate-500">{when}</p>
      <p className="mt-4 text-4xl font-semibold tabular-nums tracking-tight text-white">{bookings}</p>
      <p className="mt-1 text-xs text-slate-400">{split}</p>
      <p className="mt-4 text-2xl font-medium tabular-nums text-teal-100">{rate}</p>
      <p className="mt-1 text-[11px] leading-4 text-slate-500">{rateDetail}</p>
    </article>
  );
}

function splitLine(inspections: number | null, sales: number | null): string {
  if (inspections === null || sales === null) return "—";
  const insp = n1(inspections) + (inspections === 1 ? " inspection" : " inspections");
  const appt = n1(sales) + (sales === 1 ? " sales appointment" : " sales appointments");
  return insp + " · " + appt;
}

function CallRow({ label, thisWeek, lastWeek, average, strong = false }: { label: string; thisWeek: number | null; lastWeek: number | null; average: number | null; strong?: boolean }) {
  return (
    <div className="grid grid-cols-4 items-baseline gap-2 border-t border-white/10 py-3">
      <p className={`min-w-0 text-xs leading-4 ${strong ? "font-semibold text-white" : "text-slate-300"}`}>{label}</p>
      <p className="text-right font-mono text-base tabular-nums text-teal-100">{count(thisWeek)}</p>
      <p className="text-right font-mono text-base tabular-nums text-white">{count(lastWeek)}</p>
      <p className="text-right font-mono text-base tabular-nums text-amber-200">{count(average)}</p>
    </div>
  );
}

function RatioBody({ card, target }: { card: RatioCard; target?: number }) {
  const gap = target !== undefined && card.lastPct !== null ? card.lastPct - target : null;
  return (
    <>
      <p className="mt-3 text-3xl font-semibold tabular-nums text-white">{pct(card.lastPct)}</p>
      <p className="mt-1 text-[11px] text-slate-500">Last week · {ofN(card.lastNum, card.lastDen)}{small(card.lastDen) ? " · small sample" : ""}</p>
      <p className="mt-3 text-xs text-slate-300">This week so far <span className="font-mono text-teal-100">{pct(card.thisPct)}</span> <span className="text-slate-500">({ofN(card.thisNum, card.thisDen)})</span>{small(card.thisDen) ? <span className="text-amber-100"> · small sample</span> : null}</p>
      <p className="mt-1 text-xs text-slate-300">Team average <span className="font-mono text-amber-200">{pct(card.averagePct)}</span> <span className="text-slate-500">({ofN(card.averageNum, card.averageDen)} · {card.averageWeeks} complete weeks)</span></p>
      {gap !== null && target !== undefined ? <p className="mt-2 text-[11px] text-slate-400">{Math.abs(gap) < 0.05 ? "On the " + target + "% target" : Math.abs(gap).toFixed(1) + " pts " + (gap < 0 ? "under" : "over") + " the " + target + "% target"}</p> : null}
    </>
  );
}

function TicketBody({ ticket }: { ticket: LizScorecardModel["ticket"] }) {
  return (
    <>
      <p className="mt-3 text-3xl font-semibold tabular-nums text-white">{money(ticket.lastWeek)}</p>
      <p className="mt-1 text-[11px] text-slate-500">Last week · n={ticket.lastN ?? "—"}{small(ticket.lastN) ? " · small sample" : ""}</p>
      <p className="mt-3 text-xs text-slate-300">This week so far <span className="font-mono text-teal-100">{money(ticket.thisWeek)}</span> <span className="text-slate-500">(n={ticket.thisN ?? "—"})</span>{small(ticket.thisN) ? <span className="text-amber-100"> · small sample</span> : null}</p>
      <p className="mt-1 text-xs text-slate-300">Team average <span className="font-mono text-amber-200">{money(ticket.average)}</span> <span className="text-slate-500">(n={ticket.averageN} · {ticket.averageWeeks} complete weeks)</span></p>
    </>
  );
}

function SpeedTrend({ points }: { points: ApptTrendPoint[] }) {
  if (points.length === 0) return <p className="text-xs text-slate-500">No weekly speed-to-appointment rows yet.</p>;
  return (
    <div>
      <div className="grid grid-cols-8 gap-1" role="img" aria-label="Liz median hours to book, eight weeks. Blank weeks are gaps, not zero.">
        {points.map((p) => (
          <div key={p.weekStart} className="min-w-0" role="img" aria-label={"Week of " + shortDay(p.weekStart) + (p.isCurrent ? ", so far" : "") + (p.gap ? ", gap, no bookings by Liz" : ", median " + formatHoursToBook(p.lizMedianHours)) + ", " + p.lizBooked + " of " + p.lizLeads + " leads" + (p.beforeLiz ? ", before Nov 30" : "")}>
            <div className="flex h-16 items-end">
              {p.gap || p.barPercent === null ? (
                <div className="w-full border-t border-dashed border-slate-500" />
              ) : (
                <div className={"w-full rounded-t-sm " + (p.isCurrent ? "border border-dashed border-teal-300 bg-teal-300/20" : p.beforeLiz ? "bg-slate-500/70" : "bg-teal-300")} style={{ height: Math.max(p.barPercent, 10) + "%" }} />
              )}
            </div>
            <p className="mt-1 text-center text-[10px] leading-tight text-slate-200">{p.gap ? "gap" : shortHours(p.lizMedianHours)}</p>
            <p className="text-center text-[9px] leading-tight text-slate-500">{p.isCurrent ? "so far" : shortDay(p.weekStart).replace(" ", "\u00a0")}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] leading-4 text-slate-500">Eight weeks, oldest left. A gap is a week Liz booked nothing, drawn blank rather than as zero. Hollow bar is this week so far. Gray bars are before Nov 30.</p>
    </div>
  );
}

function Coaching({ model }: { model: LizScorecardModel }) {
  const note = model.coaching;
  return (
    <section aria-labelledby="coaching-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
      <h2 id="coaching-heading" className="text-sm font-semibold text-white">Weekly coaching note</h2>
      {!note ? (
        <p className="mt-4 rounded-xl border border-dashed border-white/15 px-4 py-6 text-sm leading-6 text-slate-400">No coaching note yet. When the weekly review is written, what Liz did well and what she could improve will show up here.</p>
      ) : (
        <div className="mt-3">
          <p className="text-[11px] text-slate-500">Week of {shortDay(note.weekStart)}–{shortDay(addDaysLocal(note.weekStart, 6))}{note.callsReviewed !== null ? " · " + note.callsReviewed + " calls reviewed" : ""}{note.updatedBy ? " · " + note.updatedBy : ""}</p>
          {note.summary ? <p className="mt-3 text-sm leading-6 text-slate-300">{note.summary}</p> : null}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <NoteList title="Did well" items={note.wentWell} tone="good" />
            <NoteList title="Could improve" items={note.toImprove} tone="improve" />
          </div>
        </div>
      )}
    </section>
  );
}

function addDaysLocal(day: string, n: number): string {
  const ms = Date.parse(day + "T00:00:00Z") + n * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function NoteList({ title, items, tone }: { title: string; items: string[]; tone: "good" | "improve" }) {
  const box = tone === "good" ? "border-emerald-300/20 bg-emerald-300/[0.05]" : "border-amber-200/20 bg-amber-200/[0.05]";
  const head = tone === "good" ? "text-emerald-200" : "text-amber-100";
  return (
    <div className={`rounded-xl border p-3 ${box}`}>
      <h3 className={`text-[11px] font-semibold uppercase tracking-wider ${head}`}>{title}</h3>
      {items.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nothing noted.</p> : (
        <ul className="mt-2 list-disc space-y-2 pl-4 text-xs leading-5 text-slate-200">{items.map((item, i) => <li key={i + item.slice(0, 24)} className="break-words">{item}</li>)}</ul>
      )}
    </div>
  );
}

export type LizByDayRow = {
  day: string;
  calls: number;
  outbound: number;
  outbound_conversations: number;
  inbound_answered: number;
  unique_customers: number;
  new_lead_calls?: number;
  existing_customer_calls?: number;
  is_weekend?: boolean;
  is_closed?: boolean;
  closure_label?: string | null;
  is_workday?: boolean;
};

export type LizByDayState = ActivityFeed & {
  rows: LizByDayRow[] | null;
  series?: { day: string; outbound: number; outbound_conversations: number }[] | null;
  today?: string | null;
  stale?: boolean;
};

function LizByDaySection({ state }: { state?: LizByDayState }) {
  if (!state || state.rows === null) return null;
  const rows = state.rows;
  return (
    <section aria-labelledby="liz-by-day-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
      <h2 id="liz-by-day-heading" className="text-sm font-semibold">Liz by day, Mon–today{state.stale ? " (cached)" : ""}</h2>
      {rows.length === 0 ? <p className="mt-3 text-[11px] text-slate-500">No calls recorded Monday through today.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3 font-medium">Day</th>
                <th className="py-2 pr-3 text-right font-medium">Calls</th>
                <th className="py-2 pr-3 text-right font-medium">Outbound</th>
                <th className="py-2 pr-3 text-right font-medium">Outbound conversations</th>
                <th className="py-2 pr-3 text-right font-medium">Inbound answered</th>
                <th className="py-2 text-right font-medium">Unique customers</th>
                <th className="py-2 pl-3 text-right font-medium">New leads</th>
                <th className="py-2 pl-3 text-right font-medium">Existing</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const off = row.is_workday === false || row.is_closed || row.is_weekend;
                return (
                  <tr key={row.day} className={"border-t border-white/10 tabular-nums " + (off && row.calls === 0 ? "text-slate-500" : "text-slate-200")}>
                    <td className="py-2 pr-3 text-slate-300">
                      {weekdayDateLabel(row.day)}
                      {off && <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400" title={row.closure_label || (row.is_weekend ? "Weekend" : "Closed")}>{row.is_closed ? "Closed" : "Off"}</span>}
                    </td>
                    <td className="py-2 pr-3 text-right">{row.calls}</td>
                    <td className="py-2 pr-3 text-right">{row.outbound}</td>
                    <td className="py-2 pr-3 text-right">{row.outbound_conversations}</td>
                    <td className="py-2 pr-3 text-right">{row.inbound_answered}</td>
                    <td className="py-2 text-right">{row.unique_customers}</td>
                    <td className="py-2 pl-3 text-right text-emerald-200">{row.new_lead_calls ?? "—"}</td>
                    <td className="py-2 pl-3 text-right text-amber-200">{row.existing_customer_calls ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">Unique customers are counted for that day. A weekly unique total comes from metrics.v_csr_calls_weekly and is not the sum of these days.</p>
        </div>
      )}
    </section>
  );
}

function MonthlySection({ monthly, model }: { monthly: MonthlyState; model: LizScorecardModel }) {
  return (
    <section aria-labelledby="pace-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="pace-heading" className="text-sm font-semibold text-white">Monthly pace</h2>
        <Pill>Liz · calls</Pill>
      </div>
      {monthly.status === "ready" ? <UpdatedLine at={monthly.data.fetched_at ?? monthly.data.generatedAt} stale={monthly.data.stale} className="mt-2 text-[11px] text-slate-500" /> : null}
      {monthly.status === "loading" && <p className="mt-4 text-xs text-slate-500" role="status">Loading monthly pace…</p>}
      {monthly.status === "error" && <p className="mt-4 text-xs text-slate-500">Could not load monthly pace. Refresh to retry.</p>}
      {monthly.status === "ready" && model.monthly && <MonthlyBody pace={model.monthly} />}
    </section>
  );
}

function MonthlyBody({ pace }: { pace: NonNullable<LizScorecardModel["monthly"]> }) {
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(pace.monthStart.slice(5, 7)) - 1];
  const elapsed = Math.round((pace.daysElapsed / pace.daysInMonth) * 100);
  return (
    <div className="mt-3">
      <p className="text-xs text-slate-400">{month} · day {pace.daysElapsed} of {pace.daysInMonth}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true"><div className="h-full bg-teal-300" style={{ width: elapsed + "%" }} /></div>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">{pace.goalsSet ? "A monthly goal is set for at least one metric." : "No monthly goal is set."} November is a partial month for Liz (she started Nov 30), so there is no trailing-month average yet. The projection is a straight line from calls so far.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {pace.calls.map((row) => (
          <div key={row.id} className="min-w-0 rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">{row.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-white">{n1(row.mtd)}</p>
            <p className="mt-1 text-[11px] text-slate-400">Pace <span className="font-mono text-teal-100">{n1(row.projected)}</span></p>
            <p className="mt-1 text-[10px] leading-4 text-slate-500">{row.lastMonth === null ? "No last month" : "Last month " + n1(row.lastMonth) + (row.lastMonthPartial ? " · partial" : "")}{row.trailingAvg === null ? "" : " · avg " + n1(row.trailingAvg)}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-5 text-slate-500"><Pill>Proxy</Pill> <span className="ml-2">Team strict booked rate this month is {pct(pace.teamStrictBooked.rate)} ({pace.teamStrictBooked.booked} of {pace.teamStrictBooked.leads} jobs). That rate uses status history for all staff. Liz&apos;s booked rate above counts the first appointment task she created.</span></p>
    </div>
  );
}

function column(trio: NumTrio, which: "thisWeek" | "lastWeek" | "average"): number | null {
  return trio[which];
}

export function LizScorecardView({ weekly, monthly, lizByDay, onRefresh, refreshing = false, refreshError = null }: { weekly: WeeklyState; monthly: MonthlyState; lizByDay?: LizByDayState; onRefresh?: () => void; refreshing?: boolean; refreshError?: string | null }) {
  if (weekly.status === "loading") return <><CallActivity feed={lizByDay} /><Status text="Loading Liz's scorecard…" /></>;
  if (weekly.status === "error") return <><CallActivity feed={lizByDay} /><Status text="Could not load Liz's scorecard. Refresh to retry." />{onRefresh && <RefreshButton onClick={onRefresh} refreshing={refreshing} />}</>;
  const model = buildLizScorecard(weekly.data, monthly.status === "ready" ? monthly.data : null);
  const speed = model.speedToLead;
  const appt = model.speedToAppt;
  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-8 text-[#e6edf3]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl border border-teal-300/40 bg-teal-300/10 text-sm font-semibold tracking-wide text-teal-100" aria-hidden="true">LZ</div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-300">Inside sales · CSR</p>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Liz&apos;s Sales Scorecard</h1>
            <UpdatedLine at={weekly.data.fetched_at ?? weekly.data.generatedAt} stale={weekly.data.stale} className="mt-2 text-[11px] text-slate-500" />
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          {onRefresh ? <RefreshButton onClick={onRefresh} refreshing={refreshing} /> : null}

          {refreshError ? <p role="status" className="max-w-xs text-right text-[11px] text-amber-200">{refreshError}</p> : null}
        </div>
      </header>

      <CallActivity feed={lizByDay} />
      <details open className="space-y-5">
        <summary className="cursor-pointer rounded-xl border border-white/10 p-4 text-sm font-semibold text-slate-200">Weekly sales, outcomes and coaching</summary>
      <section aria-label="This week so far, last week, and her average">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">Bookings and booked rate</h2>
          <Pill tone="teal">Liz</Pill>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <HeroPanel accent="border-t-2 border-t-teal-300" kicker="This week so far" when={range(model.thisWeekStart, model.thisWeekEnd)} bookings={count(column(model.bookings.total, "thisWeek"))} split={splitLine(column(model.bookings.inspections, "thisWeek"), column(model.bookings.salesAppts, "thisWeek"))} rate={pct(model.bookedRate.thisPct)} rateDetail={ofN(model.bookedRate.thisBooked, model.bookedRate.thisLeads) + " leads · still rising"} />
          <HeroPanel accent="border-t-2 border-t-white" kicker="Last week" when={range(model.lastWeekStart, model.lastWeekEnd)} bookings={count(column(model.bookings.total, "lastWeek"))} split={splitLine(column(model.bookings.inspections, "lastWeek"), column(model.bookings.salesAppts, "lastWeek"))} rate={pct(model.bookedRate.lastPct)} rateDetail={ofN(model.bookedRate.lastBooked, model.bookedRate.lastLeads) + " leads"} />
          <HeroPanel accent="border-t-2 border-t-amber-200" kicker="Her average" when={model.herAverage.label} bookings={count(column(model.bookings.total, "average"))} split={splitLine(column(model.bookings.inspections, "average"), column(model.bookings.salesAppts, "average"))} rate={pct(model.bookedRate.averagePct)} rateDetail={ofN(model.bookedRate.averageBooked, model.bookedRate.averageLeads) + " leads · complete weeks only"} />
        </div>
        <p className="mt-3 text-[11px] leading-5 text-slate-500">A booking is the first approved appointment task Liz created on a clean lead, dated when she created it. Inspections and sales appointments are the two kinds. A later reschedule does not count again. Booked rate is leads created that week which she booked, at any later time, divided by that week&apos;s inbound leads. Assigned-to is ignored.</p>
      </section>

      <section aria-labelledby="calls-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="calls-heading" className="text-sm font-semibold">Calls</h2>
          <Pill tone="teal">Liz</Pill>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Customer-facing calls she placed or answered. Average: {model.calls.weeksInAverage} complete {model.calls.weeksInAverage === 1 ? "week" : "weeks"}{model.calls.averageStart ? " since " + shortDay(model.calls.averageStart) : ""}.</p>
        <div className="mt-3 grid grid-cols-4 gap-2 text-[10px] font-medium uppercase tracking-wider text-slate-500">
          <span>Measure</span>
          <span className="text-right">This week</span>
          <span className="text-right">Last week</span>
          <span className="text-right">Average</span>
        </div>
        {model.calls.lines.map((line) => <CallRow key={line.key} label={line.label} thisWeek={line.thisWeek} lastWeek={line.lastWeek} average={line.average} strong={line.key === "totalCalls"} />)}
        <p className="mt-3 text-[11px] leading-5 text-slate-500">Connected means Quo recorded an answer and the call was not voicemail-like. A transcript proxy is used only when Quo left both answered time and handled-by blank. A conversation means the customer said 15 or more words, or took 2 or more turns, after Liz spoke. Total is outbound made plus inbound answered. Team, vendor, and internal-line calls stay out{model.calls.excludedThis !== null && model.calls.excludedLast !== null ? ": " + model.calls.excludedThis + " this week, " + model.calls.excludedLast + " last week" : ""}.</p>
      </section>

      <LizByDaySection state={lizByDay} />

      {lizByDay?.series && lizByDay.today ? <NestedDayBarCard copy={LIZ_OUTBOUND_DAILY_COPY} rows={lizByDay.series.map((row) => ({ day: row.day, outer: row.outbound, inner: row.outbound_conversations }))} today={lizByDay.today} stale={lizByDay.stale} /> : null}

      <section aria-labelledby="outcomes-heading">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 id="outcomes-heading" className="text-sm font-semibold">Outcomes around her appointments</h2>
          <Pill>Team</Pill>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4">
            <h3 className="text-sm text-slate-200">Held rate</h3>
            <RatioBody card={model.held} />
            <p className="mt-3 text-[11px] leading-5 text-slate-500">Team measure. Appointments with an approved task scheduled that week, only up to now, whose task is checked off.</p>
          </article>
          <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="text-sm text-slate-200">Protected Close Rate (Sold ÷ Held)</h3><Pill tone="teal">Target {model.close.targetPct}%</Pill></div>
            <RatioBody card={model.close} target={model.close.targetPct} />
            <div className="relative mt-3 h-1.5 rounded-full bg-white/10" aria-hidden="true">
              <div className="absolute inset-y-0 left-0 rounded-full bg-teal-300/80" style={{ width: Math.min(model.close.lastPct ?? 0, 100) + "%" }} />
              <div className="absolute inset-y-[-3px] w-0.5 bg-amber-200" style={{ left: model.close.targetPct + "%" }} />
            </div>
            <p className="mt-3 text-[11px] leading-5 text-slate-500">Team measure · Protected Close Rate (Sold ÷ Held). Each job counts once, in the week of its first held appointment, and sold means sold today. Distinct from True Gross (Net Sold ÷ Clean Leads) on /sales. Recent weeks are immature and still rise. The mark on the bar is the {model.close.targetPct}% target.</p>
          </article>
          <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4">
            <h3 className="text-sm text-slate-200">Average signed ticket</h3>
            <TicketBody ticket={model.ticket} />
            <p className="mt-3 text-[11px] leading-5 text-slate-500">Team measure. Approved estimate, otherwise the last estimate, for jobs that first entered a sold status that week. Amounts above $0 only. A small n swings the average.</p>
          </article>
          <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4">
            <h3 className="text-sm text-slate-200">Canceled-sold rate</h3>
            <p className="mt-3 text-3xl font-semibold tabular-nums text-white">{ofN(model.canceled.lastNum, model.canceled.lastDen)}</p>
            <p className="mt-1 text-[11px] text-slate-500">Last week · {pct(model.canceled.lastPct)}</p>
            <p className="mt-3 text-xs text-slate-300">This week so far <span className="font-mono text-teal-100">{ofN(model.canceled.thisNum, model.canceled.thisDen)}</span> <span className="text-slate-500">({pct(model.canceled.thisPct)})</span></p>
            <p className="mt-1 text-xs text-slate-300">Team average <span className="font-mono text-amber-200">{pct(model.canceled.averagePct)}</span> <span className="text-slate-500">({ofN(model.canceled.averageNum, model.canceled.averageDen)} · {model.canceled.averageWeeks} complete weeks)</span></p>
            <p className="mt-3 text-[11px] leading-5 text-slate-500">Team measure. Jobs sold that week that later moved to Lost or Dead. There is no cancel-reason field, and the counts are small, so the count is the number to read.</p>
          </article>
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">Speed to lead</h2><Pill>Team</Pill><Pill tone="amber">Partial coverage</Pill></div>
          <p className="mt-3 text-3xl font-semibold tabular-nums text-white">{speed.lastMedianMin === null ? "—" : fmtMinutes(speed.lastMedianMin)}</p>
          <p className="mt-1 text-[11px] text-slate-500">Last week median</p>
          <p className="mt-3 text-xs text-slate-300">This week so far <span className="font-mono text-teal-100">{speed.thisMedianMin === null ? "—" : fmtMinutes(speed.thisMedianMin)}</span></p>
          <p className="mt-1 text-xs text-slate-300">{speed.pooledWeeks}-week pooled median <span className="font-mono text-amber-200">{speed.pooledMedianMin === null ? "—" : fmtMinutes(speed.pooledMedianMin)}</span></p>
          <p className="mt-3 text-[11px] leading-5 text-slate-400">Coverage last week: {ofN(speed.lastCovered, speed.lastLeads)} leads ({pct(speed.lastCoveragePct)}). This week so far: {ofN(speed.thisCovered, speed.thisLeads)} ({pct(speed.thisCoveragePct)}). {pct(speed.lastWithin15Pct)} of responded leads last week were inside 15 minutes.</p>
          <p className="mt-2 text-[11px] leading-5 text-slate-500">Business-hours minutes only (Mon–Fri 8:00 AM–6:00 PM CT; weekends, US holidays, and office closures like Nov 25–27, Dec 23–27, and Dec 31–Jan 1 paused; after-hours starts at next 8:00 AM open). Starts at first inbound contact (up to 7 days before JobNimbus job creation) to a live answered Quo call or first human outbound Quo call/text (live Gmail mailbox sync is pending). Excludes Bob Blake&apos;s jobs (kept in company funnel), Storm/Hail Alert auto-jobs, and spam/non-leads. The {speed.pooledWeeks}-week figure is one pooled median, not an average of the weekly medians.</p>
        </article>

        <article className="rounded-2xl border border-white/10 bg-[#111a26] p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold">Speed to appointment</h2><Pill tone="teal">Liz</Pill></div>
          <p className="mt-3 text-3xl font-semibold tabular-nums text-white">{formatHoursToBook(appt.lastLizMedianHours)}</p>
          <p className="mt-1 text-[11px] text-slate-500">Last week median · her bookings</p>
          <p className="mt-3 text-xs leading-5 text-slate-300"><span className="font-mono text-teal-100">{fmtApptPct(appt.lastLizPctWithin24h)}</span> of leads booked within 24h <span className="text-slate-500">(N={appt.lastLizLeads ?? "—"} leads, {appt.lastLizBooked ?? "—"} booked by Liz)</span></p>
          <p className="mt-1 text-[11px] text-slate-500">1h {fmtApptPct(appt.lastLizPctWithin1h)} · 48h {fmtApptPct(appt.lastLizPctWithin48h)} · avg {appt.lastLizAvgHours === null ? "n/a" : n1(appt.lastLizAvgHours) + " h"}</p>
          <p className="mt-2 text-[11px] leading-5 text-slate-400">This week so far: {appt.weekToDateText} (N={appt.weekToDateN} lead{appt.weekToDateN === 1 ? "" : "s"} 24h old){appt.weekToDateSmallSample ? " · small sample" : ""}</p>
          <p className="mt-1 text-[11px] text-slate-500">Team last week: median {formatHoursToBook(appt.lastTeamMedianHours)}, {fmtApptPct(appt.lastTeamPctWithin24h)} within 24h (N={appt.lastTeamLeads ?? "—"}, {appt.lastTeamBooked ?? "—"} booked).</p>
          <div className="mt-4"><SpeedTrend points={appt.trend} /></div>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">Clock hours from JobNimbus job creation to the first appointment task Liz created (every booked appointment needs a JobNimbus job attached; by contrast, Speed to Lead starts at first inbound contact). Her percent is her share of all new leads that week. Her median is among the bookings she created.</p>
        </article>
      </section>

      <MonthlySection monthly={monthly} model={model} />
      <Coaching model={model} />

      <details className="rounded-2xl border border-white/10 bg-[#0d1520] px-4 py-3 text-[11px] leading-5 text-slate-500">
        <summary className="cursor-pointer text-xs text-slate-400">How these numbers are counted</summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-4">
          <li>Weeks run Monday to Sunday, Central time, and the current week is in progress. Averages skip that week.</li>
          <li>Her bookings, booked rate, and calls average {model.herAverage.label}. That window grows until 13 complete weeks.</li>
          <li>Held rate, close ratio, signed ticket, canceled-sold, and speed to lead are team measures over {model.held.averageWeeks} complete weeks{model.held.averageStart && model.held.averageEnd ? " (" + shortDay(model.held.averageStart) + "–" + shortDay(model.held.averageEnd) + ")" : ""}.</li>
          <li>Rates are pooled from the counts. They are not an average of the weekly percentages.</li>
          <li>Speed to Lead uses a business-hours-only clock (Mon–Fri 8:00 AM–6:00 PM CT), excluding weekends, major US holidays, and Maverick office closures in metrics.office_closures (including Nov 25–27, Dec 23–27, and Dec 31–Jan 1). After-hours leads start at the next 8:00 AM CT open (responded before open = 0 min).</li>
          <li>Speed to Lead counts live answered inbound Quo calls and human outbound Quo calls/texts (live Liz and info Gmail mailbox sync is not yet wired to Supabase). Bob Blake&apos;s jobs are excluded from Speed to Lead only (kept in company funnel), along with Storm/Hail Alert auto-jobs and spam/non-leads.</li>
          <li>Liz&apos;s daily calls split New Leads vs. Existing / Production Customers (contacts with a sold/production job) and exclude weekends and metrics.office_closures from Days worked so closed days do not skew daily averages.</li>
          <li>Clock start distinction: Speed to Lead starts at first inbound contact (up to 7 days before JobNimbus job creation), whereas Speed to Appointment starts at JobNimbus job creation because every booked appointment needs a job attached.</li>
          {SPEED_TO_APPT_CAVEATS.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </details>
      </details>
    </div>
  );
}

type DailyBody = ActivityFeed & {
  available?: boolean;
  rows?: LizByDayRow[] | null;
  series?: { day: string; outbound: number; outbound_conversations: number }[] | null;
  today?: string | null;
  stale?: boolean;
};

export function LizScorecardPage() {
  const review = usePolledJson<ReviewData>("/api/inbound-sales/lead-review");
  const weeklyFeed = usePolledJson<InboundWeeklyResponse>("/api/inbound-sales/weekly");
  const monthlyFeed = usePolledJson<InboundMonthlyResponse>("/api/inbound-sales/monthly");
  const dailyFeed = usePolledJson<DailyBody>("/api/inbound-sales/liz-daily");
  const weekly: WeeklyState = weeklyFeed.status === "ready" && weeklyFeed.data
    ? { status: "ready", data: weeklyFeed.data }
    : weeklyFeed.status === "error" ? { status: "error" } : { status: "loading" };
  const monthly: MonthlyState = monthlyFeed.status === "ready" && monthlyFeed.data
    ? { status: "ready", data: monthlyFeed.data }
    : monthlyFeed.status === "error" ? { status: "error" } : { status: "loading" };
  const lizByDay: LizByDayState | undefined = dailyFeed.status === "loading" ? undefined : {
    activity: dailyFeed.data?.activity,
    fetched_at: dailyFeed.data?.fetched_at,
    rows: dailyFeed.data?.available && Array.isArray(dailyFeed.data.rows) ? dailyFeed.data.rows : null,
    series: dailyFeed.data?.available && Array.isArray(dailyFeed.data.series) ? dailyFeed.data.series : null,
    today: dailyFeed.data?.today ?? null,
    stale: dailyFeed.data?.stale,
  };
  return (
    <LizScorecardView
      weekly={weekly}
      monthly={monthly}
      lizByDay={lizByDay ? {...lizByDay,review} : undefined}
      refreshing={weeklyFeed.refreshing || monthlyFeed.refreshing || dailyFeed.refreshing || review.refreshing}
      refreshError={weeklyFeed.refreshError || monthlyFeed.refreshError || dailyFeed.refreshError || review.refreshError}
      onRefresh={() => {
        void weeklyFeed.reload(true);
        void monthlyFeed.reload(true);
        void dailyFeed.reload(true);
        void review.reload(true);
      }}
    />
  );
}
