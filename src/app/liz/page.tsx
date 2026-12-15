import type { Metadata } from "next";
import { LizScorecardPage } from "./liz-view";

export const metadata: Metadata = {
  title: "Liz's Sales Scorecard",
  description: "Liz Zick's inside-sales scorecard: bookings, calls, close ratio, speed to lead, and speed to appointment.",
};

export default function Page() {
  return <LizScorecardPage />;
}
