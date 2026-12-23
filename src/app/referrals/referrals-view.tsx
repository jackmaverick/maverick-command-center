"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { ApiErrorState } from "@/components/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatPercent } from "@/lib/dates";
import type {
  ReferralSourceRow,
  ReferProLeadRow,
  ReferralsResponse,
} from "@/app/api/referrals/route";

const TZ = "America/Chicago";
const REFRESH_MS = 60_000;

function formatCT(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year:
      new Date(value).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });
}

function homeownerLabel(row: ReferProLeadRow): string {
  const name = row.homeowner ?? "Unknown";
  const street = row.street ? ` · ${row.street}` : "";
  const job = row.jobNumber ? ` (${row.jobNumber})` : "";
  return `${name}${street}${job}`;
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
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-24 bg-[#21262d]" />
        ))}
      </div>
      <Skeleton className="h-48 bg-[#21262d]" />
    </div>
  );
}

function LeadsTable({ rows }: { rows: ReferProLeadRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[#30363d]">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-[#161b22] text-xs uppercase tracking-wide text-[#6e7681]">
          <tr>
            <th className="px-3 py-2 font-medium">Homeowner</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Referrer</th>
            <th className="px-3 py-2 font-medium">Created (CT)</th>
            <th className="px-3 py-2 font-medium text-right">Sold Value</th>
            <th className="px-3 py-2 font-medium text-right">Final GP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.jnid}
              className="border-t border-[#21262d] text-[#e6edf3]"
            >
              <td className="px-3 py-2 font-medium">{homeownerLabel(row)}</td>
              <td className="px-3 py-2 text-[#8b949e]">{row.status ?? "—"}</td>
              <td className="px-3 py-2 text-[#8b949e]">
                {row.referrer ?? "—"}
              </td>
              <td className="px-3 py-2 text-[#8b949e]">
                {formatCT(row.createdAt)}
              </td>
              <td className="px-3 py-2 text-right font-mono">
                {row.sold ? formatCurrency(row.soldValue) : "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono text-[#8b949e]">
                {row.finalGp == null ? "—" : formatCurrency(row.finalGp)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SourcesTable({ sources }: { sources: ReferralSourceRow[] }) {
  if (sources.length === 0) {
    return (
      <p className="text-sm text-[#8b949e]">
        No referral-source jobs after excluding archived and test rows.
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
          {sources.map((s) => (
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
                {formatCurrency(s.finalGp)}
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

export function ReferralsView() {
  const [showArchived, setShowArchived] = useState(false);
  const { data, isLoading, isFetching, error, refetch, dataUpdatedAt } =
    useQuery<ReferralsResponse>({
      queryKey: ["referrals"],
      queryFn: async () => {
        const response = await fetch("/api/referrals", { cache: "no-store" });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || "Failed to load referrals");
        }
        return response.json();
      },
      staleTime: 0,
      gcTime: 0,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: true,
    });

  if (error) {
    return (
      <div className="p-1">
        <ApiErrorState
          title="Referrals unavailable"
          message={error.message}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (isLoading || !data) return <Loading />;

  const { kpis, leads, archivedOrTestLeads, archivedOrTestCount, sources } =
    data;
  const tableRows = showArchived ? archivedOrTestLeads : leads;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#e6edf3]">Referrals</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#8b949e]">
            ReferPro program performance from JobNimbus, plus every referral
            source already flowing through the CRM. KPIs exclude archived and
            test jobs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
              onClick={() => refetch()}
              className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#161b22] px-2 py-1 text-[#e6edf3] hover:border-[#8b949e]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
          <a
            href={data.referProUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#238636] px-3 py-2 text-sm font-medium text-white hover:bg-[#2ea043]"
          >
            Open ReferPro Dashboard ↗
          </a>
        </div>
      </div>

      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="ReferPro Leads" value={kpis.leads.toLocaleString()} />
          <Stat
            label="Sold Jobs"
            value={kpis.soldJobs.toLocaleString()}
            tone="text-[#3fb950]"
          />
          <Stat
            label="Sold Revenue"
            value={formatCurrency(kpis.soldRevenue)}
            tone="text-[#58a6ff]"
          />
          <Stat
            label="Final GP"
            value={formatCurrency(kpis.finalGp)}
            detail="Ready final GP only"
          />
          <Stat
            label="Conversion Rate"
            value={formatPercent(kpis.conversionRate)}
            detail="Sold ÷ ReferPro leads"
          />
        </div>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                ReferPro Leads
              </h2>
              <p className="mt-0.5 text-xs text-[#8b949e]">
                Homeowner + street (job #). Phone and email stay on the server.
              </p>
            </div>
            {archivedOrTestCount > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="rounded border border-[#30363d] bg-[#21262d] px-2.5 py-1 text-xs text-[#e6edf3] hover:border-[#8b949e]"
              >
                {showArchived
                  ? "Hide archived / test"
                  : `Show ${archivedOrTestCount} archived / test`}
              </button>
            )}
          </div>

          {tableRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#30363d] px-4 py-10 text-center">
              <p className="text-sm text-[#e6edf3]">
                {showArchived
                  ? "No archived or test ReferPro leads."
                  : "No live ReferPro leads yet."}
              </p>
              {!showArchived && archivedOrTestCount > 0 && (
                <p className="mt-2 text-xs text-[#8b949e]">
                  {archivedOrTestCount} archived / onboarding test lead
                  {archivedOrTestCount === 1 ? "" : "s"} hidden from KPIs
                  (Nov 3 ReferPro setup). Use the toggle above to inspect them.
                </p>
              )}
            </div>
          ) : (
            <LeadsTable rows={tableRows} />
          )}
        </section>

        <section className="rounded-lg border border-[#30363d] bg-[#161b22] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                All Referral Sources
              </h2>
              <p className="mt-0.5 text-xs text-[#8b949e]">
                ReferPro alongside Customer Referral, team personal referrals,
                and Partner Referrals. Archived and test jobs excluded.
              </p>
            </div>
            <Link
              href="/lead-sources"
              className="text-xs text-[#58a6ff] hover:underline"
            >
              Open Lead Sources →
            </Link>
          </div>
          <SourcesTable sources={sources} />
        </section>
      </div>
    </div>
  );
}
