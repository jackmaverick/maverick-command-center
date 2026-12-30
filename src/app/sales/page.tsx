"use client";

import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiErrorState } from "@/components/api-error-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PeriodSelector } from "@/components/layout/period-selector";
import { ConversionFunnel } from "@/components/ConversionFunnel";
import { InfoTooltip } from "@/components/InfoTooltip";
import { NsliAnalyticsSuite } from "@/components/sales/NsliAnalyticsSuite";
import { RevenuePerEmployee } from "@/components/sales/RevenuePerEmployee";
import { formatCurrency, formatPercent } from "@/lib/dates";
import {
  SNAPSHOT_OUT_OF_DATE_WARNING,
  numbersUpdatedLabel,
} from "@/lib/sales-snapshots-shared";
import { SEGMENTS, CHART_COLORS } from "@/lib/constants";
import type { Segment } from "@/lib/constants";

/* -- Types ---------------------------------------------------------------- */

interface SalesPeriod {
  key: string;
  label: string;
  start: string;
  end: string;
  timeZone?: string;
  basis?: string;
  basisNote?: string;
}

interface CloseRateWindow {
  label: string;
  rangeLabel: string;
  startDate: string;
  endDateExclusive: string;
}

interface SalesSummary {
  totalEstimatesSignedCount: number | null;
  totalEstimatesSignedTotal: number | null;
  totalRevenue: number | null;
  monthlyCloseRate: number | null;
  monthlyCloseRateMonth: string;
  monthlyCloseRateMonthStart: string;
  monthlyCloseSample: { cleanLeads: number; sameMonthNetSold: number } | null;
  protectedCloseRate: number | null;
  protectedCloseSample: { heldN: number; heldSoldN: number } | null;
  trueGrossCloseRate?: number | null;
  closeRateWindow?: CloseRateWindow;
  lifetimeTrueGrossCloseRate: number | null;
  lifetimeTrueGrossSample: { cleanLeads: number; netSold: number };
  trueGrossTargetLowPct: number;
  trueGrossTargetHighPct: number;
  protectedTargetPct: number;
  avgCloseRate: number | null;
  avgCycleTimeDays: number | null;
  cycleSampleN: number | null;
  cycleBasis: string;
  activeReps: number | null;
  totalJobs: number | null;
  totalWon: number | null;
  totalLost: number | null;
  excludedReps?: string[];
}

interface RepData {
  repId: string;
  repName: string;
  totalJobs: number;
  wonJobs: number;
  lostJobs: number;
  closeRate: number;
  avgCycleDays: number | null;
  cycleSampleN: number;
  revenue: number;
  estimatesSignedCount: number;
  estimatesSignedTotal: number;
  segmentCloseRates: Record<string, number>;
}

interface SalesData {
  period: SalesPeriod;
  filters: { segment: string | null; rep: string | null };
  summary: SalesSummary;
  reps: RepData[];
  sectionErrors?: {
    reps?: string;
    signed?: string;
    closeRates?: string;
  };
  generatedAt?: string;
  stale?: boolean;
  snapshotStatus?: {
    lastSuccessfulStartedAt: string | null;
    lastSuccessfulRefreshAt: string | null;
    mayBeOutOfDate: boolean;
  } | null;
}

type SortField =
  | "repName"
  | "totalJobs"
  | "wonJobs"
  | "lostJobs"
  | "closeRate"
  | "revenue"
  | "avgCycleDays";

/** Sales performance segments — Warranty is excluded by standing rule. */
const SALES_SEGMENTS = (
  Object.entries(SEGMENTS) as [Segment, (typeof SEGMENTS)[Segment]][]
).filter(([key]) => key !== "warranty");

function formatCycleDays(days: number | null | undefined): string {
  if (days == null || Number.isNaN(days)) return "—";
  return `${days}d`;
}

function formatCloseRateValue(rate: number | null | undefined): string {
  if (rate == null) return "No data";
  return formatPercent(rate);
}

function closeRateCounts(
  sold: number | undefined,
  total: number | undefined,
): string | null {
  if (sold == null || total == null) return null;
  return `${sold} of ${total} leads`;
}

/* -- Helpers -------------------------------------------------------------- */

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { value: number; name: string; payload?: { fill?: string } }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#21262d] border border-[#30363d] rounded-lg px-3 py-2 text-xs shadow-lg">
      {label && <p className="text-[#8b949e] mb-1">{label}</p>}
      {payload.map((entry, i) => (
        <p key={i} className="text-[#e6edf3]">
          <span
            className="inline-block w-2 h-2 rounded-full mr-1.5"
            style={{ backgroundColor: entry.payload?.fill ?? CHART_COLORS[i] }}
          />
          {entry.name}: {formatPercent(entry.value)}
        </p>
      ))}
    </div>
  );
}

function conversionColor(rate: number): string {
  if (rate >= 80) return "#3fb950";
  if (rate >= 60) return "#58a6ff";
  if (rate >= 40) return "#d29922";
  return "#f85149";
}

function TileRetry({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-[#f85149]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="text-xs font-medium text-[#58a6ff] hover:underline"
      >
        Retry
      </button>
    </div>
  );
}

/* -- Main Component ------------------------------------------------------- */

export default function SalesPage() {
  const [period, setPeriod] = useState("month");
  const [segment, setSegment] = useState<string>("all");
  const [selectedRepId, setSelectedRepId] = useState<string | null>(null);
  const [sortField, setSortField] = useState<SortField>("revenue");
  const [sortAsc, setSortAsc] = useState(false);

  const segmentParam = segment === "all" ? "" : `&segment=${segment}`;

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<SalesData>({
      queryKey: ["sales", period, segment],
      queryFn: async () => {
        const res = await fetch(`/api/sales?period=${period}${segmentParam}`);
        if (!res.ok) throw new Error("Failed to fetch sales data");
        return res.json();
      },
      // Timeouts and heavy cold queries: do not auto-retry from the browser.
      retry: false,
      placeholderData: (previous) => previous,
    });

  const firstLoad = isLoading && !data;
  const showPageError = isError && !data;
  const sectionErrors = data?.sectionErrors;
  const snapshotStartedAt = data?.snapshotStatus?.lastSuccessfulStartedAt;
  const snapshotMayBeOutOfDate = Boolean(data?.snapshotStatus?.mayBeOutOfDate);

  // Sorted reps (null cycle days sort last)
  const sortedReps = useMemo(() => {
    if (!data?.reps) return [];
    const reps = [...data.reps];
    reps.sort((a, b) => {
      const aVal = a[sortField];
      const bVal = b[sortField];
      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortAsc
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }
      const aNum = aVal == null ? null : (aVal as number);
      const bNum = bVal == null ? null : (bVal as number);
      if (aNum == null && bNum == null) return 0;
      if (aNum == null) return 1;
      if (bNum == null) return -1;
      return sortAsc ? aNum - bNum : bNum - aNum;
    });
    return reps;
  }, [data, sortField, sortAsc]);

  const selectedRep = useMemo(() => {
    if (!data?.reps) return null;
    if (selectedRepId)
      return data.reps.find((r) => r.repId === selectedRepId) ?? null;
    return sortedReps[0] ?? null;
  }, [data, selectedRepId, sortedReps]);

  // Chart data — Warranty category removed (always excluded from /sales).
  const segmentChartData = useMemo(() => {
    if (!data?.reps) return [];
    return SALES_SEGMENTS.map(([segKey, seg]) => {
      const entry: Record<string, string | number> = {
        segment: seg.label,
      };
      data.reps.forEach((rep) => {
        entry[rep.repName] = rep.segmentCloseRates[segKey] ?? 0;
      });
      return entry;
    });
  }, [data]);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  }

  function SortArrow({ field }: { field: SortField }) {
    if (sortField !== field) return null;
    return (
      <span className="ml-1 text-[#58a6ff]">{sortAsc ? "\u2191" : "\u2193"}</span>
    );
  }

  const closeWindow = data?.summary.closeRateWindow;
  const closeRangeLabel =
    closeWindow?.rangeLabel ?? data?.summary.monthlyCloseRateMonth ?? "";
  const trueGrossRate =
    data?.summary.trueGrossCloseRate ?? data?.summary.monthlyCloseRate ?? null;
  const trueGrossSample = data?.summary.monthlyCloseSample;
  const protectedSample = data?.summary.protectedCloseSample;

  const kpis: Array<{
    label: string;
    explanation: string;
    value: string | null;
    detail: string | null;
    sectionError?: string;
    emptyIsNoData?: boolean;
  }> = [
    {
      label: "Total Estimates Signed",
      explanation: data
        ? `Count and $ of Approved/Invoiced estimates signed in ${data.period.label} (America/Chicago). Timestamp = COALESCE(date_signed, jn_date_status_change). Not invoice/cash revenue.`
        : "Count and $ of Approved/Invoiced estimates signed in the selected period (estimate-signed accrual).",
      value:
        data?.summary.totalEstimatesSignedTotal != null
          ? formatCurrency(data.summary.totalEstimatesSignedTotal)
          : null,
      detail:
        data?.summary.totalEstimatesSignedCount != null
          ? `${data.summary.totalEstimatesSignedCount} signed`
          : null,
      sectionError: sectionErrors?.signed,
    },
    {
      label: "True close rate",
      explanation: data
        ? `Share of clean leads created in ${closeWindow?.label ?? data.period.label} (${closeRangeLabel}) that also sold in that window. Lost and no-decision leads count against it. Target ${data.summary.trueGrossTargetLowPct}–${data.summary.trueGrossTargetHighPct}%.`
        : "Share of clean leads that sold in the selected period. Lost and no-decision leads count against it.",
      value:
        sectionErrors?.closeRates
          ? null
          : data
            ? formatCloseRateValue(trueGrossRate)
            : null,
      detail: data
        ? [
            closeRangeLabel,
            closeRateCounts(
              trueGrossSample?.sameMonthNetSold,
              trueGrossSample?.cleanLeads,
            ),
          ]
            .filter(Boolean)
            .join(" · ")
        : null,
      sectionError: sectionErrors?.closeRates,
      emptyIsNoData: true,
    },
    {
      label: "Protected close rate",
      explanation: data
        ? `Sold ÷ jobs first held in ${closeWindow?.label ?? data.period.label} (${closeRangeLabel}). Each job once. Target ${data.summary.protectedTargetPct}%.`
        : "Sold ÷ jobs first held in the selected period (each job once).",
      value:
        sectionErrors?.closeRates
          ? null
          : data
            ? formatCloseRateValue(data.summary.protectedCloseRate)
            : null,
      detail: data
        ? [
            closeRangeLabel,
            protectedSample
              ? `${protectedSample.heldSoldN} of ${protectedSample.heldN} held`
              : null,
            `target ${data.summary.protectedTargetPct}%`,
          ]
            .filter(Boolean)
            .join(" · ")
        : null,
      sectionError: sectionErrors?.closeRates,
      emptyIsNoData: true,
    },
    {
      label: "Avg Cycle Time",
      explanation: data
        ? `${data.summary.cycleBasis} Period: ${data.period.label}. Sample n=${data.summary.cycleSampleN ?? 0}.`
        : "Average days from job created_at to sold_at (else first signed estimate). Negatives and ≥365-day outliers excluded.",
      value:
        data?.summary.avgCycleTimeDays != null
          ? `${data.summary.avgCycleTimeDays} days`
          : data && !sectionErrors?.reps
            ? "—"
            : null,
      detail:
        data?.summary.cycleSampleN != null && data.summary.cycleSampleN > 0
          ? `n=${data.summary.cycleSampleN} · created→sold/signed`
          : data && !sectionErrors?.reps
            ? "No closed/signed jobs in period"
            : null,
      sectionError: sectionErrors?.reps,
    },
    {
      label: "Active Reps",
      explanation:
        "Sales reps with at least one signed estimate or sold job in this period. Jose Franco (production/field) excluded from rep-level metrics.",
      value:
        data?.summary.activeReps != null
          ? String(data.summary.activeReps)
          : null,
      detail: data?.summary.excludedReps?.length
        ? `Excludes ${data.summary.excludedReps.join(", ")}`
        : null,
      sectionError: sectionErrors?.reps && sectionErrors?.signed
        ? sectionErrors.reps
        : undefined,
    },
  ];

  return (
    <div>
      {/* ---- Section 1: Header ------------------------------------------ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-[#e6edf3] mb-1">
            Sales Performance
          </h1>
          <p className="text-sm text-[#8b949e]">
            Per-rep metrics — estimates signed, close rates, and cycle times.
            Jose Franco excluded from rep rollups. Warranty jobs excluded.
          </p>
          {data?.period?.basisNote && (
            <p className="text-[11px] text-[#6e7681] mt-1 max-w-xl">
              {data.period.basisNote}
            </p>
          )}
          {snapshotStartedAt && (
            <p className="text-[11px] text-[#6e7681] mt-1">
              {numbersUpdatedLabel(snapshotStartedAt)}
              {isFetching && !firstLoad ? " · refreshing…" : ""}
            </p>
          )}
          {snapshotMayBeOutOfDate && (
            <p role="status" className="text-[11px] text-amber-300 mt-1">
              {SNAPSHOT_OUT_OF_DATE_WARNING}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Period"
            className="inline-flex rounded-lg border border-[#30363d] bg-[#0d1117] p-0.5 text-[12px]"
          >
            {(
              [
                { id: "week", label: "This Week" },
                { id: "month", label: "This Month" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={period === opt.id}
                onClick={() => setPeriod(opt.id)}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  period === opt.id
                    ? "bg-[#21262d] text-[#e6edf3]"
                    : "text-[#8b949e] hover:text-[#e6edf3]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Select value={segment} onValueChange={setSegment}>
            <SelectTrigger className="w-[160px] bg-[#161b22] border-[#30363d] text-[#e6edf3]">
              <SelectValue placeholder="All Segments" />
            </SelectTrigger>
            <SelectContent className="bg-[#161b22] border-[#30363d]">
              <SelectItem
                value="all"
                className="text-[#e6edf3] focus:bg-[#21262d] focus:text-[#e6edf3]"
              >
                All Segments
              </SelectItem>
              {SALES_SEGMENTS.map(([key, seg]) => (
                <SelectItem
                  key={key}
                  value={key}
                  className="text-[#e6edf3] focus:bg-[#21262d] focus:text-[#e6edf3]"
                >
                  {seg.icon} {seg.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <PeriodSelector value={period} onChange={setPeriod} />
        </div>
      </div>

      {showPageError && (
        <div className="mb-6">
          <ApiErrorState
            title="Sales data could not be loaded"
            onRetry={() => void refetch()}
          />
        </div>
      )}

      {!showPageError && (isError || sectionErrors) && data && (
        <div className="mb-6">
          <ApiErrorState
            title="Some sales sections failed to load"
            message={
              sectionErrors
                ? Object.values(sectionErrors).join(" · ")
                : "Showing the last good data. Retry to refresh."
            }
            onRetry={() => void refetch()}
          />
        </div>
      )}

      {/* ---- Section 2: Summary KPIs ------------------------------------ */}
      {!showPageError && (
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4 mb-8">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="bg-[#161b22] border-[#30363d]">
            <CardHeader className="pb-2">
              <InfoTooltip label={kpi.label} explanation={kpi.explanation}>
                <CardTitle className="text-xs font-medium text-[#8b949e]">
                  {kpi.label}
                </CardTitle>
              </InfoTooltip>
            </CardHeader>
            <CardContent>
              {firstLoad ? (
                <Skeleton className="h-8 w-24 bg-[#21262d]" />
              ) : kpi.sectionError ? (
                <TileRetry
                  message="Failed to load"
                  onRetry={() => void refetch()}
                />
              ) : kpi.value == null ? (
                <p className="text-2xl font-bold text-[#8b949e]">No data</p>
              ) : (
                <>
                  <p
                    className={`text-2xl font-bold tabular-nums ${
                      kpi.value === "No data"
                        ? "text-[#8b949e]"
                        : "text-[#e6edf3]"
                    }`}
                  >
                    {kpi.value}
                  </p>
                  {kpi.detail && (
                    <p className="text-[11px] text-[#6e7681] mt-1">
                      {kpi.detail}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      )}

      {/* ---- NSLI & True Gross suite (add-only; independent date windows) */}
      <RevenuePerEmployee />
      <NsliAnalyticsSuite excludeWarranty />

      {/* ---- Section 3: Rep Leaderboard Table --------------------------- */}
      <Card className="bg-[#161b22] border-[#30363d] mb-6">
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-[#e6edf3]">
            Rep Leaderboard
          </CardTitle>
        </CardHeader>
        <CardContent>
          {firstLoad ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-5 w-28 bg-[#21262d]" />
                  {[1, 2, 3, 4, 5, 6].map((j) => (
                    <Skeleton
                      key={j}
                      className="h-5 w-14 bg-[#21262d] ml-auto"
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : sectionErrors?.reps && sortedReps.length === 0 ? (
            <TileRetry
              message={sectionErrors.reps}
              onRetry={() => void refetch()}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="border-[#30363d] hover:bg-transparent">
                  {(
                    [
                      {
                        field: "repName" as SortField,
                        label: "Rep Name",
                        align: "left",
                      },
                      {
                        field: "totalJobs" as SortField,
                        label: "Total Jobs",
                        align: "right",
                      },
                      {
                        field: "wonJobs" as SortField,
                        label: "Won",
                        align: "right",
                      },
                      {
                        field: "lostJobs" as SortField,
                        label: "Lost",
                        align: "right",
                      },
                      {
                        field: "closeRate" as SortField,
                        label: "Close Rate",
                        align: "right",
                      },
                      {
                        field: "revenue" as SortField,
                        label: "Estimates Signed $",
                        align: "right",
                      },
                      {
                        field: "avgCycleDays" as SortField,
                        label: "Avg Cycle Days",
                        align: "right",
                      },
                    ] as const
                  ).map((col) => (
                    <TableHead
                      key={col.field}
                      className={`text-[#8b949e] cursor-pointer select-none hover:text-[#e6edf3] transition-colors ${
                        col.align === "right" ? "text-right" : "text-left"
                      }`}
                      onClick={() => handleSort(col.field)}
                      title={
                        col.field === "avgCycleDays"
                          ? "Average days from job created_at to sold_at (else first signed estimate). — when no closed/signed jobs."
                          : col.field === "revenue"
                            ? "Sum of Approved/Invoiced estimate totals signed in period"
                            : undefined
                      }
                    >
                      {col.label}
                      <SortArrow field={col.field} />
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedReps.map((rep) => {
                  const isSelected = selectedRep?.repId === rep.repId;
                  return (
                    <TableRow
                      key={rep.repId}
                      className={`border-[#21262d] cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#58a6ff]/10 hover:bg-[#58a6ff]/15"
                          : "hover:bg-[#21262d]"
                      }`}
                      onClick={() => setSelectedRepId(rep.repId)}
                    >
                      <TableCell className="font-medium text-[#e6edf3]">
                        {rep.repName}
                        {isSelected && (
                          <span className="ml-2 inline-block w-1.5 h-1.5 rounded-full bg-[#58a6ff]" />
                        )}
                      </TableCell>
                      <TableCell className="text-right text-[#e6edf3] tabular-nums">
                        {rep.totalJobs}
                      </TableCell>
                      <TableCell className="text-right text-green-400 tabular-nums">
                        {rep.wonJobs}
                      </TableCell>
                      <TableCell className="text-right text-red-400 tabular-nums">
                        {rep.lostJobs}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <span style={{ color: conversionColor(rep.closeRate) }}>
                          {formatPercent(rep.closeRate)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-[#e6edf3] font-medium tabular-nums">
                        {formatCurrency(
                          rep.estimatesSignedTotal ?? rep.revenue,
                        )}
                        {rep.estimatesSignedCount > 0 && (
                          <span className="block text-[10px] font-normal text-[#6e7681]">
                            n={rep.estimatesSignedCount}
                          </span>
                        )}
                      </TableCell>
                      <TableCell
                        className="text-right text-[#8b949e] tabular-nums"
                        title={
                          rep.avgCycleDays != null
                            ? `n=${rep.cycleSampleN} · created_at → sold_at / signed estimate`
                            : "No closed/signed jobs with valid cycle days in this period"
                        }
                      >
                        {formatCycleDays(rep.avgCycleDays)}
                        {rep.avgCycleDays != null && rep.cycleSampleN > 0 && (
                          <span className="block text-[10px] text-[#6e7681]">
                            n={rep.cycleSampleN}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {sortedReps.length === 0 && (
                  <TableRow className="border-[#21262d]">
                    <TableCell
                      colSpan={7}
                      className="text-center text-[#8b949e] py-8"
                    >
                      No data
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ---- Section 4: Segment Close Rate Grid ------------------------- */}
      <Card className="bg-[#161b22] border-[#30363d] mb-6">
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-[#e6edf3]">
            Close Rate by Segment
          </CardTitle>
        </CardHeader>
        <CardContent>
          {firstLoad ? (
            <Skeleton className="h-[280px] w-full bg-[#21262d]" />
          ) : sectionErrors?.reps && sortedReps.length === 0 ? (
            <TileRetry
              message={sectionErrors.reps}
              onRetry={() => void refetch()}
            />
          ) : sortedReps.length === 0 ? (
            <div className="flex items-center justify-center h-[280px]">
              <p className="text-sm text-[#8b949e]">No data</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart
                data={segmentChartData}
                margin={{ top: 10, right: 10, bottom: 10, left: 10 }}
              >
                <XAxis
                  dataKey="segment"
                  tick={{ fill: "#8b949e", fontSize: 11 }}
                  axisLine={{ stroke: "#30363d" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "#8b949e", fontSize: 11 }}
                  axisLine={{ stroke: "#30363d" }}
                  tickLine={false}
                  domain={[0, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ fill: "rgba(88,166,255,0.08)" }}
                />
                <Legend
                  verticalAlign="top"
                  height={32}
                  formatter={(value: string) => (
                    <span className="text-xs text-[#8b949e]">{value}</span>
                  )}
                />
                {data!.reps.map((rep, i) => (
                  <Bar
                    key={rep.repId}
                    dataKey={rep.repName}
                    name={rep.repName}
                    fill={CHART_COLORS[i % CHART_COLORS.length]}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={32}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* ---- Section 5: Status-to-Status Conversions --- */}
      <ConversionFunnel
        period={period}
        segment={segment === "all" ? undefined : segment}
        excludeWarranty
      />
      <div className="mb-6" />
    </div>
  );
}
