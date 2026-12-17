"use client";

import type { InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { InboundSalesView, type OutboundDailyState } from "./inbound-sales-view";
import { usePolledJson } from "./use-polled-json";
import type { WeeklyState } from "./weekly-views";

/** Paths this page loads, refreshes, and polls. Monthly stays on /liz and /monthly-pace. */
export const INBOUND_SALES_POLL_PATHS = {
  weekly: "/api/inbound-sales/weekly",
  lizDaily: "/api/inbound-sales/liz-daily",
} as const;

type DailyBody = {
  available?: boolean;
  series?: { day: string; outbound: number; outbound_conversations: number }[] | null;
  today?: string | null;
  stale?: boolean;
};

export default function InboundSalesPage() {
  const weekly = usePolledJson<InboundWeeklyResponse>(INBOUND_SALES_POLL_PATHS.weekly);
  const daily = usePolledJson<DailyBody>(INBOUND_SALES_POLL_PATHS.lizDaily);
  const state: WeeklyState = weekly.status === "ready" && weekly.data
    ? { status: "ready", data: weekly.data }
    : weekly.status === "error" ? { status: "error" } : { status: "loading" };
  const outboundDaily: OutboundDailyState | undefined = daily.status === "loading" ? undefined : {
    series: daily.data?.available && Array.isArray(daily.data.series) ? daily.data.series : null,
    today: daily.data?.today ?? null,
    stale: daily.data?.stale,
  };
  return (
    <InboundSalesView
      state={state}
      outboundDaily={outboundDaily}
      refreshing={weekly.refreshing || daily.refreshing}
      refreshError={weekly.refreshError || daily.refreshError}
      onRefresh={() => {
        void weekly.reload(true);
        void daily.reload(true);
      }}
    />
  );
}
