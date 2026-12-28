"use client";

import Link from "next/link";
import {LeadReview} from "./lead-review";
import type {ReviewData} from "@/lib/lead-review";
import type {PolledJson} from "../inbound-sales/use-polled-json";
import { useState } from "react";
import { PhoneIncoming, PhoneOutgoing, Users, CalendarCheck } from "lucide-react";
import { addDays, weekStartOf } from "@/lib/inbound-sales-weekly";
import type { LizDailyCall } from "@/lib/liz-daily";
import { UpdatedLine, weekdayDateLabel } from "../inbound-sales/weekly-views";

export type ActivityFeed = {
  review?: Pick<PolledJson<ReviewData>,"data"|"status"|"refreshError">;
  activity?: LizDailyCall[];
  today?: string | null;
  fetched_at?: string;
  stale?: boolean;
};

function isRowWorkday(r: LizDailyCall): boolean {
  if (r.is_workday !== undefined) return r.is_workday;
  if (r.is_closed || r.is_weekend) return false;
  const dow = new Date(Date.parse(`${r.day}T00:00:00Z`)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

export function callPeriod(rows: LizDailyCall[], today: string, weekly: boolean, previous: boolean) {
  const start = weekly ? addDays(weekStartOf(today), previous ? -7 : 0) : addDays(today, previous ? -1 : 0);
  const end = weekly && previous ? addDays(start, 6) : weekly ? today : start;
  const days = rows.filter(r => r.day >= start && r.day <= end);
  if (!days.length || days.some((r,i) => r.day !== addDays(start,i)) || days.at(-1)?.day !== end) return null;
  const inbound = days.reduce((sum,r) => sum + r.inbound_answered, 0);
  const outbound = days.reduce((sum,r) => sum + r.outbound, 0);
  const answers = days.every(r => r.answered != null) ? days.reduce((sum,r) => sum + (r.answered ?? 0), 0) : null;
  const conversations = days.reduce((sum,r) => sum + r.outbound_conversations, 0);
  const rate = answers !== null && outbound ? answers / outbound * 100 : null;
  const daysWorked = days.filter(isRowWorkday).length;
  const outboundPerWorkday = daysWorked > 0 ? outbound / daysWorked : null;
  const callsPerWorkday = daysWorked > 0 ? (inbound + outbound) / daysWorked : null;
  const hasSplit = days.every(r => r.new_lead_calls != null && r.existing_customer_calls != null);
  const newLeadCalls = hasSplit ? days.reduce((sum, r) => sum + (r.new_lead_calls ?? 0), 0) : null;
  const existingCustomerCalls = hasSplit ? days.reduce((sum, r) => sum + (r.existing_customer_calls ?? 0), 0) : null;
  return {
    days, inbound, outbound, answers, conversations, rate, start, end,
    daysWorked, outboundPerWorkday, callsPerWorkday, newLeadCalls, existingCustomerCalls,
  };
}

export function CallActivity({ feed, weekly = false }: { feed?: ActivityFeed; weekly?: boolean }) {
  const [previous,setPrevious] = useState(false);
  const period = feed?.activity && feed.today ? callPeriod(feed.activity, feed.today, weekly, previous) : null;
  const peak = Math.max(1,...(period?.days.map(d => d.inbound_answered + d.outbound) ?? []));
  const card = "rounded-2xl border border-white/10 bg-[#111a26] p-4";
  const label = "flex items-center gap-2 text-xs font-medium text-slate-200";
  const value = "my-2 text-3xl font-semibold tracking-tight text-white";
  return <section aria-label="Liz’s call activity" className="space-y-4 text-xs text-slate-400 tabular-nums">
    <nav aria-label="Scorecard views" className="flex gap-6 border-b border-white/10 text-sm font-medium">
      {["Daily activity","Weekly review"].map((name,i) => <Link key={name} href={i ? "/inbound-sales" : "/liz"} aria-current={weekly === Boolean(i) ? "page" : undefined} className="border-b-2 border-transparent pb-3 hover:text-white aria-[current=page]:border-teal-300 aria-[current=page]:text-teal-200">{name}</Link>)}
    </nav>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold text-white">Take inbound calls first</h2>
        <p className="mt-1">Use quieter periods for outbound follow-up.</p></div>
      <div className="flex rounded-xl bg-slate-800/70 p-1">
        {(weekly ? ["This week","Last week"] : ["Today","Yesterday"]).map((name,i) => <button key={name} type="button" aria-pressed={previous === Boolean(i)} onClick={() => setPrevious(Boolean(i))} className="rounded-lg px-3 py-2 font-medium hover:text-white aria-[current=page]:bg-slate-700 aria-pressed:bg-slate-700 aria-pressed:text-white">{name}</button>)}
      </div>
    </div>
    {!period ? <p role="status">{feed ? "Call activity unavailable for this period." : "Loading call activity…"}</p> :
    <div aria-live="polite" className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <span>
          {weekdayDateLabel(period.start)}{weekly && period.start !== period.end && " – " + weekdayDateLabel(period.end)} · CT
          {weekly && ` · ${period.daysWorked} ${period.daysWorked === 1 ? "day" : "days"} worked`}
          {!previous && " · In progress"}
        </span>
        <UpdatedLine at={feed?.fetched_at} stale={feed?.stale} className="text-xs text-slate-400" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={card + " border-teal-300/30 bg-gradient-to-br from-teal-400/10 to-transparent"}>
          <h3 className={label}><PhoneIncoming size={16} className="shrink-0 text-teal-300"/>Inbound answered</h3>
          <div className={value}>{period.inbound}</div>of {period.inbound + period.outbound} total calls
          {period.callsPerWorkday != null && weekly && <div className="mt-1 text-[11px] text-slate-500">{period.callsPerWorkday.toFixed(1)} total/day worked</div>}
        </div>
        <div className={card}>
          <h3 className={label}><PhoneOutgoing size={16} className="shrink-0 text-sky-300"/>Outbound attempts</h3>
          <div className={value}>{period.outbound}</div>
          {!weekly && <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-slate-700"><div className="h-full bg-sky-300" style={{width: Math.min(100, period.outbound * 2) + "%"}}/></div>}
          {weekly && period.outboundPerWorkday != null
            ? `${period.outboundPerWorkday.toFixed(1)}/day worked · Goal 50/workday`
            : "50 per day when inbound allows"}
        </div>
        <div className={card}>
          <h3 className={label}><Users size={16} className="shrink-0 text-violet-300"/>Contact rate</h3>
          <div className={value}>{period.rate == null ? "—" : +period.rate.toFixed(1) + "%"}</div>
          {period.answers ?? "—"} of {period.outbound} answered · Goal 30%
        </div>
        <div className={card}>
          <h3 className={label}><CalendarCheck size={16} className="shrink-0 text-amber-300"/>Contact → booking</h3>
          <div className={value}>—</div>Goal 10% · Booking links unverified
        </div>
      </div>
      <div className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Call mix · {period.inbound + period.outbound} total</h3>
            {period.newLeadCalls != null && period.existingCustomerCalls != null && (
              <p className="mt-0.5 text-[11px] text-slate-400">
                <span className="text-emerald-300">{period.newLeadCalls} new leads</span>
                {" · "}
                <span className="text-amber-200">{period.existingCustomerCalls} existing / production customers</span>
              </p>
            )}
          </div>
          <div className="flex gap-4"><span className="text-teal-300">Inbound answered</span><span className="text-sky-300">Outbound attempts</span></div>
        </div>
        {period.days.map(d => {
          const workday = isRowWorkday(d);
          const totalDay = d.inbound_answered + d.outbound;
          const offLabel = d.is_closed ? (d.closure_label || "Closed") : d.is_weekend ? "Weekend" : !workday ? "Off" : null;
          return <div key={d.day} className={"my-2 grid grid-cols-[9rem_1fr_2rem_2rem] items-center gap-2" + (!workday && totalDay === 0 ? " opacity-50" : "")}>
            <span className="flex items-center gap-1.5 truncate">
              <span>{weekdayDateLabel(d.day)}</span>
              {offLabel && <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400" title={offLabel}>{d.is_closed ? "Closed" : "Off"}</span>}
            </span>
            <div className="flex h-3 overflow-hidden rounded bg-slate-800" aria-hidden="true">
              <div className="bg-teal-300" style={{width: d.inbound_answered / peak * 100 + "%"}}/>
              <div className="bg-sky-400" style={{width: d.outbound / peak * 100 + "%"}}/>
            </div>
            <span className="text-right text-teal-200">{d.inbound_answered}<span className="sr-only"> inbound answered</span></span>
            <span className="text-right text-sky-200">{d.outbound}<span className="sr-only"> outbound attempts</span></span>
          </div>;
        })}
        <p className="mt-4 border-t border-white/10 pt-3">
          {period.conversations} outbound conversations · Contact rate uses recorded answers excluding likely voicemail. Conversations require 15 customer words or two turns.
          {" "}Weekends and office closures (metrics.office_closures) are excluded from Days worked so non-working days do not lower daily averages.
        </p>
      </div>
    </div>}
    {feed?.review?.data ? <LeadReview key={String(previous)} data={feed.review.data} weekly={weekly} previous={previous}/> :
      <p role="status">{feed?.review?.status==="error"?"Team lead data unavailable. Refresh to retry.":"Loading team lead data…"}</p>}
  </section>;
}
