"use client";

import type { InboundMonthlyResponse } from "@/lib/inbound-sales-monthly";
import type { InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { InboundSalesView, type OutboundDailyState } from "./inbound-sales-view";
import { usePolledJson } from "./use-polled-json";
import type { WeeklyState } from "./weekly-views";

type DailyBody = {
  available?: boolean;
  series?: { day: string; outbound: number; outbound_conversations: number }[] | null;
  today?: string | null;
  stale?: boolean;
};

export default function InboundSalesPage() {
  const weekly = usePolledJson<InboundWeeklyResponse>("/api/inbound-sales/weekly");
  const monthly = usePolledJson<InboundMonthlyResponse>("/api/inbound-sales/monthly");
  const daily = usePolledJson<DailyBody>("/api/inbound-sales/liz-daily");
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
      refreshing={weekly.refreshing || monthly.refreshing || daily.refreshing}
      refreshError={weekly.refreshError || monthly.refreshError || daily.refreshError}
      onRefresh={() => {
        void weekly.reload(true);
        void monthly.reload(true);
        void daily.reload(true);
      }}
    />
  );
}
