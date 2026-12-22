import { addDays, weekStartOf } from "./inbound-sales-weekly";

export type Lead = {
  day: string;
  source: string;
  kind: string;
  booked: boolean;
  sold: boolean;
  covered: boolean;
  estimated: boolean;
  minutes: number | null;
  business: boolean | null;
  eligible: boolean;
  replied: boolean;
};
export type Intake = {
  id: string;
  number: string;
  stage: string;
  kind: string;
  due: string | null;
  text_review: boolean;
  waiting: boolean;
  age: number | null;
};
export function median(numbers: number[]) {
  if (!numbers.length) return null;
  const a = [...numbers].sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
function split(rows: Lead[], key: "source" | "kind") {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
export function summarize(rows: Lead[]) {
  const minutes = rows.flatMap((r) => (r.minutes === null ? [] : [r.minutes]));
  const timing = (business: boolean) =>
    rows.flatMap((r) => (r.business === business && r.minutes !== null ? [r.minutes] : []));
  const count = (test: (row: Lead) => boolean) => rows.filter(test).length;
  return {
    total: rows.length,
    covered: count((r) => r.covered),
    estimated: count((r) => r.estimated),
    answered: minutes.length,
    five: minutes.filter((m) => m <= 5).length,
    fifteen: minutes.filter((m) => m <= 15).length,
    median: median(minutes),
    business: median(timing(true)),
    after: median(timing(false)),
    businessN: timing(true).length,
    afterN: timing(false).length,
    booked: count((r) => r.booked),
    sold: count((r) => r.sold),
    eligible: count((r) => r.eligible),
    replied: count((r) => r.eligible && r.replied),
    sources: split(rows, "source"),
    types: split(rows, "kind"),
  };
}
export function review(rows: Lead[], today: string) {
  const monday = weekStartOf(today);
  const slice = (start: string, end: string) => summarize(rows.filter((r) => r.day >= start && r.day < end));
  const next = addDays(today, 1);
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const day = addDays(monday, (i - 12) * 7);
    const { total, median, five, fifteen, answered } = slice(day, addDays(day, 7));
    return { day, total, median, five, fifteen, answered };
  });
  return {
    today,
    weeks,
    periods: {
      today: slice(today, next),
      yesterday: slice(addDays(today, -1), today),
      week: slice(monday, next),
      last: slice(addDays(monday, -7), monday),
      rolling: slice(weeks[0].day, monday),
      year: slice(today.slice(0, 4) + "-01-01", next),
    },
  };
}
export type ReviewData = ReturnType<typeof review> & {
  queue: Intake[];
  speedStart: string;
  fetched_at: string;
  stale: boolean;
};
