"use client";

import { useState } from "react";
import {
  ArrowDownToLine, ArrowRight, CalendarDays, Check, ChevronDown,
  CircleHelp, Clock3, Database, Gauge, Globe, Mail, MessageSquare,
  Phone, Radio, ShieldCheck, Target, TrendingUp, Users, Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { inboundSalesSnapshot as snapshot } from "@/lib/inbound-sales-snapshot";

function HistoricalObservations({ period }: { period: "weekly" | "ytd" }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const trend = snapshot.weeklyTrend;
  const active = trend[hovered ?? trend.length - 1];
  const key = period === "weekly" ? "week" : "ytd";
  const sources = [...snapshot.sources].sort((a, b) => b[key] - a[key]);
  const maxSource = Math.max(...sources.map((source) => source[key]), 1);
  const chartMax = Math.ceil(Math.max(...trend.map((row) => row.all_crm_records)) / 20) * 20;
  const x = (i: number) => 44 + i * (912 / trend.length);
  const y = (value: number) => 258 - value / chartMax * 224;
  const formatWeek = (date: string) => date === "2025-12-29" ? "Jan 1–4 (partial)" : new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <section aria-labelledby="observations-heading" className="overflow-hidden rounded-2xl border border-teal-300/25 bg-gradient-to-br from-[#142b34] via-[#111e2b] to-[#111a26]">
      <div className="border-b border-white/10 p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-300">Historical evidence / partial coverage</span><span className="rounded-full border border-amber-200/20 bg-amber-200/5 px-3 py-1 text-[10px] text-amber-200">Not official inbound KPIs</span></div>
        <h2 id="observations-heading" className="text-xl font-semibold tracking-tight sm:text-2xl">Observed CRM records</h2>
        <p className="mt-2 max-w-4xl text-xs leading-6 text-slate-400">Verified record counts, not a verified inbound funnel. CRM creation is not inquiry arrival; stage observations are not verified held appointments or signed sales. These periods are independent event windows, not matched conversion cohorts. Retrieved Dec 10 from pre-cutoff records; this is a retrospective extraction, not a point-in-time Dec 7 database snapshot.</p>
      </div>
      <div className="grid gap-6 p-5 sm:p-6 xl:grid-cols-[1fr_1.3fr]">
        <div>
          <div className="grid grid-cols-[minmax(0,1fr)_64px_76px] gap-2 border-b border-white/10 pb-3 text-[10px] uppercase tracking-wider text-slate-400"><span>Observed measure</span><span className="text-right">Week</span><span className="text-right">YTD</span></div>
          {snapshot.observations.map((row, index) => <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_64px_76px] items-start gap-2 border-b border-white/[0.06] py-4"><div><h3 className="text-xs font-medium text-slate-200">{row.label}</h3><p className="mt-1 text-[11px] leading-5 text-slate-400">{row.note}</p></div><span className={`text-right font-mono tabular-nums ${index === 0 ? "text-2xl text-teal-200" : "text-lg text-slate-200"}`}>{row.week.toLocaleString("en-US")}</span><span className={`text-right font-mono tabular-nums ${index === 0 ? "text-2xl text-white" : "text-lg text-slate-200"}`}>{row.ytd.toLocaleString("en-US")}</span></div>)}
          <p className="mt-4 rounded-lg border border-amber-200/10 bg-amber-200/[0.03] p-3 text-[11px] leading-5 text-amber-100/75">Do not divide these counts into booked, held, or close rates. Jobs can recur across stages; observation times may lag real transitions. No defensible signed-sales or held-appointment denominator is available.</p>
        </div>
        <div className="min-w-0 rounded-xl border border-white/10 bg-[#0d1722]/75 p-4 sm:p-5">
          <div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-sm font-medium">CRM creations across 49 weeks</h3><p className="mt-1 text-[11px] text-slate-400">Jan 1–Dec 6, 2026 · weekly record counts</p></div><TrendingUp className="size-4 text-teal-300" aria-hidden="true" /></div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[10px] text-slate-400"><span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-teal-300/60" />All CRM creations</span><span className="flex items-center gap-2"><span className="size-2 rounded-sm bg-sky-300" />Website-label subset</span></div>
          <svg viewBox="0 0 980 300" className="mt-3 w-full" role="img" aria-labelledby="crm-chart-title crm-chart-desc">
            <title id="crm-chart-title">Observed weekly CRM creations</title><desc id="crm-chart-desc">49 weekly buckets total 1,364 CRM creations, including 256 website-label records. The first bucket includes January 1 onward only. Each bar includes its exact count in its title; focus a bar for details.</desc>
            {[0, 1, 2, 3, 4].map((step) => { const value = chartMax * step / 4; return <g key={step}><line x1="44" x2="960" y1={y(value)} y2={y(value)} stroke="#334155" strokeDasharray="3 6" opacity="0.6" /><text x="32" y={y(value) + 4} textAnchor="end" fill="#94a3b8" fontSize="12">{value}</text></g>; })}
            {trend.map((row, i) => <g key={row.week_start} tabIndex={0} role="img" aria-label={`${formatWeek(row.week_start)}: ${row.all_crm_records} CRM creations, ${row.website_label_records} website-label subset`} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} className="outline-none"><title>{`${formatWeek(row.week_start)}: ${row.all_crm_records} CRM creations · ${row.website_label_records} website-label subset`}</title><rect x={x(i)} y="24" width="17" height="234" fill="transparent" /><rect x={x(i)} y={y(row.all_crm_records)} width="12" height={258 - y(row.all_crm_records)} rx="2" fill={hovered === i ? "#99f6e4" : "#5eead4"} opacity={hovered === i ? 1 : 0.45} /><rect x={x(i)} y={y(row.website_label_records)} width="12" height={258 - y(row.website_label_records)} rx="2" fill="#7dd3fc" /></g>)}
            {[{ i: 0, label: "Jan" }, { i: 9, label: "Mar" }, { i: 18, label: "May" }, { i: 27, label: "Jul" }, { i: 36, label: "Sep" }, { i: 48, label: "Nov 30" }].map(({ i, label }) => <text key={i} x={x(i)} y="286" fill="#94a3b8" fontSize="12" textAnchor={i === 48 ? "end" : "start"}>{label}</text>)}
          </svg>
          <div aria-live="polite" className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-[11px]"><span className="text-slate-400">Week of {formatWeek(active.week_start)}</span><span className="text-teal-200">{active.all_crm_records} CRM <span className="mx-2 text-slate-600">/</span><span className="text-sky-200">{active.website_label_records} website-label</span></span></div>
          <p className="mt-3 text-[10px] leading-5 text-slate-500">Hover or focus a bar to inspect. The January opening bucket is partial. Website labels are a subset, not an additional series to sum.</p>
        </div>
      </div>
      <div className="border-t border-white/10 p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-medium">CRM source distribution <span className="ml-2 text-xs font-normal text-slate-400">/ {period === "weekly" ? "Nov 30–Dec 6" : "Jan 1–Dec 6"}</span></h3><span className="text-[10px] text-slate-400">Current source labels · not historical attribution</span></div>
        <div className="grid gap-x-8 gap-y-3 md:grid-cols-2 xl:grid-cols-3">{sources.filter((source) => source[key] > 0).map((source) => <div key={source.label}><div className="mb-1.5 flex justify-between gap-3 text-[11px]"><span className="text-slate-300">{source.label}</span><span className="font-mono text-slate-200">{source[key]}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className={`h-full rounded-full ${source.label === "Unknown" ? "bg-amber-200/65" : "bg-teal-300/55"}`} style={{ width: `${source[key] / maxSource * 100}%` }} /></div></div>)}</div>
        <p className="mt-5 text-[11px] leading-5 text-slate-400">Raw records are not spam/test filtered. Current source labels are not versioned as of Dec 7. Website-label subset includes Website, Website - Contact Form, Website Form - JNM, and Roofle; it misses website-origin records with other labels. Team referral names are anonymized.</p>
      </div>
    </section>
  );
}

type Period = "weekly" | "ytd";

const metrics = [
  { id: "leads", title: "Total inbound leads", unit: "unique leads", icon: Users, caption: "The top of the inbound funnel", definition: "Count unique new inbound opportunities created in the reporting period. Deduplicate repeat inquiries; exclude outbound, spam, and existing-job service requests.", needs: "Inbound source mapping + deduplication rules" },
  { id: "booked", title: "Booked rate", unit: "% of inbound leads", icon: CalendarDays, caption: "From inquiry to a scheduled conversation", definition: "Inbound lead cohort with a booked sales appointment ÷ total eligible inbound leads in that cohort. Count a lead once, even if rescheduled.", needs: "Lead identity + appointment booking events" },
  { id: "held", title: "Appointment held rate", unit: "% of appointments due", icon: Check, caption: "Scheduled appointments that actually happen", definition: "Held sales appointments ÷ eligible appointments due in the period. Exclude rescheduled occurrences; canceled appointments and no-shows remain in the denominator.", needs: "Scheduled time + verified appointment outcomes" },
  { id: "close", title: "Close ratio", unit: "% of held opportunities", icon: Target, caption: "Turn qualified conversations into signed work", definition: "Unique signed sales ÷ unique inbound opportunities with a held appointment in the cohort. Attribute sales back to the held-appointment cohort; allow for conversion lag. Liz confirmed that the 40% target is based on completed appointments. Cohort attribution remains a draft implementation choice.", needs: "Held appointments + signed contract events" },
  { id: "ticket", title: "Avg signed sale ticket", unit: "USD per signed sale", icon: ArrowDownToLine, caption: "Contract value at the moment of signing", definition: "Total original signed contract value ÷ unique signed inbound sales in the period. Exclude unsigned estimates and later change orders; treatment of later cancellations needs approval.", needs: "Signed date + original contract value" },
  { id: "canceled", title: "Canceled sold job rate", unit: "% of signed jobs", icon: ShieldCheck, caption: "Protect the quality of the sale", definition: "Signed inbound jobs subsequently canceled ÷ signed inbound jobs in the signing cohort. Follow the cohort through the reporting cutoff; exclude unsold lost opportunities. Cancellation window needs approval.", needs: "Signing cohort + cancellation history" },
  { id: "speed", title: "Speed to lead", unit: "seconds · median", icon: Zap, caption: "Time from inquiry to first human response", definition: "Median elapsed seconds from the first inbound inquiry to the first human response. Exclude automated acknowledgments. Include elapsed after-hours time; show unanswered leads separately once available. Statistic and business-hours policy need approval.", needs: "Inquiry + first human-response timestamps" },
] as const;

const channels = [
  { name: "Phone calls", icon: Phone, need: "Call history starts Jan 27, 2026; inquiry attribution and first human response remain unverified." },
  { name: "Website forms", icon: Globe, need: "Fragmented website submissions, alerts, and Roofle collections overlap; do not sum them." },
  { name: "SMS / messaging", icon: MessageSquare, need: "SMS history starts Jan 27, 2026; new inquiry vs. existing-job traffic is not reconciled." },
  { name: "Email inquiries", icon: Mail, need: "Info mailbox mirror ends May 1, 2026; Liz’s own mailbox is absent from this mirror. Mirrored email is inbound only." },
  { name: "Social / paid leads", icon: Radio, need: "Source labels exist, but complete platform lead identities and historical attribution are unverified." },
];

export default function InboundSalesPage() {
  const [period, setPeriod] = useState<Period>("weekly");
  const [selectedMetric, setSelectedMetric] = useState<string>("leads");
  const selected = metrics.find((metric) => metric.id === selectedMetric)!;
  const isWeekly = period === "weekly";
  const ticks = isWeekly ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Jan", "Mar", "May", "Jul", "Sep", "Nov", "Dec"];

  return (
    <div className="min-h-screen bg-[#0b1018] text-[#e6edf3]">
      <div className="mx-auto max-w-[1600px] space-y-7 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        <header className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em]">
              <span className="text-teal-300">Revenue intelligence</span>
              <span className="text-slate-600">/</span>
              <span className="rounded border border-amber-300/20 bg-amber-300/5 px-2 py-1 text-amber-200">Historical data review · partial coverage</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Inbound Sales Scorecard</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">As of Monday, December 7, 2026 · Central time. Historical CRM evidence is available; official inbound performance remains unverified.</p>
          </div>
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-[#121b27] p-1" role="group" aria-label="Reporting period">
            {(["weekly", "ytd"] as const).map((value) => (
              <Button key={value} variant="ghost" onClick={() => setPeriod(value)} aria-pressed={period === value} className={`flex-1 rounded-lg px-6 text-sm hover:bg-white/10 hover:text-white ${period === value ? "bg-teal-300 text-[#082326] hover:bg-teal-200 hover:text-[#082326]" : "text-slate-400"}`}>
                {value === "weekly" ? "Weekly" : "Year to date"}
              </Button>
            ))}
          </div>
        </header>

        <section aria-label="Reporting schedule and readiness" className="grid gap-4 rounded-2xl border border-white/10 bg-gradient-to-r from-[#142631] to-[#121923] p-5 lg:grid-cols-[1.1fr_1fr_1fr]">
          <div className="flex items-start gap-3">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">{isWeekly ? "Previous completed week" : "Year to date"}</p><p className="mt-1 text-xs leading-5 text-slate-400">{isWeekly ? "Nov 30–Dec 6, 2026 · Central time" : "Jan 1–Dec 6, 2026 · Central time"}</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">Monday 7am Central refresh</p><p className="mt-1 text-xs leading-5 text-slate-400">Planned, not active · for the Monday 10am meeting</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 size-4 shrink-0 text-amber-200" aria-hidden="true" />
            <div><p className="text-sm font-medium">Historical extraction · Dec 10, 2026</p><p className="mt-1 text-xs leading-5 text-slate-400">Retrieved Dec 10 · cutoff Dec 7 at 12:00am Central</p></div>
          </div>
        </section>

        <section aria-labelledby="liz-calls-heading" className="rounded-2xl border border-teal-300/30 bg-[#112731] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-teal-300">Separate current-week snapshot · Dec 7–10, 2026</p><h2 id="liz-calls-heading" className="mt-2 text-xl font-semibold">Liz · Maverick Main answered calls</h2><p className="mt-2 max-w-3xl text-xs leading-5 text-slate-300">Verified Dec 10 from live OpenPhone answeredBy, not the shared line owner. This fixed snapshot covers 40 mirror-discovered inbound call IDs; unsynced calls may be missing. Answered calls are not unique new leads. Not part of the December 7 historical cutoff below.</p></div><div className="text-right"><strong className="text-5xl text-teal-200">28</strong><p className="mt-1 text-xs text-slate-400">answered calls · not auto-refreshing</p></div></div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">{[{day:"Mon 12/7",count:12},{day:"Tue 12/8",count:7},{day:"Wed 12/9",count:7},{day:"Thu 12/10",count:2}].map(({day,count})=><div key={day} className="rounded-lg bg-black/20 p-3"><p className="text-xs text-slate-400">{day}</p><p className="mt-1 text-2xl font-semibold">{count}</p><div className="mt-3 h-1 rounded bg-white/10"><div className="h-1 rounded bg-teal-300" style={{width:`${count/12*100}%`}} /></div></div>)}</div>
          <details className="mt-5 border-t border-white/10 pt-4"><summary className="cursor-pointer text-sm text-teal-200">Jack-approved attribution and appointment evidence</summary><ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5 text-slate-300"><li>Answered call: live OpenPhone records Liz as answeredBy on Maverick Main.</li><li>Booked appointment: JobNimbus activity shows Liz created an appointment-type task. Credit the creator, not the assignee; count each task once.</li><li>Held appointment: matching appointment task checked off, a CompanyCam checklist for that visit, or photos at or around its scheduled time. Match job and appointment; unrelated production photos do not qualify.</li><li>Multiple proofs still represent one appointment. Exact photo/checklist time window remains to be defined. These rules are recorded; automated matching and booking/held totals are not implemented yet.</li></ul></details>
        </section>

        <HistoricalObservations period={period} />

        <section aria-labelledby="scorecard-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="scorecard-heading" className="text-sm font-semibold">{isWeekly ? "Weekly" : "YTD"} performance <span className="ml-2 font-normal text-slate-500">/ seven official KPIs · unverified</span></h2>
            <span className="text-xs text-slate-400">Select a metric to explore its trend</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((metric, index) => {
              const Icon = metric.icon;
              const active = selectedMetric === metric.id;
              return (
                <button type="button" key={metric.id} onClick={() => setSelectedMetric(metric.id)} aria-pressed={active} className={`group relative flex min-h-48 flex-col overflow-hidden rounded-2xl border p-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-300 ${index === 0 ? "sm:col-span-2" : ""} ${active ? "border-teal-300/40 bg-gradient-to-br from-[#18343c] to-[#131e2b]" : "border-white/10 bg-[#111a26] hover:border-white/25 hover:bg-[#162130]"}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-200">{metric.title}</span>
                    <Icon className={`size-4 shrink-0 ${active ? "text-teal-300" : "text-slate-500"}`} aria-hidden="true" />
                  </div>
                  <div className="mt-5 flex items-end gap-3"><span className="text-4xl font-light leading-none text-white" aria-label="Unavailable">—</span><span className="pb-1 text-[11px] text-slate-400">{metric.unit}</span></div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400">Evidence incomplete</span>
                    {metric.id === "close" ? <span className="rounded-full border border-teal-300/20 bg-teal-300/5 px-2 py-0.5 text-teal-200">Target 40%</span> : <span className="text-slate-500">No verified comparison</span>}
                  </div>
                  {index === 0 && <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">A single, deduplicated view across inbound channels. Coverage must be verified before totals can be trusted.</p>}
                </button>
              );
            })}
          </div>
        </section>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
          <section aria-labelledby="trend-heading" className="overflow-hidden rounded-2xl border border-white/10 bg-[#111a26]">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5 sm:p-6">
              <div><div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-teal-300"><TrendingUp className="size-3.5" aria-hidden="true" /> Trend workspace</div><h2 id="trend-heading" className="text-xl font-medium">{selected.title}</h2><p className="mt-1 text-xs text-slate-400">{selected.caption}</p></div>
              <span className="rounded-md border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-400">{isWeekly ? "Daily view" : "Monthly view"} · scaffold</span>
            </div>
            <div className="px-5 pb-5 pt-4 sm:px-6" aria-live="polite">
              <div className="flex items-center justify-between text-[11px] text-slate-500"><span>{selected.unit}</span><span>{isWeekly ? "Planned Mon–Sun reporting" : "Planned calendar-year reporting"}</span></div>
              <div className="relative mt-5 flex h-60 items-center justify-center border-b border-l border-slate-700/50" role="img" aria-label={`${selected.title} ${isWeekly ? "weekly" : "YTD"} chart scaffold. No verified data; no observations are plotted.`}>
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden="true">{[0, 1, 2, 3, 4].map((line) => <div key={line} className="border-t border-dashed border-slate-700/35" />)}</div>
                {selectedMetric === "close" && <div className="absolute inset-x-0 top-[60%] border-t border-dashed border-teal-300/40"><span className="absolute right-1 -top-5 bg-[#111a26] px-1 text-[10px] text-teal-200">40% target · reference only</span></div>}
                <div className="relative mx-4 max-w-xs rounded-xl border border-white/10 bg-[#111a26]/95 px-6 py-5 text-center shadow-xl">
                  <Gauge className="mx-auto mb-3 size-6 text-slate-500" aria-hidden="true" /><p className="text-sm font-medium text-slate-200">Awaiting verified data</p><p className="mt-2 text-xs leading-5 text-slate-400">No official KPI observations plotted. The historical CRM chart above is a separate record-count proxy, not this metric.</p>
                </div>
              </div>
              <div className="mt-3 flex justify-between pl-1 text-[10px] text-slate-500" aria-hidden="true">{ticks.map((tick) => <span key={tick}>{tick}</span>)}</div>
              <div className="mt-6 flex items-start gap-2 rounded-lg bg-white/[0.025] p-3 text-xs leading-5 text-slate-400"><CircleHelp className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span>Empty is intentional, not zero. Historical CRM observations are shown above, but incomplete inbound identity, held evidence, signature history, and response linkage prevent defensible KPI rates.</span></div>
            </div>
          </section>

          <section aria-labelledby="coverage-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2"><h2 id="coverage-heading" className="text-base font-semibold">Channel coverage</h2><span className="size-2 rounded-full bg-amber-200" aria-hidden="true" /></div>
            <p className="mt-2 text-xs leading-5 text-slate-400">Mirror coverage is incomplete. These findings describe the historical extraction, not availability of live channels or absence of leads.</p>
            <div className="mt-4 divide-y divide-white/[0.06]">
              {channels.map(({ name, icon: Icon, need }) => <div key={name} className="flex items-start gap-3 py-3.5"><div className="rounded-lg border border-white/10 bg-white/[0.03] p-2"><Icon className="size-3.5 text-slate-400" aria-hidden="true" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-1"><h3 className="text-xs font-medium">{name}</h3><span className="text-[10px] text-amber-200/90">Partial mirror</span></div><p className="mt-1 text-[11px] leading-4 text-slate-500">{need}</p></div></div>)}
            </div>
            <p className="mt-3 border-t border-white/10 pt-4 text-[11px] leading-5 text-slate-400">Stage history begins Jan 21, 2026; observation timestamps may lag actual transitions. Mirror gaps do not imply no leads existed or that live email is unavailable.</p>
          </section>
        </div>

        <section aria-labelledby="definitions-heading" className="rounded-2xl border border-white/10 bg-[#111a26]">
          <div className="flex flex-col justify-between gap-3 border-b border-white/10 p-5 sm:flex-row sm:items-center sm:p-6">
            <div><h2 id="definitions-heading" className="text-base font-semibold">The rules behind the numbers</h2><p className="mt-1.5 text-xs text-slate-400">Draft assumptions for discussion · expand any metric to review its proposed calculation.</p></div>
            <span className="w-fit rounded-full border border-amber-200/20 bg-amber-200/5 px-3 py-1 text-[10px] font-medium text-amber-200">Not yet approved</span>
          </div>
          <div className="grid px-5 sm:px-6 lg:grid-cols-2 lg:gap-x-8">
            {metrics.map((metric) => <details key={metric.id} className="group border-b border-white/[0.06] py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm text-slate-300 marker:hidden"><span>{metric.title}</span><ChevronDown className="size-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" /></summary><div className="pb-1 pt-3 text-xs leading-6 text-slate-400"><p>{metric.definition}</p><p className="mt-2 text-teal-200/80">Required: {metric.needs}.</p></div></details>)}
          </div>
          <div className="m-5 rounded-xl border border-white/10 bg-[#0d1520] p-4 sm:m-6"><p className="text-xs font-medium text-slate-300">Period & denominator policy · draft</p><p className="mt-2 text-xs leading-6 text-slate-400">Weekly: the previous completed Monday–Sunday in America/Chicago. YTD: January 1 through the same Sunday cutoff. Rates will be recalculated from underlying counts, never averaged across weeks. Cohort-based conversions can mature after the original reporting week; the backfill and freeze policy still needs approval. A missing source or empty denominator displays —, never 0%.</p></div>
        </section>

        <section aria-label="Meeting preparation" className="grid gap-5 rounded-2xl border border-teal-300/15 bg-gradient-to-br from-[#142b30] to-[#111a26] p-5 sm:p-6 lg:grid-cols-[1fr_2fr]">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-medium text-teal-200"><ShieldCheck className="size-4" aria-hidden="true" /> Before this becomes a scorecard</div><h2 className="text-lg font-medium">Agree on the rules.<br />Then trust the trend.</h2><p className="mt-2 text-xs leading-5 text-slate-400">The 40% close target is the only specified benchmark. Other targets remain unset.</p></div>
          <ol className="grid gap-4 sm:grid-cols-3">
            {[{ title: "Confirm definitions", copy: "Approve cohorts, cancellations, attribution, and the speed-to-lead policy." }, { title: "Verify source coverage", copy: "Reconcile remaining intake gaps and link historical CRM observations to verified cohorts." }, { title: "Activate the cadence", copy: "Validate the Monday 7am Central refresh before relying on it in the 10am meeting." }].map((item, index) => <li key={item.title} className="border-t border-teal-300/15 pt-3"><span className="font-mono text-xs text-teal-300/70">0{index + 1}</span><h3 className="mt-2 text-sm font-medium">{item.title}</h3><p className="mt-2 text-xs leading-5 text-slate-400">{item.copy}</p></li>)}
          </ol>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-500"><span>Maverick Command Center <span className="mx-2 text-slate-700">/</span> Inbound sales</span><span className="flex items-center gap-2">Historical review <ArrowRight className="size-3" aria-hidden="true" /> Official KPIs require cohort and source verification</span></footer>
      </div>
    </div>
  );
}
