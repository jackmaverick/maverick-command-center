"use client";

import type { InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { InboundSalesView, INBOUND_SALES_POLL_PATHS, type OutboundDailyState } from "./inbound-sales-view";
import { usePolledJson } from "./use-polled-json";
import type { WeeklyState } from "./weekly-views";
import type { ReviewData } from "@/lib/lead-review";

type DailyBody = Partial<OutboundDailyState> & {
  available?: boolean;
};

export default function InboundSalesPage() {
  const review = usePolledJson<ReviewData>(INBOUND_SALES_POLL_PATHS.review);
  const weekly = usePolledJson<InboundWeeklyResponse>(INBOUND_SALES_POLL_PATHS.weekly);
  const daily = usePolledJson<DailyBody>(INBOUND_SALES_POLL_PATHS.lizDaily);
  const state: WeeklyState = weekly.status === "ready" && weekly.data
    ? { status: "ready", data: weekly.data }
    : weekly.status === "error" ? { status: "error" } : { status: "loading" };
  const outboundDaily: OutboundDailyState | undefined = daily.status === "loading" ? undefined : {
    activity: daily.data?.activity,
    review,
    fetched_at: daily.data?.fetched_at,
    series: daily.data?.available && Array.isArray(daily.data.series) ? daily.data.series : null,
    today: daily.data?.today ?? null,
    stale: daily.data?.stale,
  };
  return (
    <InboundSalesView
      state={state}
      outboundDaily={outboundDaily}
      refreshing={weekly.refreshing || daily.refreshing || review.refreshing}
      refreshError={weekly.refreshError || daily.refreshError || review.refreshError}
      onRefresh={() => {
        void weekly.reload(true);
        void daily.reload(true);
        void review.reload(true);
      }}
    />
  );
}
