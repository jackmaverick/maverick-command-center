import { addDays, WEEKDAY_LABELS } from "./inbound-sales-weekly";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One day of a nested bar: the dotted outer count and the filled inner count. */
export type NestedCount = { day: string; outer: number; inner: number };

export type NestedDay = NestedCount & {
  weekday: string;
  dateLabel: string;
  inProgress: boolean;
  label: string;
};

export function lastSevenDays(today: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
}

/** Fills the last 7 Chicago days. A day with no row is 0. Today's bar is still in progress. */
export function fillNestedDays(rows: NestedCount[], today: string): NestedDay[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return lastSevenDays(today).map((day) => {
    const row = byDay.get(day);
    const outer = row?.outer ?? 0;
    const inner = row?.inner ?? 0;
    const dow = (new Date(Date.parse(`${day}T00:00:00Z`)).getUTCDay() + 6) % 7;
    return {
      day,
      outer,
      inner,
      weekday: WEEKDAY_LABELS[dow],
      dateLabel: `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`,
      inProgress: day === today,
      label: `${outer} / ${inner}`,
    };
  });
}

/** Sum of inner divided by sum of outer, as a percent. A dash when the outer sum is 0. */
export function nestedRate(days: { outer: number; inner: number }[]): string {
  const outer = days.reduce((sum, day) => sum + day.outer, 0);
  const inner = days.reduce((sum, day) => sum + day.inner, 0);
  if (outer <= 0) return "—";
  return `${((inner / outer) * 100).toFixed(1)}%`;
}
