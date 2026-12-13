"use client";

import { InboundSalesView } from "./inbound-sales-view";
import { useWeeklyData } from "./weekly-views";

export default function InboundSalesPage() {
  return <InboundSalesView state={useWeeklyData()} />;
}
