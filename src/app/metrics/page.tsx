"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Info } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiErrorState } from "@/components/api-error-state";

interface Rate {
  count: number;
  sampleSize: number;
  percent: number | null;
}

interface SourceMetric {
  source: string;
  totalLeads: number;
  medianFirstTouchMinutes: number | null;
  touchSampleSize: number;
  neverTouchedCount: number;
  neverTouchedPercent: number;
  contactedCount: number;
  contactSampleSize: number;
  contactRate: number | null;
  appointmentSetBroadCount: number;
  appointmentSetBroadSampleSize: number;
  appointmentSetBroadPercent: number;
  appointmentSetStrictCount: number;
  appointmentSetStrictSampleSize: number;
  appointmentSetStrictPercent: number;
}

interface MissedCallMetric {
  line: string;
  missedCount: number;
  inboundCount: number;
  missedPercent: number;
  missedSampleSize: number;
  medianCallbackMinutes: number | null;
  callbackSampleSize: number;
  neverCalledBackCount: number;
  neverCalledBackPercent: number;
  neverCalledBackSampleSize: number;
}

interface MetricsData {
  period: {
    key: string;
    label: string;
    start: string;
    end: string;
    timeZone: string;
  };
  definitions: {
    approvedAt: string;
    cleanLead: string;
    automaticOpeners: string;
    conversation: string;
    appointmentSetBroad: string;
    appointmentSetStrict: string;
    insuranceSold: string;
    businessHours: string;
  };
  funnel: {
    leads: number;
    appointmentSetBroad: Rate;
    appointmentSetStrict: Rate;
    appointmentToSold: Rate;
    insuranceSold: {
      count: number;
      sampleSize: number;
    };
  };
  persistence: {
    neverReachedN: number;
    averageAttempts: number | null;
    buckets: Array<Rate & { label: string }>;
  };
  contact: {
    within7Days: Rate;
    within30Days: Rate;
    medianFirstConversationMinutes: number | null;
    conversationSampleSize: number;
  };
  sources: SourceMetric[];
  missedCalls: MissedCallMetric[];
  appointmentToEstimate: {
    retailRepairs: {
      broad: {
        appointments: number;
        estimateSentCount: number;
        estimateSentPercent: number | null;
        sampleSize: number;
        medianDaysToEstimateSent: number | null;
        timingSampleSize: number;
      };
      strict: {
        appointments: number;
        estimateSentCount: number;
        estimateSentPercent: number | null;
        sampleSize: number;
        medianDaysToEstimateSent: number | null;
        timingSampleSize: number;
      };
    };
    insurance: {
      appointmentSetBroadCount: number;
      appointmentSetStrictCount: number;
      estimateSentPercent: null;
      insuranceSoldCount: number;
      insuranceSoldPercent: number | null;
      insuranceSoldSampleSize: number;
      note: string;
    };
    builtNeverSent: {
      builtCount: number;
      neverSentCount: number;
      neverSentPercent: number | null;
      sampleSize: number;
    };
  };
  coverage: {
    unassigned: Rate;
    answerConnect: {
      total: number;
      businessHoursCount: number;
      businessHoursPercent: number | null;
      businessHoursSampleSize: number;
      afterHoursCount: number;
      afterHoursPercent: number | null;
      afterHoursSampleSize: number;
    };
  };
  salesSummary: {
    estimateRate: Rate;
    staleEstimates14: number;
    staleEstimates90: number;
    soldValue: number;
    billedRevenue: number;
    dataQuality: {
      missingRep: number;
      missingStatus: number;
      sampleSize: number;
    };
  };
  caveats: { missedCalls: string };
}

const PERIODS = [
  { value: "reference", label: "Apr 6 – Oct 6, 2026" },
  { value: "six_months", label: "Last 6 Months" },
  { value: "month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "quarter", label: "This Quarter" },
  { value: "ytd", label: "Year to Date" },
  { value: "week", label: "This Week" },
  { value: "last_week", label: "Last Week" },
];

function formatDuration(minutes: number | null): string {
  if (minutes === null) return "N/A";
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes.toFixed(1)} min`;
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    const remainder = Math.round(minutes % 60);
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  }
  return `${(minutes / 1440).toFixed(1)} days`;
}

function formatRate(value: number | null): string {
  return value === null ? "N/A" : `${value.toFixed(1)}%`;
}

function formatDecimal(value: number | null): string {
  return value === null ? "N/A" : value.toFixed(1);
}

function formatCurrency(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function MetricCard({
  label,
  value,
  sampleSize,
  detail,
  warning,
}: {
  label: string;
  value: string;
  sampleSize?: number;
  detail?: string;
  warning?: boolean;
}) {
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <p className="text-xs font-medium text-[#8b949e]">{label}</p>
      <p
        className={`mt-2 text-2xl font-bold ${
          warning ? "text-[#d29922]" : "text-[#e6edf3]"
        }`}
      >
        {value}
      </p>
      {sampleSize !== undefined && (
        <p className="mt-1 text-xs text-[#8b949e]">N = {sampleSize}</p>
      )}
      {detail && <p className="mt-2 text-xs leading-relaxed text-[#8b949e]">{detail}</p>}
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8 rounded-lg border border-[#30363d] bg-[#0d1117] p-5">
      <h2 className="text-lg font-semibold text-[#e6edf3]">{title}</h2>
      <p className="mt-1 text-sm text-[#8b949e]">{description}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export const DEFAULT_METRICS_PERIOD = "month";

export function LoadingState() {
  return (
    <div className="space-y-6" role="status" aria-live="polite">
      <p className="rounded-md border border-[#388bfd]/40 bg-[#388bfd]/10 px-4 py-3 text-sm font-medium text-[#e6edf3]">
        Loading funnel metrics... this can take ~10s
      </p>
      {[1, 2, 3, 4, 5, 6].map((item) => (
        <Skeleton
          key={item}
          className="h-48 w-full border border-[#484f58] bg-[#30363d]"
        />
      ))}
    </div>
  );
}

export function EmptyMetricsState() {
  return (
    <div
      role="status"
      className="rounded-lg border border-[#30363d] bg-[#161b22] p-5 text-sm text-[#e6edf3]"
    >
      <p className="font-medium">No funnel metrics available for this period.</p>
      <p className="mt-1 text-[#8b949e]">
        Try another date range, or refresh after the next sync.
      </p>
    </div>
  );
}

export default function MetricsPage() {
  const [period, setPeriod] = useState(DEFAULT_METRICS_PERIOD);
  const { data, isLoading, isError, error, refetch } = useQuery<MetricsData>({
    queryKey: ["front-funnel-metrics", period],
    queryFn: async () => {
      const response = await fetch(
        `/api/metrics/front-funnel?period=${encodeURIComponent(period)}`,
        { cache: "no-store" }
      );
      if (response.status === 401) {
        window.location.assign("/login?next=/metrics");
        throw new Error("Unauthorized (HTTP 401)");
      }
      if (!response.ok) {
        throw new Error(
          `Failed to load front-funnel metrics (HTTP ${response.status})`
        );
      }
      return response.json();
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#e6edf3]">Front-Funnel Metrics</h1>
          <p className="mt-2 max-w-3xl text-sm text-[#8b949e]">
            Lead persistence, contact, booking, callback, and estimate handoff using the
            shared clean-lead cohort.
          </p>
        </div>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-[190px] border-[#30363d] bg-[#161b22] text-[#e6edf3]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-[#30363d] bg-[#161b22]">
            {PERIODS.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                className="text-[#e6edf3] focus:bg-[#21262d] focus:text-[#e6edf3]"
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {data && (
        <div className="mb-6 flex gap-3 rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#58a6ff]" />
          <div className="text-xs leading-relaxed text-[#8b949e]">
            <p>Metric definitions approved by Jack on Oct 7, 2026 at 8:08 AM CT.</p>
            <p>{data.definitions.cleanLead}.</p>
            <p>
              {data.definitions.conversation}. {data.definitions.automaticOpeners}.
            </p>
            <p>
              Boundaries use {data.period.timeZone}; current selection: {data.period.label}.
            </p>
          </div>
        </div>
      )}

      {isLoading && <LoadingState />}

      {isError && (
        <ApiErrorState
          title="Front-funnel metrics could not be loaded"
          message={
            error instanceof Error
              ? error.message
              : "The data service did not respond. Try again in a moment."
          }
          onRetry={() => void refetch()}
        />
      )}

      {!isLoading && !isError && !data && <EmptyMetricsState />}

      {data && (
        <>
          <Section
            title="Sales funnel"
            description="Live migration-10 funnel flags for the selected America/Chicago lead cohort."
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <MetricCard
                label="Countable clean leads"
                value={data.funnel.leads.toLocaleString("en-US")}
                detail="Live migration-10 funnel rows"
              />
              <MetricCard
                label="Appointment set (broad)"
                value={formatRate(data.funnel.appointmentSetBroad.percent)}
                sampleSize={data.funnel.appointmentSetBroad.sampleSize}
                detail={`${data.funnel.appointmentSetBroad.count} leads`}
              />
              <MetricCard
                label="Booked through Scheduled status (strict)"
                value={formatRate(data.funnel.appointmentSetStrict.percent)}
                sampleSize={data.funnel.appointmentSetStrict.sampleSize}
                detail={`${data.funnel.appointmentSetStrict.count} leads`}
              />
              <MetricCard
                label="Appointment set (broad) → sold"
                value={formatRate(data.funnel.appointmentToSold.percent)}
                sampleSize={data.funnel.appointmentToSold.sampleSize}
                detail={`${data.funnel.appointmentToSold.count} sold`}
              />
              <MetricCard
                label="Insurance sold"
                value={data.funnel.insuranceSold.count.toLocaleString("en-US")}
                sampleSize={data.funnel.insuranceSold.sampleSize}
                detail={data.definitions.insuranceSold}
              />
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Estimate rate"
                value={formatRate(data.salesSummary.estimateRate.percent)}
                sampleSize={data.salesSummary.estimateRate.sampleSize}
                detail={`${data.salesSummary.estimateRate.count} leads reached Estimate Sent`}
              />
              <MetricCard
                label="Stale estimates"
                value={data.salesSummary.staleEstimates14.toLocaleString("en-US")}
                detail={`${data.salesSummary.staleEstimates90} are 90+ days old`}
                warning={data.salesSummary.staleEstimates14 > 0}
              />
              <MetricCard
                label="Sold value"
                value={formatCurrency(data.salesSummary.soldValue)}
                detail={`Clean billed revenue: ${formatCurrency(data.salesSummary.billedRevenue)}`}
              />
              <MetricCard
                label="Data quality"
                value={
                  data.salesSummary.dataQuality.missingRep +
                    data.salesSummary.dataQuality.missingStatus ===
                  0
                    ? "Clean"
                    : `${data.salesSummary.dataQuality.missingRep + data.salesSummary.dataQuality.missingStatus} flags`
                }
                sampleSize={data.salesSummary.dataQuality.sampleSize}
                detail={`${data.salesSummary.dataQuality.missingRep} no sales rep on job · ${data.salesSummary.dataQuality.missingStatus} missing status`}
                warning={
                  data.salesSummary.dataQuality.missingRep +
                    data.salesSummary.dataQuality.missingStatus >
                  0
                }
              />
            </div>
            <Link
              href="/metrics/stale-estimates"
              className="mt-4 inline-flex text-xs font-medium text-[#58a6ff] hover:underline"
            >
              Review stale estimate jobs →
            </Link>
          </Section>

          <Section
            title="1. Persistence on never-reached leads"
            description="Human outbound calls and non-automated texts before contact. Only leads with a full 30-day observation window are included."
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <MetricCard
                label="Average attempts"
                value={formatDecimal(data.persistence.averageAttempts)}
                sampleSize={data.persistence.neverReachedN}
              />
              {data.persistence.buckets.map((bucket) => (
                <MetricCard
                  key={bucket.label}
                  label={`${bucket.label} attempts`}
                  value={formatRate(bucket.percent)}
                  sampleSize={bucket.sampleSize}
                  detail={`${bucket.count} never-reached leads`}
                />
              ))}
            </div>
          </Section>

          <Section
            title="2. Contact rate"
            description="A real conversation is an incoming text or a completed call of at least 30 seconds."
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <MetricCard
                label="Contact within 7 days"
                value={formatRate(data.contact.within7Days.percent)}
                sampleSize={data.contact.within7Days.sampleSize}
                detail={`${data.contact.within7Days.count} contacted`}
              />
              <MetricCard
                label="Contact within 30 days"
                value={formatRate(data.contact.within30Days.percent)}
                sampleSize={data.contact.within30Days.sampleSize}
                detail={`${data.contact.within30Days.count} contacted`}
              />
              <MetricCard
                label="Median time to first conversation"
                value={formatDuration(data.contact.medianFirstConversationMinutes)}
                sampleSize={data.contact.conversationSampleSize}
              />
            </div>
          </Section>

          <Section
            title="3. Speed, contact, and booking by source"
            description={`${data.definitions.appointmentSetBroad}. ${data.definitions.appointmentSetStrict}.`}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-sm">
                <thead>
                  <tr className="border-b border-[#30363d] text-left text-xs text-[#8b949e]">
                    <th className="pb-3 font-medium">Source</th>
                    <th className="pb-3 text-right font-medium">Leads</th>
                    <th className="pb-3 text-right font-medium">Median first touch</th>
                    <th className="pb-3 text-right font-medium">Never touched</th>
                    <th className="pb-3 text-right font-medium">Contact ≤30d</th>
                    <th className="pb-3 text-right font-medium">
                      Appointment set (broad)
                    </th>
                    <th className="pb-3 text-right font-medium">
                      Booked through Scheduled status (strict)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((source) => (
                    <tr key={source.source} className="border-b border-[#21262d]">
                      <td className="py-3 font-medium text-[#e6edf3]">{source.source}</td>
                      <td className="py-3 text-right font-mono text-[#8b949e]">
                        {source.totalLeads}
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatDuration(source.medianFirstTouchMinutes)}
                        <span className="block text-[10px] text-[#8b949e]">
                          N = {source.touchSampleSize}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(source.neverTouchedPercent)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {source.neverTouchedCount} · N = {source.totalLeads}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(source.contactRate)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {source.contactedCount} · N = {source.contactSampleSize}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(source.appointmentSetBroadPercent)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {source.appointmentSetBroadCount} · N ={" "}
                          {source.appointmentSetBroadSampleSize}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(source.appointmentSetStrictPercent)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {source.appointmentSetStrictCount} · N ={" "}
                          {source.appointmentSetStrictSampleSize}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section
            title="4. Missed calls and callback"
            description="Inbound no-answer calls matched to a clean lead, followed by the next outbound call to that lead."
          >
            <div className="mb-5 flex gap-3 rounded-md border border-[#d29922]/30 bg-[#d29922]/10 p-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#d29922]" />
              <p className="text-xs leading-relaxed text-[#d29922]">
                Lower bound / unverified: {data.caveats.missedCalls}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-[#30363d] text-left text-xs text-[#8b949e]">
                    <th className="pb-3 font-medium">Line</th>
                    <th className="pb-3 text-right font-medium">Missed</th>
                    <th className="pb-3 text-right font-medium">Median callback</th>
                    <th className="pb-3 text-right font-medium">Never called back</th>
                  </tr>
                </thead>
                <tbody>
                  {data.missedCalls.map((line) => (
                    <tr key={line.line} className="border-b border-[#21262d]">
                      <td className="py-3 font-medium text-[#e6edf3]">{line.line}</td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(line.missedPercent)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {line.missedCount} · N = {line.missedSampleSize}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatDuration(line.medianCallbackMinutes)}
                        <span className="block text-[10px] text-[#8b949e]">
                          N = {line.callbackSampleSize}
                        </span>
                      </td>
                      <td className="py-3 text-right text-[#e6edf3]">
                        {formatRate(line.neverCalledBackPercent)}
                        <span className="block text-[10px] text-[#8b949e]">
                          {line.neverCalledBackCount} · N = {line.neverCalledBackSampleSize}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section
            title="5. Appointment to estimate sent"
            description={`${data.definitions.appointmentSetBroad}. ${data.definitions.appointmentSetStrict}.`}
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Appointment set (broad) → Estimate Sent"
                value={formatRate(
                  data.appointmentToEstimate.retailRepairs.broad.estimateSentPercent
                )}
                sampleSize={data.appointmentToEstimate.retailRepairs.broad.sampleSize}
                detail={`${data.appointmentToEstimate.retailRepairs.broad.estimateSentCount} sent`}
              />
              <MetricCard
                label="Booked through Scheduled status (strict) → Estimate Sent"
                value={formatRate(
                  data.appointmentToEstimate.retailRepairs.strict.estimateSentPercent
                )}
                sampleSize={data.appointmentToEstimate.retailRepairs.strict.sampleSize}
                detail={`${data.appointmentToEstimate.retailRepairs.strict.estimateSentCount} sent`}
              />
              <MetricCard
                label="Appointment set (broad): median to Estimate Sent"
                value={
                  data.appointmentToEstimate.retailRepairs.broad
                    .medianDaysToEstimateSent === null
                    ? "N/A"
                    : `${data.appointmentToEstimate.retailRepairs.broad.medianDaysToEstimateSent.toFixed(1)} days`
                }
                sampleSize={
                  data.appointmentToEstimate.retailRepairs.broad.timingSampleSize
                }
              />
              <MetricCard
                label="Booked through Scheduled status (strict): median to Estimate Sent"
                value={
                  data.appointmentToEstimate.retailRepairs.strict
                    .medianDaysToEstimateSent === null
                    ? "N/A"
                    : `${data.appointmentToEstimate.retailRepairs.strict.medianDaysToEstimateSent.toFixed(1)} days`
                }
                sampleSize={
                  data.appointmentToEstimate.retailRepairs.strict.timingSampleSize
                }
              />
              <MetricCard
                label="Built estimates never sent"
                value={formatRate(
                  data.appointmentToEstimate.builtNeverSent.neverSentPercent
                )}
                sampleSize={data.appointmentToEstimate.builtNeverSent.sampleSize}
                detail={`${data.appointmentToEstimate.builtNeverSent.neverSentCount} never sent`}
              />
              <MetricCard
                label="Insurance estimate sent"
                value="N/A"
                sampleSize={
                  data.appointmentToEstimate.insurance.appointmentSetBroadCount
                }
                detail={`${data.appointmentToEstimate.insurance.note}. Appointment set (broad): ${data.appointmentToEstimate.insurance.appointmentSetBroadCount}; Booked through Scheduled status (strict): ${data.appointmentToEstimate.insurance.appointmentSetStrictCount}.`}
              />
              <MetricCard
                label="Insurance sold"
                value={formatRate(
                  data.appointmentToEstimate.insurance.insuranceSoldPercent
                )}
                sampleSize={
                  data.appointmentToEstimate.insurance.insuranceSoldSampleSize
                }
                detail={`${data.appointmentToEstimate.insurance.insuranceSoldCount} sold. ${data.definitions.insuranceSold}.`}
              />
            </div>
          </Section>

          <Section
            title="6. Assignment and AnswerConnect overflow"
            description={data.definitions.businessHours}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <MetricCard
                label="Clean leads with no rep"
                value={formatRate(data.coverage.unassigned.percent)}
                sampleSize={data.coverage.unassigned.sampleSize}
                detail={`${data.coverage.unassigned.count} unassigned`}
              />
              <MetricCard
                label="AnswerConnect during business hours"
                value={formatRate(
                  data.coverage.answerConnect.businessHoursPercent
                )}
                sampleSize={data.coverage.answerConnect.businessHoursSampleSize}
                detail={`${data.coverage.answerConnect.businessHoursCount} calls`}
              />
              <MetricCard
                label="AnswerConnect after hours"
                value={formatRate(data.coverage.answerConnect.afterHoursPercent)}
                sampleSize={data.coverage.answerConnect.afterHoursSampleSize}
                detail={`${data.coverage.answerConnect.afterHoursCount} calls`}
              />
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
