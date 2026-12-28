import type { QueryClient } from "@tanstack/react-query";

type Report = [key: (string | number | boolean)[], url: string];
const sales = "/api/sales?period=month";
const weekly = "/api/inbound-sales/weekly";
const monthly = "/api/inbound-sales/monthly";
const feeds = [weekly, "/api/inbound-sales/liz-daily", "/api/inbound-sales/lead-review"];
export const feedKey = (url: string) => ["scorecard-feed", url];
const feed = (url: string): Report => [feedKey(url), url];

// Match the default filters and React Query keys used by each destination.
// Only read-only requests belong here. No mutations or forced refreshes.
export const reports: Record<string, Report[]> = {
  "/": [
    [["dashboard", "reference"], "/api/dashboard?period=reference"],
    [["gross-profit-overview", "reference"], "/api/gross-profit?period=reference"],
  ],
  "/liz": [...feeds, monthly].map(feed),
  "/inbound-sales": feeds.map(feed),
  "/monthly-pace": [feed(monthly)],
  "/weekly-review": [[["weekly-snapshots"], "/api/snapshots?type=weekly&limit=12"]],
  "/owners-report": [[["owners-report", "mtd", "", ""], "/api/owners-report?window=mtd"]],
  "/metrics": [[["front-funnel-metrics", "reference"], "/api/metrics/front-funnel?period=reference"]],
  "/metrics/stale-estimates": [[["stale-estimates"], "/api/metrics/stale-estimates"]],
  "/pipeline": [
    [["current-pipeline", "all", "all"], "/api/pipeline"],
    [["sales-summary", "month", "all"], sales],
  ],
  "/sales": [
    [["sales", "month", "all"], sales],
    [["sales-nsli-analytics", "ALL", true], "/api/sales/nsli-analytics?record_type=ALL&exclude_warranty=true"],
  ],
  "/leads": [[["leads", 6], "/api/leads?months=6"]],
  "/segments/retail": [[["retail-growth", "month"], "/api/retail-growth?period=month"]],
  "/financial/pipeline-cashflow": ["", "/health", "/operating-expenses"].map(suffix => [
    ["pipeline-cashflow" + suffix.replace("/", "-")], "/api/financial/pipeline-cashflow" + suffix,
  ]),
  "/gross-profit": [[["gross-profit", "all", "all"], "/api/gross-profit?period=all"]],
  "/revenue": [[["revenue-line-items", "month"], "/api/revenue/line-items?period=month"]],
  "/due-dates": [[["due-dates"], "/api/financial/due-dates"]],
  "/direct-mail": [[["direct-mail-weekly"], "/api/direct-mail/weekly"]],
};
for (const key of ["real_estate", "insurance", "repairs"]) {
  reports["/segments/" + key.replace("_", "-")] = [
    [["segment", key, "month"], "/api/segments?segment=" + key + "&period=month"],
  ];
}
for (const name of ["speed-to-lead", "lead-sources", "meta-ads"]) {
  reports["/" + name] = [[[name, "month"], "/api/" + name + "?period=month"]];
}
for (const name of ["agents", "referrals", "reviews", "campaigns"]) {
  reports["/" + name] = [[[name], "/api/" + name]];
}

export async function readReport(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok && !(url === "/api/financial/pipeline-cashflow/health" && data.status)) {
    throw new Error("Report unavailable: " + response.status);
  }
  if (["/api/direct-mail/weekly", "/api/campaigns"].includes(url) && !data.available) throw new Error("Review unavailable");
  return data;
}

export function prepareReports(client: QueryClient, href: string) {
  return Promise.all((reports[href] ?? []).map(([queryKey, url]) =>
    client.prefetchQuery({
      queryKey, queryFn: () => readReport(url), retry: false, staleTime: 25_000,
    })
  ));
}
