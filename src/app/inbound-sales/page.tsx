"use client";

import { useState } from "react";
import {
  ArrowDownToLine, ArrowRight, CalendarDays, Check, ChevronDown,
  CircleHelp, Clock3, Database, Gauge, Globe, Mail, MessageSquare,
  Phone, Radio, ShieldCheck, Target, TrendingUp, Users, Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";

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
  { name: "Phone calls", icon: Phone, need: "Call attribution & first response" },
  { name: "Website forms", icon: Globe, need: "Form submission & source tags" },
  { name: "SMS / messaging", icon: MessageSquare, need: "New inquiry vs. existing conversation" },
  { name: "Email inquiries", icon: Mail, need: "Inbound intent & response matching" },
  { name: "Social / paid leads", icon: Radio, need: "Platform lead IDs & attribution" },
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
              <span className="rounded border border-amber-300/20 bg-amber-300/5 px-2 py-1 text-amber-200">UI preview · no live data</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Inbound Sales Scorecard</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">One meeting. The whole inbound journey. A shared view of demand, conversion, and the quality of every signed sale.</p>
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
            <div><p className="text-sm font-medium">{isWeekly ? "Previous completed week" : "Year to date"}</p><p className="mt-1 text-xs leading-5 text-slate-400">{isWeekly ? "Monday–Sunday · Central time · planned" : "January 1 through last completed Sunday · planned"}</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
            <div><p className="text-sm font-medium">Monday 7am Central refresh</p><p className="mt-1 text-xs leading-5 text-slate-400">Planned, not active · for the Monday 10am meeting</p></div>
          </div>
          <div className="flex items-start gap-3">
            <Database className="mt-0.5 size-4 shrink-0 text-amber-200" aria-hidden="true" />
            <div><p className="text-sm font-medium">Sources not connected</p><p className="mt-1 text-xs leading-5 text-slate-400">No verified refresh yet · definitions awaiting approval</p></div>
          </div>
        </section>

        <section aria-labelledby="scorecard-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="scorecard-heading" className="text-sm font-semibold">{isWeekly ? "Weekly" : "YTD"} performance <span className="ml-2 font-normal text-slate-500">/ seven signals that matter</span></h2>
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
                    <span className="text-slate-400">Source not connected</span>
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
                  <Gauge className="mx-auto mb-3 size-6 text-slate-500" aria-hidden="true" /><p className="text-sm font-medium text-slate-200">Awaiting verified data</p><p className="mt-2 text-xs leading-5 text-slate-400">No observations plotted. Connect and validate the source before reading a trend.</p>
                </div>
              </div>
              <div className="mt-3 flex justify-between pl-1 text-[10px] text-slate-500" aria-hidden="true">{ticks.map((tick) => <span key={tick}>{tick}</span>)}</div>
              <div className="mt-6 flex items-start gap-2 rounded-lg bg-white/[0.025] p-3 text-xs leading-5 text-slate-400"><CircleHelp className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span>Empty is intentional, not zero. This preview contains no sample statistics, inferred results, or live integrations.</span></div>
            </div>
          </section>

          <section aria-labelledby="coverage-heading" className="rounded-2xl border border-white/10 bg-[#111a26] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2"><h2 id="coverage-heading" className="text-base font-semibold">Channel coverage</h2><span className="size-2 rounded-full bg-amber-200" aria-hidden="true" /></div>
            <p className="mt-2 text-xs leading-5 text-slate-400">Proposed intake channels, not a verified inventory. Every source below still needs mapping.</p>
            <div className="mt-4 divide-y divide-white/[0.06]">
              {channels.map(({ name, icon: Icon, need }) => <div key={name} className="flex items-start gap-3 py-3.5"><div className="rounded-lg border border-white/10 bg-white/[0.03] p-2"><Icon className="size-3.5 text-slate-400" aria-hidden="true" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-1"><h3 className="text-xs font-medium">{name}</h3><span className="text-[10px] text-amber-200/90">Not connected</span></div><p className="mt-1 text-[11px] leading-4 text-slate-500">{need}</p></div></div>)}
            </div>
            <p className="mt-3 border-t border-white/10 pt-4 text-[11px] leading-5 text-slate-400">Referral and other inbound sources: classification pending. Unmapped leads must remain visible, not silently excluded.</p>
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
            {[{ title: "Confirm definitions", copy: "Approve cohorts, cancellations, attribution, and the speed-to-lead policy." }, { title: "Verify source coverage", copy: "Connect intake and CRM events; reconcile a completed week against the source." }, { title: "Activate the cadence", copy: "Validate the Monday 7am Central refresh before relying on it in the 10am meeting." }].map((item, index) => <li key={item.title} className="border-t border-teal-300/15 pt-3"><span className="font-mono text-xs text-teal-300/70">0{index + 1}</span><h3 className="mt-2 text-sm font-medium">{item.title}</h3><p className="mt-2 text-xs leading-5 text-slate-400">{item.copy}</p></li>)}
          </ol>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[10px] text-slate-500"><span>Maverick Command Center <span className="mx-2 text-slate-700">/</span> Inbound sales</span><span className="flex items-center gap-2">Preview only <ArrowRight className="size-3" aria-hidden="true" /> Source verification required before operational use</span></footer>
      </div>
    </div>
  );
}
