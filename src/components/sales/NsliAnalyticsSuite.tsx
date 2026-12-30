"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiErrorState } from "@/components/api-error-state";
import { InfoTooltip } from "@/components/InfoTooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatNsliCurrency,
  formatNsliPercent,
  type NsliAnalyticsPayload,
  type WindowRollup,
} from "@/lib/nsli-analytics-shared";
import { updatedLabel } from "@/lib/format-updated";

type StageWindow = "matured" | "ytd";

function SampleMeta({
  range,
  n,
  basis,
}: {
  range: string;
  n: number | string;
  basis?: string;
}) {
  return (
    <p className="mt-2 text-[11px] leading-4 text-[#8b949e]">
      <span className="text-[#c9d1d9]">{range}</span>
      <span className="mx-1.5 text-[#484f58]">·</span>
      <span>
        n = {typeof n === "number" ? n.toLocaleString("en-US") : n}
      </span>
      {basis ? (
        <>
          <span className="mx-1.5 text-[#484f58]">·</span>
          <span>{basis}</span>
        </>
      ) : null}
      <span className="mx-1.5 text-[#484f58]">·</span>
      <span>America/Chicago</span>
    </p>
  );
}

function BenchmarkBar({
  value,
  low,
  high,
  format,
}: {
  value: number | null;
  low: number;
  high: number;
  format: (v: number) => string;
}) {
  const max = Math.max(high * 1.35, value ?? 0, low);
  const lowPct = (low / max) * 100;
  const highPct = (high / max) * 100;
  const valuePct = value != null ? Math.min(100, (value / max) * 100) : null;

  return (
    <div className="mt-4">
      <div className="relative h-2.5 rounded-full bg-[#21262d]">
        <div
          className="absolute inset-y-0 rounded-full bg-[#3fb950]/25"
          style={{ left: `${lowPct}%`, width: `${Math.max(0, highPct - lowPct)}%` }}
        />
        {valuePct != null ? (
          <div
            className="absolute top-1/2 h-3.5 w-0.5 -translate-y-1/2 bg-[#e6edf3]"
            style={{ left: `${valuePct}%` }}
            title={format(value!)}
          />
        ) : null}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-[#8b949e]">
        <span>Band {format(low)}–{format(high)}</span>
        <span>{value != null ? `Live ${format(value)}` : "—"}</span>
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return <Skeleton className="h-8 w-28 bg-[#21262d]" />;
}

export function NsliAnalyticsSuite({ excludeWarranty = false }: { excludeWarranty?: boolean }) {
  const [recordType, setRecordType] = useState("ALL");
  const [stageWindow, setStageWindow] = useState<StageWindow>("matured");

  const { data, isLoading, isError, refetch, isFetching } =
    useQuery<NsliAnalyticsPayload & { generatedAt?: string; stale?: boolean }>({
      queryKey: ["sales-nsli-analytics", recordType, excludeWarranty],
      queryFn: async () => {
        const params = new URLSearchParams({ record_type: recordType });
        if (excludeWarranty) params.set("exclude_warranty", "true");
        const res = await fetch(
          `/api/sales/nsli-analytics?${params.toString()}`,
        );
        if (!res.ok) throw new Error("Failed to fetch NSLI analytics");
        return res.json();
      },
      retry: false,
      placeholderData: (previous) => previous,
    });

  const nsliTrend = useMemo(() => {
    if (!data) return [];
    return data.cohortMonthly.map((row) => ({
      month: row.month_label.slice(5),
      monthLabel: row.month_label,
      nsli: row.has_backfill_flag ? null : row.nsli,
      cleanLeads: row.clean_leads,
      isMature: row.is_mature,
      hasBackfill: row.has_backfill_flag,
      isCurrent: row.is_current_month,
      bandLow: data.benchmarks.nsliLow,
      bandHigh: data.benchmarks.nsliHigh,
    }));
  }, [data]);

  const closeTrend = useMemo(() => {
    if (!data) return [];
    return data.closeRateMonthly.map((row) => ({
      month: row.month_label.slice(5),
      monthLabel: row.month_label,
      trueGross: row.true_gross_close_rate_pct,
      protected: row.protected_close_rate_pct,
      isMature: row.is_mature,
      hasBackfill: row.has_backfill_flag,
      heldN: row.held_n,
      cleanLeads: row.clean_leads,
      bandLow: data.benchmarks.trueGrossLowPct,
      bandHigh: data.benchmarks.trueGrossHighPct,
      protectedTarget: data.benchmarks.protectedTargetPct,
    }));
  }, [data]);

  const leadTrend = useMemo(() => {
    if (!data) return [];
    return data.cohortMonthly.map((row) => ({
      month: row.month_label.slice(5),
      monthLabel: row.month_label,
      cleanLeads: row.clean_leads,
      isMature: row.is_mature,
      hasBackfill: row.has_backfill_flag,
    }));
  }, [data]);

  const stage: WindowRollup | null = data
    ? stageWindow === "matured"
      ? data.matured
      : data.ytd
    : null;

  // When an error has occurred and there's no stale data to show, render a
  // compact error card instead of a wall of permanent grey skeleton boxes.
  if (isError && !data) {
    return (
      <section className="mb-10" aria-labelledby="nsli-suite-heading">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#58a6ff]">
          Add-on analytics · independent date windows
        </p>
        <ApiErrorState
          title="NSLI analytics could not be loaded"
          onRetry={() => void refetch()}
        />
      </section>
    );
  }

  return (
    <section className="mb-10" aria-labelledby="nsli-suite-heading">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#58a6ff]">
            Add-on analytics · independent date windows
          </p>
          <h2
            id="nsli-suite-heading"
            className="text-lg font-semibold text-[#e6edf3]"
          >
            NSLI &amp; True Gross Close Rate
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-[#8b949e]">
            These tiles use live <code className="text-[#c9d1d9]">metrics.*</code>{" "}
            monthly views (Central time). They are <span className="text-[#c9d1d9]">not</span>{" "}
            controlled by the Sales Performance period selector above — that selector
            still drives the rep leaderboard, segment chart, and conversion funnel.
            Cohort = outcomes of leads created in-month; period = sales closed in-month
            ÷ leads created in-month. NSLI is dollars; true close rate is a percentage.
          </p>
          {data?.generatedAt && (
            <p className="mt-1 text-[11px] text-[#6e7681]">
              {updatedLabel(data.generatedAt, Boolean(data.stale))}
              {isFetching && data ? " · refreshing…" : ""}
            </p>
          )}
        </div>
        <Select value={recordType} onValueChange={setRecordType}>
          <SelectTrigger className="w-[180px] bg-[#161b22] border-[#30363d] text-[#e6edf3]">
            <SelectValue placeholder="Record type" />
          </SelectTrigger>
          <SelectContent className="bg-[#161b22] border-[#30363d]">
            {(data?.recordTypes ?? ["ALL", "Retail", "Insurance", "Repairs"])
              .filter((t) => t !== "Warranty")
              .map((type) => (
                <SelectItem
                  key={type}
                  value={type}
                  className="text-[#e6edf3] focus:bg-[#21262d] focus:text-[#e6edf3]"
                >
                  {type === "ALL" ? "All record types" : type}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {/* 1. Hero NSLI */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="bg-[#161b22] border-[#30363d] lg:col-span-2">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="Net sales per lead (NSLI)"
              explanation="Average net sales dollars for every clean lead, sold or not. Matured cohort = net_sales_amt ÷ clean_leads where is_mature = true and has_backfill_flag = false. Benchmark band $4,000–$4,500."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                Net sales per lead (NSLI) · Matured Cohort
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <KpiSkeleton />
            ) : (
              <>
                <p className="text-3xl font-bold tabular-nums text-[#e6edf3]">
                  {formatNsliCurrency(data.matured.nsli)}
                </p>
                <SampleMeta
                  range={data.matured.label}
                  n={`${data.matured.nCleanLeads.toLocaleString("en-US")} clean leads · ${data.matured.nNetSold.toLocaleString("en-US")} net sold · ${formatNsliCurrency(data.matured.netSalesAmt)} net sales`}
                  basis="cohort · matured · no backfill"
                />
                <BenchmarkBar
                  value={data.matured.nsli}
                  low={data.benchmarks.nsliLow}
                  high={data.benchmarks.nsliHigh}
                  format={formatNsliCurrency}
                />
              </>
            )}
          </CardContent>
        </Card>

        <Card className="bg-[#161b22] border-[#30363d]">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="Trailing 90-day NSLI"
              explanation="Also NSLI (dollars): net sales closed in the last 90 Central-time days ÷ clean leads created in the same day window. Average net sales dollars for every clean lead, sold or not."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                Trailing 90-day NSLI
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <KpiSkeleton />
            ) : (
              <>
                <p className="text-3xl font-bold tabular-nums text-[#e6edf3]">
                  {formatNsliCurrency(data.trailing90Period.nsli)}
                </p>
                <SampleMeta
                  range={data.trailing90Period.label}
                  n={`${data.trailing90Period.nCleanLeads.toLocaleString("en-US")} leads · ${data.trailing90Period.nNetSold.toLocaleString("en-US")} net sold`}
                  basis={`period · ${data.trailing90Period.daySpan} days`}
                />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mb-4 bg-[#161b22] border-[#30363d]">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-[#e6edf3]">
            Cohort NSLI by month
          </CardTitle>
          <p className="text-[11px] text-[#8b949e]">
            Green band = $4,000–$4,500. Immature months (is_mature = false) are badged.
            Jan backfill months are labeled; period NSLI for those months is never shown.
          </p>
        </CardHeader>
        <CardContent>
          {isLoading || !data ? (
            <Skeleton className="h-[260px] w-full bg-[#21262d]" />
          ) : (
            <>
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={nsliTrend} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#21262d" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: "#8b949e", fontSize: 11 }}
                    axisLine={{ stroke: "#30363d" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#8b949e", fontSize: 11 }}
                    axisLine={{ stroke: "#30363d" }}
                    tickLine={false}
                    tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#21262d",
                      border: "1px solid #30363d",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelFormatter={(_, payload) =>
                      String(payload?.[0]?.payload?.monthLabel ?? "")
                    }
                    formatter={(value, name) => {
                      if (name === "nsli") {
                        return [
                          value == null ? "—" : formatNsliCurrency(Number(value)),
                          "Cohort NSLI",
                        ];
                      }
                      return [value, String(name)];
                    }}
                  />
                  <ReferenceArea
                    y1={data.benchmarks.nsliLow}
                    y2={data.benchmarks.nsliHigh}
                    fill="#3fb950"
                    fillOpacity={0.12}
                    ifOverflow="extendDomain"
                  />
                  <Line
                    type="monotone"
                    dataKey="nsli"
                    name="nsli"
                    stroke="#58a6ff"
                    strokeWidth={2}
                    dot={(props) => {
                      const { cx, cy, payload } = props;
                      if (cx == null || cy == null || payload.nsli == null) {
                        return <g key={`dot-${payload.monthLabel}`} />;
                      }
                      return (
                        <circle
                          key={`dot-${payload.monthLabel}`}
                          cx={cx}
                          cy={cy}
                          r={4}
                          fill={payload.isMature ? "#58a6ff" : "#d29922"}
                          stroke="#0d1117"
                          strokeWidth={1}
                        />
                      );
                    }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.cohortMonthly.map((row) => (
                  <span
                    key={row.month_label}
                    className={`rounded-full border px-2 py-0.5 text-[10px] ${
                      row.has_backfill_flag
                        ? "border-[#f85149]/40 text-[#f85149]"
                        : row.is_mature
                          ? "border-[#30363d] text-[#8b949e]"
                          : "border-[#d29922]/40 text-[#d29922]"
                    }`}
                  >
                    {row.month_label}
                    {row.has_backfill_flag
                      ? " · backfill"
                      : row.is_mature
                        ? " · mature"
                        : " · partial / immature"}
                    {row.is_current_month ? " · current" : ""}
                  </span>
                ))}
              </div>
              <SampleMeta
                range={`as of ${data.asOfDate}`}
                n={`${data.cohortMonthly.length} months · record_type=${data.recordType}`}
                basis="cohort"
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* 2. Close rates side-by-side */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="bg-[#161b22] border-[#30363d]">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="True close rate"
              explanation="Share of clean leads that sold. Lost and no-decision leads count against it. Matured cohort: net_sold_n ÷ clean_leads. Target band 14%–17%."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                True close rate · Net Sold ÷ Clean Leads
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <KpiSkeleton />
            ) : (
              <>
                <p className="text-3xl font-bold tabular-nums text-[#e6edf3]">
                  {formatNsliPercent(data.matured.trueGrossCloseRatePct)}
                </p>
                <SampleMeta
                  range={data.matured.label}
                  n={`${data.matured.nNetSold} / ${data.matured.nCleanLeads} clean leads`}
                  basis="cohort · matured"
                />
                <BenchmarkBar
                  value={data.matured.trueGrossCloseRatePct}
                  low={data.benchmarks.trueGrossLowPct}
                  high={data.benchmarks.trueGrossHighPct}
                  format={(v) => `${v.toFixed(0)}%`}
                />
              </>
            )}
          </CardContent>
        </Card>

        <Card className="bg-[#161b22] border-[#30363d]">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="Protected Close Rate"
              explanation="held_sold_n ÷ held_n (Sold ÷ Held), cohorted by first held appointment month. Target 40%. Shown alongside True Gross — never subtracted from it."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                Protected Close Rate · Sold ÷ Held
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <KpiSkeleton />
            ) : (
              <>
                <p className="text-3xl font-bold tabular-nums text-[#e6edf3]">
                  {formatNsliPercent(data.matured.protectedCloseRatePct)}
                </p>
                <SampleMeta
                  range={data.matured.label}
                  n={`${data.matured.nHeldSold} sold / ${data.matured.nHeld} held`}
                  basis="cohort · matured · 40% target"
                />
                <BenchmarkBar
                  value={data.matured.protectedCloseRatePct}
                  low={data.benchmarks.protectedTargetPct}
                  high={data.benchmarks.protectedTargetPct}
                  format={(v) => `${v.toFixed(0)}%`}
                />
                <p className="mt-3 text-[11px] leading-4 text-[#8b949e]">
                  Jan backfill months can show tiny held samples (e.g. held_n = 4). Those months
                  stay visible in the monthly chart with a backfill badge.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mb-4 bg-[#161b22] border-[#30363d]">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-[#e6edf3]">
            Close rate trend · True Gross vs Protected
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading || !data ? (
            <Skeleton className="h-[260px] w-full bg-[#21262d]" />
          ) : (
            <>
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={closeTrend} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#21262d" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: "#8b949e", fontSize: 11 }}
                    axisLine={{ stroke: "#30363d" }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "#8b949e", fontSize: 11 }}
                    axisLine={{ stroke: "#30363d" }}
                    tickLine={false}
                    domain={[0, "auto"]}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#21262d",
                      border: "1px solid #30363d",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelFormatter={(_, payload) =>
                      String(payload?.[0]?.payload?.monthLabel ?? "")
                    }
                    formatter={(value, name) => [
                      value == null ? "—" : formatNsliPercent(Number(value)),
                      name === "trueGross"
                        ? "True Gross (Net Sold ÷ Clean Leads)"
                        : "Protected (Sold ÷ Held)",
                    ]}
                  />
                  <ReferenceArea
                    y1={data.benchmarks.trueGrossLowPct}
                    y2={data.benchmarks.trueGrossHighPct}
                    fill="#58a6ff"
                    fillOpacity={0.12}
                    ifOverflow="extendDomain"
                  />
                  <Line
                    type="monotone"
                    dataKey="trueGross"
                    name="trueGross"
                    stroke="#58a6ff"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "#58a6ff" }}
                  />
                  <Line
                    type="monotone"
                    dataKey="protected"
                    name="protected"
                    stroke="#3fb950"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={{ r: 3, fill: "#3fb950" }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
              <p className="mt-3 text-[11px] leading-5 text-[#8b949e]">
                Footnote: True Gross currently runs ~31%–32% on matured cohorts vs the 14%–17%
                benchmark band, pending exact LB Capital definition confirmation. Protected
                Close Rate (Sold ÷ Held, 40% target) is shown alongside and is never subtracted
                from True Gross. Blue band = 14%–17% True Gross target.
              </p>
              <SampleMeta
                range={`as of ${data.asOfDate}`}
                n={`${data.closeRateMonthly.length} months`}
                basis="cohort"
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* 3 + 4. Avg job size + Lead volume */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="bg-[#161b22] border-[#30363d]">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="Average Job Size"
              explanation="net_sales_amt ÷ non_zero_sold_n. $0 estimate sold jobs (zero_amount_sold_n) are excluded from the denominator."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                Average Job Size
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <div className="space-y-3">
                <KpiSkeleton />
                <KpiSkeleton />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] text-[#8b949e]">Matured cohort</p>
                  <p className="text-2xl font-bold tabular-nums text-[#e6edf3]">
                    {formatNsliCurrency(data.matured.avgJobSize)}
                  </p>
                  <SampleMeta
                    range={data.matured.label}
                    n={data.matured.nNonZeroSold}
                    basis="non-zero sold"
                  />
                </div>
                <div>
                  <p className="text-[11px] text-[#8b949e]">YTD</p>
                  <p className="text-2xl font-bold tabular-nums text-[#e6edf3]">
                    {formatNsliCurrency(data.ytd.avgJobSize)}
                  </p>
                  <SampleMeta
                    range={data.ytd.label}
                    n={data.ytd.nNonZeroSold}
                    basis="non-zero sold"
                  />
                </div>
              </div>
            )}
            <p className="mt-3 text-[11px] leading-4 text-[#8b949e]">
              Note: $0 estimate sold jobs (
              {isLoading || !data
                ? "…"
                : data.matured.nZeroAmountSold.toLocaleString("en-US")}{" "}
              matured zero-amount) are excluded from the denominator — mostly Repairs.
            </p>
          </CardContent>
        </Card>

        <Card className="bg-[#161b22] border-[#30363d]">
          <CardHeader className="pb-2">
            <InfoTooltip
              label="Lead Volume"
              explanation="clean_leads from the cohort monthly view. Defaults to ALL; use the record-type filter for Retail, Insurance, Repairs, etc. Warranty is excluded."
            >
              <CardTitle className="text-xs font-medium text-[#8b949e]">
                Lead Volume · clean_leads
              </CardTitle>
            </InfoTooltip>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <div className="space-y-3">
                <KpiSkeleton />
                <Skeleton className="h-[140px] w-full bg-[#21262d]" />
              </div>
            ) : (
              <>
                <div className="mb-3 grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-[11px] text-[#8b949e]">Matured</p>
                    <p className="text-2xl font-bold tabular-nums text-[#e6edf3]">
                      {data.matured.nCleanLeads.toLocaleString("en-US")}
                    </p>
                    <SampleMeta range={data.matured.label} n={data.matured.monthCount} basis="months" />
                  </div>
                  <div>
                    <p className="text-[11px] text-[#8b949e]">YTD</p>
                    <p className="text-2xl font-bold tabular-nums text-[#e6edf3]">
                      {data.ytd.nCleanLeads.toLocaleString("en-US")}
                    </p>
                    <SampleMeta range={data.ytd.label} n={data.ytd.monthCount} basis="months" />
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={140}>
                  <ComposedChart data={leadTrend} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                    <XAxis
                      dataKey="month"
                      tick={{ fill: "#8b949e", fontSize: 10 }}
                      axisLine={{ stroke: "#30363d" }}
                      tickLine={false}
                    />
                    <YAxis hide />
                    <Tooltip
                      contentStyle={{
                        background: "#21262d",
                        border: "1px solid #30363d",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                      labelFormatter={(_, payload) =>
                        String(payload?.[0]?.payload?.monthLabel ?? "")
                      }
                      formatter={(value) => [
                        Number(value).toLocaleString("en-US"),
                        "Clean leads",
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="cleanLeads"
                      stroke="#a371f7"
                      fill="#a371f7"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 5. Stage breakdown */}
      <Card className="bg-[#161b22] border-[#30363d]">
        <CardHeader className="pb-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-[#e6edf3]">
                Stage Breakdown
              </CardTitle>
              <p className="mt-1 text-[11px] text-[#8b949e]">
                Funnel counts for the selected cohort window. Toggle matured vs YTD.
              </p>
            </div>
            <div
              role="group"
              aria-label="Stage window"
              className="inline-flex rounded-lg border border-[#30363d] bg-[#0d1117] p-0.5 text-[11px]"
            >
              {(
                [
                  { id: "matured" as const, label: "Matured cohort" },
                  { id: "ytd" as const, label: "YTD" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={stageWindow === opt.id}
                  onClick={() => setStageWindow(opt.id)}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    stageWindow === opt.id
                      ? "bg-[#21262d] text-[#e6edf3]"
                      : "text-[#8b949e] hover:text-[#e6edf3]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading || !stage || !data ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-24 w-full bg-[#21262d]" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  {
                    label: "Leads in",
                    value: stage.nCleanLeads,
                    tip: "clean_leads",
                  },
                  {
                    label: "Estimates out",
                    value: stage.nEstimatesOut,
                    tip: `Floor count of clean leads reaching Estimate Sent / Proposal Sent or Sold. Status-only estimate_status_sent_n = ${stage.nEstimateStatusSent.toLocaleString("en-US")}.`,
                  },
                  {
                    label: "Jobs sold",
                    value: stage.nNetSold,
                    tip: `net_sold_n. Gross sold (before cancels) = ${stage.nGrossSold.toLocaleString("en-US")}.`,
                  },
                  {
                    label: "Cancelled",
                    value: stage.nCanceledSold,
                    tip: "canceled_sold_n — sold jobs later Lost/Dead",
                  },
                ].map((tile) => (
                  <div
                    key={tile.label}
                    className="rounded-lg border border-[#30363d] bg-[#0d1117] px-3 py-3"
                    title={tile.tip}
                  >
                    <p className="text-[11px] text-[#8b949e]">{tile.label}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-[#e6edf3]">
                      {tile.value.toLocaleString("en-US")}
                    </p>
                  </div>
                ))}
              </div>
              <SampleMeta
                range={`${stage.label} (${stage.startDate} → ${stage.endDate})`}
                n={stage.nCleanLeads}
                basis={`${stage.basis} · ${stage.windowKey}`}
              />
              <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className="rounded-lg border border-[#30363d] bg-[#0d1117] px-3 py-3">
                  <p className="text-[11px] font-medium text-[#c9d1d9]">Matured side-by-side</p>
                  <p className="mt-1 text-xs text-[#8b949e]">
                    Leads {data.matured.nCleanLeads.toLocaleString("en-US")} · Estimates{" "}
                    {data.matured.nEstimatesOut.toLocaleString("en-US")} · Sold{" "}
                    {data.matured.nNetSold.toLocaleString("en-US")} (gross{" "}
                    {data.matured.nGrossSold.toLocaleString("en-US")}) · Cancelled{" "}
                    {data.matured.nCanceledSold.toLocaleString("en-US")}
                  </p>
                  <SampleMeta range={data.matured.label} n={data.matured.nCleanLeads} basis="cohort" />
                </div>
                <div className="rounded-lg border border-[#30363d] bg-[#0d1117] px-3 py-3">
                  <p className="text-[11px] font-medium text-[#c9d1d9]">YTD side-by-side</p>
                  <p className="mt-1 text-xs text-[#8b949e]">
                    Leads {data.ytd.nCleanLeads.toLocaleString("en-US")} · Estimates{" "}
                    {data.ytd.nEstimatesOut.toLocaleString("en-US")} · Sold{" "}
                    {data.ytd.nNetSold.toLocaleString("en-US")} (gross{" "}
                    {data.ytd.nGrossSold.toLocaleString("en-US")}) · Cancelled{" "}
                    {data.ytd.nCanceledSold.toLocaleString("en-US")}
                  </p>
                  <SampleMeta range={data.ytd.label} n={data.ytd.nCleanLeads} basis="cohort" />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
