"use client";

import { useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiErrorState } from "@/components/api-error-state";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const storageKey = "sales:employee-count";
const periods = [
  ["monthly", "This month to date"],
  ["ytd", "This year to date"],
  ["annual", "Annual · last 12 months"],
] as const;

function savedCount() {
  try { return localStorage.getItem(storageKey) ?? ""; } catch { return ""; }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

export function RevenuePerEmployee() {
  const saved = useSyncExternalStore(subscribe, savedCount, () => "");
  const [override, setInput] = useState<string>();
  const input = override ?? saved;
  const count = Number(input);
  const ready = Number.isSafeInteger(count) && count > 0;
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
        <label className="text-sm">Employees
          <input className="ml-2 w-24 rounded border border-[#484f58] bg-[#0d1117] px-2 py-1"
            type="number" min="1" step="1" placeholder="Count" value={input}
            onChange={(event) => {
              const value = event.target.value;
              setInput(value);
              try { localStorage.setItem(storageKey, value); } catch { /* Session only. */ }
            }} />
        </label>
      </div>
      <p className="mt-1 text-xs text-[#aab4bf]">{ready ? "This count applies only in this browser." : "Enter the number of employees to calculate each amount."}</p>
      {isError && <ApiErrorState title="Could not refresh billed revenue" onRetry={() => void refetch()} />}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {periods.map(([key, label]) => (
          <div key={key}>
            <p className="text-sm text-[#aab4bf]">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{data && ready ? currency.format(data[key] / count) : "—"}</p>
            <p className="text-xs text-[#aab4bf]">{data ? currency.format(data[key]) + " billed" : isError ? "Unavailable" : "Loading revenue…"}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
