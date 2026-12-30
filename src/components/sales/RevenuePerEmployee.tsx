"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiErrorState } from "@/components/api-error-state";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const team = ["Jack", "Michael", "Bob", "Brent", "Michelle", "Chester"];
const periods = [
  ["monthly", "This month to date"],
  ["ytd", "This year to date"],
  ["annual", "Annual · last 12 months"],
] as const;

export function RevenuePerEmployee() {
  const [includeMia, setIncludeMia] = useState(false);
  const employees = includeMia ? [...team, "Mia"] : team;
  const count = employees.length;
  const { data, isError, refetch } = useQuery<Record<typeof periods[number][0], number>>({
    queryKey: ["sales-revenue-per-employee"],
    queryFn: async () => {
      const res = await fetch("/api/sales/revenue-per-employee");
      if (!res.ok) throw new Error("Revenue unavailable");
      return res.json();
    },
  });
  return (
    <section className="mb-8 rounded-xl border border-[#30363d] bg-[#161b22] p-5 text-[#e6edf3]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Revenue per employee</h2>
          <p className="text-sm text-[#aab4bf]">Company-wide billed revenue divided by the same employee count for each period.</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={includeMia} onChange={(event) => setIncludeMia(event.target.checked)} />
          Include Mia
        </label>
      </div>
      <p className="mt-1 text-xs text-[#aab4bf]">{count} employees · {employees.join(", ")}</p>
      {isError && <ApiErrorState title="Could not refresh billed revenue" onRetry={() => void refetch()} />}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {periods.map(([key, label]) => (
          <div key={key}>
            <p className="text-sm text-[#aab4bf]">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{data ? currency.format(data[key] / count) : "—"}</p>
            <p className="text-xs text-[#aab4bf]">{data ? currency.format(data[key]) + " billed" : isError ? "Unavailable" : "Loading revenue…"}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
