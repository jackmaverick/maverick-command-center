"use client";

import { useState } from "react";
import { ArrowDownToLine, CalendarDays, Check, ShieldCheck, Target, TrendingUp, Users, Zap } from "lucide-react";
import type { MetricId } from "@/lib/inbound-sales-monthly";
import { CountKpi, LizMonthlyCalls, METRIC_LABELS, MonthlySourceMix, PaceChart, RateKpi, TargetStatus, monthLabel, useMonthlyData, type MonthlyState } from "./monthly-views";

const KPIS = [
  { id: "leads", title: "Total inbound leads", unit: "CRM jobs created · proxy", icon: Users, wide: true },
  { id: "booked", title: "Booked rate (strict)", unit: "% of jobs created that month", icon: CalendarDays, wide: false },
  { id: "held", title: "Appointment held rate", unit: "% of appointments due", icon: Check, wide: false },
  { id: "close", title: "Protected Close Rate (Sold ÷ Held)", unit: "% of held opportunities · target 40% (completed appointments)", icon: Target, wide: false },
  { id: "ticket", title: "Avg signed sale ticket", unit: "USD per signed sale · off for now", icon: ArrowDownToLine, wide: false },
  { id: "canceled", title: "Canceled sold job rate", unit: "% of signed jobs", icon: ShieldCheck, wide: false },
  { id: "speed", title: "Speed to lead", unit: "seconds · median", icon: Zap, wide: false },
] as const;

const CHART_METRICS: MetricId[] = ["leads", "booked", "lizTotalCalls", "lizOutbound", "lizOutboundConversations", "lizInboundAnswered"];

function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-white/10 bg-black/20 p-0.5 text-[11px]">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} className={`rounded-md px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-teal-300 ${value === o.id ? "bg-teal-300/15 text-teal-200" : "text-slate-400 hover:text-slate-200"}`}>{o.label}</button>
      ))}
    </div>
  );
}

function Kpi({ k, state }: { k: (typeof KPIS)[number]; state: MonthlyState }) {
  const Icon = k.icon;
  const proxy = k.id === "leads" || k.id === "booked";
  return (
    <div className={`flex min-h-48 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#111a26] p-5 ${k.wide ? "sm:col-span-2" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-slate-200">{k.title}</span>
        <span className="flex items-center gap-2">{proxy ? <span className="rounded-full border border-amber-200/20 bg-amber-200/5 px-2 py-0.5 text-[10px] text-amber-200">Proxy</span> : null}<Icon className="size-4 shrink-0 text-slate-500" aria-hidden="true" /></span>
      </div>
      {k.id === "leads" && <CountKpi metricId="leads" state={state} />}
      {k.id === "booked" && <RateKpi state={state} />}
      {k.id !== "leads" && k.id !== "booked" && (
        <><div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white" aria-label="Unavailable">—</span></div><p className="mt-4 text-[11px] text-slate-400">Not measurable yet · same as Weekly / Daily{k.id === "close" ? " · 40% target is reference only" : ""}</p></>
      )}
      <p className="mt-auto pt-3 text-[11px] text-slate-500">{k.unit}</p>
      {k.id === "leads" && <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">Proxy: CRM jobs created in the month, excluding spam and storm-alert prospects. Includes non-inbound sources and is not deduplicated.</p>}
    </div>
  );
}

export default function MonthlyPacePage() {
  const state = useMonthlyData();
  const [metric, setMetric] = useState<MetricId>("leads");
  const [mode, setMode] = useState<"cumulative" | "daily">("cumulative");
  const [sourceMonth, setSourceMonth] = useState<"thisMonth" | "lastMonth">("thisMonth");
  const ready = state.status === "ready" ? state.data : null;
  const w = ready?.windows;

  return (
    <div className="min-h-screen bg-[#0b1018] text-[#e6edf3]">
      <div className="mx-auto max-w-[1600px] space-y-7 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <header>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em]">
            <span className="text-teal-300">Revenue intelligence</span>
            <span className="text-slate-600">/</span>
            <span className="rounded border border-amber-300/20 bg-amber-300/5 px-2 py-1 text-amber-200">Monthly view · proxies until definitions are approved</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Monthly Pace</h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-400">{w ? `${monthLabel(w.thisStart)}: day ${w.daysElapsed} of ${w.thisDays}. Month to date and projected month-end pace, against last month and the trailing ${w.trailingStarts.length} complete months.` : "Month to date and projected month-end pace, against last month and the trailing 3 complete months."} Months are calendar months, Central time. The same stat definitions as the Weekly / Daily tab.</p>
          <div className="mt-4"><TargetStatus state={state} /></div>
        </header>

        <section aria-labelledby="monthly-kpi-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="monthly-kpi-heading" className="text-sm font-semibold">Monthly performance <span className="ml-2 font-normal text-slate-500">/ seven official KPIs · month to date vs pace</span></h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {KPIS.map((k) => <Kpi key={k.id} k={k} state={state} />)}
          </div>
        </section>

        <LizMonthlyCalls state={state} />

        <section aria-labelledby="pace-heading" className="overflow-hidden rounded-2xl border border-white/10 bg-[#111a26]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5 sm:p-6">
            <div><div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300"><TrendingUp className="size-3.5" aria-hidden="true" /> Daily pace through the month</div><h2 id="pace-heading" className="text-xl font-medium">{METRIC_LABELS[metric]}</h2><p className="mt-1 text-xs text-slate-400">Day of month (1–31), Central time · this month vs last month vs the trailing average</p></div>
            <Toggle label="Chart mode" value={mode} onChange={setMode} options={[{ id: "cumulative", label: "Cumulative" }, { id: "daily", label: "Daily" }]} />
          </div>
          <div className="px-5 pb-5 pt-4 sm:px-6">
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Metric">
              {CHART_METRICS.map((id) => <button key={id} type="button" aria-pressed={metric === id} onClick={() => setMetric(id)} className={`rounded-full border px-3 py-1 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-teal-300 ${metric === id ? "border-teal-300/40 bg-teal-300/10 text-teal-200" : "border-white/10 text-slate-400 hover:text-slate-200"}`}>{METRIC_LABELS[id]}</button>)}
            </div>
            <PaceChart state={state} metricId={metric} mode={mode} />
          </div>
        </section>

        <section aria-labelledby="source-month-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 id="source-month-heading" className="text-sm font-medium">CRM source distribution <span className="ml-2 text-xs font-normal text-slate-400">/ {w ? monthLabel(sourceMonth === "thisMonth" ? w.thisStart : w.lastStart) : "selected month"}{sourceMonth === "thisMonth" && w ? ` · through day ${w.daysElapsed}` : ""}</span></h3>
            <Toggle label="Month" value={sourceMonth} onChange={setSourceMonth} options={[{ id: "thisMonth", label: "This month" }, { id: "lastMonth", label: "Last month" }]} />
          </div>
          <MonthlySourceMix state={state} which={sourceMonth} />
          <p className="mt-5 text-[11px] leading-5 text-slate-400">Spam, test and storm-alert records are filtered out, the same filter as the leads KPI. Only sources with at least one job are shown. Blank sources show as Unknown. Team members&apos; personal referral labels are grouped as Team referral.</p>
        </section>

        <footer className="pb-2 text-[10px] text-slate-500">Maverick Command Center <span className="mx-2 text-slate-700">/</span> Monthly pace</footer>
      </div>
    </div>
  );
}
