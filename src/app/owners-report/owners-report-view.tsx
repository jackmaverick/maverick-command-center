"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ExternalLink, RefreshCw } from "lucide-react";
import { ApiErrorState } from "@/components/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatPercent } from "@/lib/dates";
import type {
  OwnersReportActivityLogRow,
  OwnersReportIdeaRow,
  OwnersReportLeadSourceRow,
  OwnersReportResponse,
} from "@/app/api/owners-report/route";
import type { OwnersReportWindowKey } from "@/lib/owners-report";

const TZ = "America/Chicago";
const REFRESH_MS = 60_000;

const WINDOW_OPTIONS: { key: OwnersReportWindowKey; label: string }[] = [
  { key: "wtd", label: "WTD" },
  { key: "mtd", label: "MTD" },
  { key: "qtd", label: "QTD" },
  { key: "ytd", label: "YTD" },
  { key: "custom", label: "Custom" },
];

type SortKey =
  | "ideaId"
  | "spend"
  | "leads"
  | "soldJobs"
  | "revenue"
  | "finalGrossProfit"
  | "roi"
  | "cpl"
  | "cps";

function formatCT(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatRoi(roi: number | null): string {
  return roi == null ? "—" : `${roi.toFixed(2)}x`;
}

function formatMoneyOrDash(value: number | null | undefined): string {
  if (value == null) return "—";
  return formatCurrency(value);
}

function Stat({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  detail?: string;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
      <p className="text-xs uppercase tracking-wide text-[#6e7681]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone ?? "text-[#e6edf3]"}`}>
        {value}
      </p>
      {detail && <p className="mt-1 text-xs text-[#8b949e]">{detail}</p>}
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-20 bg-[#21262d]" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-24 bg-[#21262d]" />
        ))}
      </div>
      <Skeleton className="h-64 bg-[#21262d]" />
    </div>
  );
}

function IdeaDrillDown({ idea }: { idea: OwnersReportIdeaRow }) {
  return (
    <div className="space-y-4 border-t border-[#21262d] bg-[#0d1117] px-3 py-4">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[#6e7681]">
          Bot activity log
        </h3>
        {idea.activityLog.length === 0 ? (
          <p className="mt-2 text-sm text-[#8b949e]">No bot activity in this window.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {idea.activityLog.map((row) => (
              <li
                key={row.id}
                className="rounded border border-[#30363d] bg-[#161b22] px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium text-[#e6edf3]">
                    {row.botName} · {row.activityType}
                  </span>
                  <span className="text-xs text-[#8b949e]">
                    {formatCT(row.launchedAt)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#8b949e]">
                  {row.channel}
                  {row.volume != null ? ` · vol ${row.volume}` : ""}
                  {row.spend > 0 ? ` · ${formatCurrency(row.spend)} (${row.spendStatus})` : ""}
                  {row.vendorRef ? ` · ${row.vendorRef}` : ""}
                </p>
                {row.summary && (
                  <p className="mt-1 text-sm text-[#e6edf3]">{row.summary}</p>
                )}
                {row.evidence.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {row.evidence.map((ev) => (
                      <a
                        key={ev.url}
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#58a6ff] hover:underline"
                      >
                        {ev.label.length > 48 ? `${ev.label.slice(0, 48)}…` : ev.label}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[#6e7681]">
          Attributed jobs
        </h3>
        {idea.attributedJobs.length === 0 ? (
          <p className="mt-2 text-sm text-[#8b949e]">
            No attributed jobs in this window.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-[#21262d] rounded border border-[#30363d]">
            {idea.attributedJobs.map((job) => (
              <li
                key={job.jobJnid}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span className="text-[#e6edf3]">{job.label}</span>
                <span className="font-mono text-xs text-[#8b949e]">
                  {job.sold
                    ? `${formatCurrency(job.soldValue)}${
                        job.finalGrossProfit != null
                          ? ` · GP ${formatCurrency(job.finalGrossProfit)}`
                          : " · GP pending"
                      }`
                    : "Open"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function IdeasTable({ ideas }: { ideas: OwnersReportIdeaRow[] }) {
  const [sortKey, setSortKey] = useState<SortKey>("spend");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expanded, setExpanded] = useState<string | null>(null);

  const sorted = useMemo(() => {
    const copy = [...ideas];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const aNull = av == null;
      const bNull = bv == null;
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        return sortDir === "asc"
          ? av.localeCompare(bv)
          : bv.localeCompare(av);
      }
      const an = Number(av);
      const bn = Number(bv);
      return sortDir === "asc" ? an - bn : bn - an;
    });
    return copy;
  }, [ideas, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "ideaId" ? "asc" : "desc");
    }
  }

  function SortHeader({
    label,
    column,
    align = "right",
  }: {
    label: string;
    column: SortKey;
    align?: "left" | "right";
  }) {
    const active = sortKey === column;
    return (
      <th
        className={`px-3 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}
      >
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 hover:text-[#e6edf3] ${
            active ? "text-[#e6edf3]" : "text-[#6e7681]"
          }`}
        >
          {label}
          {active ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
        </button>
      </th>
    );
  }

  if (ideas.length === 0) {
    return (
      <p className="text-sm text-[#8b949e]">
        No MV idea rows in this window yet.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-[#30363d]">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-[#161b22] text-xs uppercase tracking-wide text-[#6e7681]">
          <tr>
            <th className="w-8 px-2 py-2" />
            <SortHeader label="Idea" column="ideaId" align="left" />
            <SortHeader label="Spend" column="spend" />
            <SortHeader label="Leads" column="leads" />
            <SortHeader label="Sold" column="soldJobs" />
            <SortHeader label="Revenue" column="revenue" />
            <SortHeader label="Final GP" column="finalGrossProfit" />
            <SortHeader label="ROI" column="roi" />
            <SortHeader label="CPL" column="cpl" />
            <SortHeader label="CPS" column="cps" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((idea) => {
            const open = expanded === idea.ideaId;
            return (
              <Fragment key={idea.ideaId}>
                <tr
                  className="cursor-pointer border-t border-[#21262d] text-[#e6edf3] hover:bg-[#21262d]/50"
                  onClick={() =>
                    setExpanded((cur) =>
                      cur === idea.ideaId ? null : idea.ideaId,
                    )
                  }
                >
                  <td className="px-2 py-2 text-[#8b949e]">
                    {open ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{idea.ideaId}</div>
                    <div className="text-xs text-[#8b949e]">
                      {idea.ideaName}
                      {idea.status ? ` · ${idea.status}` : ""}
                    </div>
                    {(idea.bots.length > 0 || idea.channels.length > 0) && (
                      <div className="mt-1 text-[11px] text-[#6e7681]">
                        {[...idea.bots, ...idea.channels].slice(0, 4).join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatCurrency(idea.spend)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{idea.leads}</td>
                  <td className="px-3 py-2 text-right font-mono text-[#3fb950]">
                    {idea.soldJobs}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatCurrency(idea.revenue)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#8b949e]">
                    {formatCurrency(idea.finalGrossProfit)}
                    {idea.soldPendingGpCount > 0 && (
                      <div className="text-[10px] text-[#d29922]">
                        {idea.soldPendingGpCount} pending GP
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatRoi(idea.roi)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#8b949e]">
                    {formatMoneyOrDash(idea.cpl)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#8b949e]">
                    {formatMoneyOrDash(idea.cps)}
                  </td>
                </tr>
                {open && (
                  <tr className="border-t border-[#21262d]">
                    <td colSpan={10} className="p-0">
                      <IdeaDrillDown idea={idea} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LeadSourceTable({ rows }: { rows: OwnersReportLeadSourceRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-[#8b949e]">
        No leads in this window after exclusions.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#30363d] text-xs uppercase tracking-wide text-[#6e7681]">
            <th className="pb-2 text-left font-medium">Source</th>
            <th className="pb-2 text-right font-medium">Leads</th>
            <th className="pb-2 text-right font-medium">Sold</th>
            <th className="pb-2 text-right font-medium">Revenue</th>
            <th className="pb-2 text-right font-medium">Final GP</th>
            <th className="pb-2 text-right font-medium">Conv.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr
              key={s.source}
              className="border-b border-[#21262d] hover:bg-[#21262d]/50"
            >
              <td className="py-2.5 font-medium text-[#e6edf3]">{s.source}</td>
              <td className="py-2.5 text-right font-mono text-[#e6edf3]">
                {s.leads}
              </td>
              <td className="py-2.5 text-right font-mono text-[#3fb950]">
                {s.soldJobs}
              </td>
              <td className="py-2.5 text-right font-mono text-[#e6edf3]">
                {formatCurrency(s.revenue)}
              </td>
              <td className="py-2.5 text-right font-mono text-[#8b949e]">
                {formatCurrency(s.finalGrossProfit)}
              </td>
              <td className="py-2.5 text-right font-mono text-[#8b949e]">
                {formatPercent(s.conversionRate)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecentActivityFeed({
  rows,
}: {
  rows: OwnersReportActivityLogRow[];
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-[#8b949e]">No recent bot activity in this window.</p>
    );
  }
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li
          key={row.id}
          className="rounded border border-[#30363d] bg-[#0d1117] px-3 py-2 text-sm"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-medium text-[#e6edf3]">
              {row.botName}
              <span className="ml-2 text-xs font-normal text-[#8b949e]">
                {row.ideaId} · {row.activityType} · {row.channel}
              </span>
            </span>
            <span className="text-xs text-[#8b949e]">
              {formatCT(row.launchedAt)}
            </span>
          </div>
          {row.summary && (
            <p className="mt-1 text-[#e6edf3]">{row.summary}</p>
          )}
          {row.evidence.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-2">
              {row.evidence.map((ev) => (
                <a
                  key={ev.url}
                  href={ev.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[#58a6ff] hover:underline"
                >
                  Evidence
                  <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function OwnersReportView() {
  const [windowKey, setWindowKey] = useState<OwnersReportWindowKey>("mtd");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const queryKey = useMemo(
    () => ["owners-report", windowKey, customFrom, customTo] as const,
    [windowKey, customFrom, customTo],
  );

  const { data, isLoading, isFetching, error, refetch, dataUpdatedAt } =
    useQuery<OwnersReportResponse>({
      queryKey,
      queryFn: async () => {
        const params = new URLSearchParams({ window: windowKey });
        if (windowKey === "custom") {
          if (customFrom) params.set("from", customFrom);
          if (customTo) params.set("to", customTo);
        }
        const response = await fetch(`/api/owners-report?${params}`, {
          cache: "no-store",
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || "Failed to load owners report");
        }
        return response.json();
      },
      staleTime: 0,
      gcTime: 0,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: true,
      enabled:
        windowKey !== "custom" ||
        (Boolean(customFrom) && Boolean(customTo)),
    });

  if (error) {
    return (
      <div className="p-1">
        <ApiErrorState
          title="Owners report unavailable"
          message={error.message}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (windowKey === "custom" && (!customFrom || !customTo)) {
    return (
      <div>
        <Header
          windowKey={windowKey}
          setWindowKey={setWindowKey}
          customFrom={customFrom}
          customTo={customTo}
          setCustomFrom={setCustomFrom}
          setCustomTo={setCustomTo}
          dataUpdatedAt={0}
          isFetching={false}
          onRefresh={() => undefined}
        />
        <p className="mt-6 text-sm text-[#8b949e]">
          Pick a start and end date (America/Chicago) for the range since your
          last Owners Meeting.
        </p>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div>
        <Header
          windowKey={windowKey}
          setWindowKey={setWindowKey}
          customFrom={customFrom}
          customTo={customTo}
          setCustomFrom={setCustomFrom}
          setCustomTo={setCustomTo}
          dataUpdatedAt={dataUpdatedAt}
          isFetching={isFetching}
          onRefresh={() => refetch()}
        />
        <div className="mt-6">
          <Loading />
        </div>
      </div>
    );
  }

  const { kpis } = data;

  return (
    <div>
      <Header
        windowKey={windowKey}
        setWindowKey={setWindowKey}
        customFrom={customFrom}
        customTo={customTo}
        setCustomFrom={setCustomFrom}
        setCustomTo={setCustomTo}
        dataUpdatedAt={dataUpdatedAt}
        isFetching={isFetching}
        onRefresh={() => refetch()}
        windowLabel={`${data.window.label} · ${data.window.from} → ${data.window.to} CT`}
      />

      {!data.marketingSchemaReady && (
        <div className="mt-4 rounded-lg border border-[#d29922]/40 bg-[#21262d] px-3 py-2 text-sm text-[#e6edf3]">
          Marketing ROI schema is not applied yet. Showing live{" "}
          <strong className="font-medium">By Lead Source</strong> funnel only —
          MV idea spend/activity will appear after the marketing migration.
        </div>
      )}

      <div className="mt-6 space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">
          <Stat label="Spend" value={formatCurrency(kpis.spend)} />
          <Stat
            label="Activities"
            value={kpis.activities.toLocaleString()}
            detail={kpis.volume > 0 ? `Volume ${kpis.volume.toLocaleString()}` : undefined}
          />
          <Stat label="Leads" value={kpis.leads.toLocaleString()} />
          <Stat
            label="Sold Jobs"
            value={kpis.soldJobs.toLocaleString()}
            tone="text-[#3fb950]"
          />
          <Stat
            label="Sold Revenue"
            value={formatCurrency(kpis.revenue)}
            tone="text-[#58a6ff]"
          />
          <Stat
            label="Final GP"
            value={formatCurrency(kpis.finalGrossProfit)}
            detail={
              kpis.soldPendingGpCount > 0
                ? `${kpis.soldPendingGpCount} sold job${
                    kpis.soldPendingGpCount === 1 ? "" : "s"
                  } pending final GP`
                : "Ready final GP only"
            }
          />
          <Stat label="ROI" value={formatRoi(kpis.roi)} detail="Final GP ÷ spend" />
          <Stat
            label="% Unknown"
            value={formatPercent(kpis.unknownAttributionPct)}
            detail="Leads without MV attribution"
          />
        </div>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-[#e6edf3]">
              MV### Idea ROI
            </h2>
            <p className="mt-0.5 text-xs text-[#8b949e]">
              Click a row for bot activity (with evidence links) and attributed
              jobs listed by homeowner + street. Phone and email stay on the
              server.
            </p>
          </div>
          <IdeasTable ideas={data.ideas} />
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#e6edf3]">
                  By Lead Source
                </h2>
                <p className="mt-0.5 text-xs text-[#8b949e]">
                  CRM funnel for the same window. Excludes archived jobs and
                  active lead exclusions.
                </p>
              </div>
              <Link
                href="/lead-sources"
                className="text-xs text-[#58a6ff] hover:underline"
              >
                Open Lead Sources →
              </Link>
            </div>
            <LeadSourceTable rows={data.byLeadSource} />
          </section>

          <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                Recent Bot Activity
              </h2>
              <p className="mt-0.5 text-xs text-[#8b949e]">
                Latest 25 launched activities in this window.
              </p>
            </div>
            <RecentActivityFeed rows={data.recentActivities} />
          </section>
        </div>
      </div>
    </div>
  );
}

function Header({
  windowKey,
  setWindowKey,
  customFrom,
  customTo,
  setCustomFrom,
  setCustomTo,
  dataUpdatedAt,
  isFetching,
  onRefresh,
  windowLabel,
}: {
  windowKey: OwnersReportWindowKey;
  setWindowKey: (k: OwnersReportWindowKey) => void;
  customFrom: string;
  customTo: string;
  setCustomFrom: (v: string) => void;
  setCustomTo: (v: string) => void;
  dataUpdatedAt: number;
  isFetching: boolean;
  onRefresh: () => void;
  windowLabel?: string;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-[#e6edf3]">
          Owners Meeting Report
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[#8b949e]">
          Revenue &amp; ROI by marketing idea (MV###), with a companion lead-source
          funnel. All times America/Chicago.
        </p>
        {windowLabel && (
          <p className="mt-1 text-xs text-[#6e7681]">{windowLabel}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-[#30363d] bg-[#161b22] p-0.5">
          {WINDOW_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setWindowKey(opt.key)}
              className={`rounded px-2.5 py-1.5 text-xs font-medium ${
                windowKey === opt.key
                  ? "bg-[#21262d] text-[#e6edf3]"
                  : "text-[#8b949e] hover:text-[#e6edf3]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {windowKey === "custom" && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded border border-[#30363d] bg-[#0d1117] px-2 py-1.5 text-xs text-[#e6edf3]"
              aria-label="Custom start date"
            />
            <span className="text-xs text-[#6e7681]">→</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded border border-[#30363d] bg-[#0d1117] px-2 py-1.5 text-xs text-[#e6edf3]"
              aria-label="Custom end date"
            />
          </div>
        )}
        <Link
          href="/lead-sources"
          className="inline-flex items-center rounded border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#e6edf3] hover:border-[#8b949e]"
        >
          Lead Sources
        </Link>
        <div className="flex items-center gap-2 text-xs text-[#6e7681]">
          <span>
            Updated{" "}
            {dataUpdatedAt
              ? new Date(dataUpdatedAt).toLocaleTimeString("en-US", {
                  timeZone: TZ,
                  hour: "numeric",
                  minute: "2-digit",
                  second: "2-digit",
                })
              : "—"}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#161b22] px-2 py-1 text-[#e6edf3] hover:border-[#8b949e]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>
    </div>
  );
}
