import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  format,
  getDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { APP_TIME_ZONE } from "@/lib/dates";
import type { Horizon } from "@/lib/productivity/types";
import type { ViewMode } from "./constants";
import { VIEW_TO_HORIZON } from "./constants";

/** Calendar date in America/Chicago (date-fns local fields mirror CT). */
export function todayInCt(): Date {
  return startOfDay(toZonedTime(new Date(), APP_TIME_ZONE));
}

export function toDateKey(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function horizonForView(view: ViewMode): Horizon {
  return VIEW_TO_HORIZON[view];
}

export function periodStartFor(view: ViewMode, anchor: Date): string {
  if (view === "month") return toDateKey(startOfMonth(anchor));
  if (view === "week") {
    return toDateKey(startOfWeek(anchor, { weekStartsOn: 1 }));
  }
  return toDateKey(startOfDay(anchor));
}

export function shiftAnchor(view: ViewMode, anchor: Date, direction: -1 | 1): Date {
  if (view === "month") {
    return direction === 1 ? addMonths(anchor, 1) : subMonths(anchor, 1);
  }
  if (view === "week") {
    return direction === 1 ? addWeeks(anchor, 1) : subWeeks(anchor, 1);
  }
  return addDays(anchor, direction);
}

export function periodLabel(view: ViewMode, anchor: Date): string {
  if (view === "month") return format(anchor, "MMMM yyyy");
  if (view === "week") {
    const start = startOfWeek(anchor, { weekStartsOn: 1 });
    const end = addDays(start, 5); // Sat for primary board
    return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
  }
  return format(anchor, "EEEE, MMM d, yyyy");
}

/** Days 1..N of the month as Date objects. */
export function monthDays(anchor: Date): Date[] {
  const start = startOfMonth(anchor);
  const end = endOfMonth(anchor);
  return eachDayOfInterval({ start, end });
}

/**
 * Leading blank cells so day 1 aligns under the correct weekday
 * (grid columns Mon–Sun).
 */
export function monthGridOffset(anchor: Date): number {
  const start = startOfMonth(anchor);
  const dow = getDay(start); // 0=Sun … 6=Sat
  return dow === 0 ? 6 : dow - 1;
}

/** Mon–Sat of the week containing `anchor`. */
export function weekMonSat(anchor: Date): Date[] {
  const monday = startOfWeek(anchor, { weekStartsOn: 1 });
  return Array.from({ length: 6 }, (_, i) => addDays(monday, i));
}

export function weekSunday(anchor: Date): Date {
  return addDays(startOfWeek(anchor, { weekStartsOn: 1 }), 6);
}
