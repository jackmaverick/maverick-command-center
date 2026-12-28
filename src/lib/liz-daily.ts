import { queryReadOnly } from "@/lib/db";
import { LAST_GOOD_TTL_SEC, createLastGoodCache, type LastGoodMode, type LastGoodResult } from "@/lib/last-good-cache";
import { WEEKLY_CACHE_TTL_MS } from "@/lib/inbound-sales-weekly-api";
import { addDays, chicagoToday, weekStartOf, WEEKDAY_LABELS } from "@/lib/inbound-sales-weekly";
import { lastSevenDays } from "@/lib/nested-day-bars";
import { inboundLastGoodStore } from "@/lib/runtime-cache-store";

export const LIZ_CSR_NAME = "Liz Zick";

export const LIZ_BY_DAY_SQL = `
WITH staff AS (
  SELECT quo_user_id FROM metrics.csr_staff
  WHERE staff_name = $1 AND active AND is_csr AND quo_user_id IS NOT NULL
), activity AS (
  SELECT day_ct, direction, quo_answered, is_voicemail_like, is_conversation, counterparty_hash, customer_segment
  FROM metrics.v_csr_calls c
  WHERE day_ct BETWEEN $2::date AND $3::date AND is_customer_facing
    AND ((direction = 'outbound' AND openphone_user_id = (SELECT quo_user_id FROM staff))
      OR (is_inbound_answered AND handled_by = (SELECT quo_user_id FROM staff)))
)
SELECT to_char(d, 'YYYY-MM-DD') AS day,
       count(direction)::int AS calls,
       count(*) FILTER (WHERE direction = 'outbound')::int AS outbound,
       count(*) FILTER (WHERE direction = 'outbound' AND quo_answered AND NOT is_voicemail_like)::int AS answered,
       count(*) FILTER (WHERE direction = 'outbound' AND is_conversation)::int AS outbound_conversations,
       count(*) FILTER (WHERE direction = 'inbound')::int AS inbound_answered,
       count(DISTINCT counterparty_hash)::int AS unique_customers,
       count(*) FILTER (WHERE customer_segment = 'new_lead')::int AS new_lead_calls,
       count(*) FILTER (WHERE customer_segment = 'existing_customer')::int AS existing_customer_calls,
       (EXTRACT(ISODOW FROM d) IN (6, 7)) AS is_weekend,
       (oc.closure_date IS NOT NULL) AS is_closed,
       oc.label AS closure_label,
       (EXTRACT(ISODOW FROM d) NOT IN (6, 7) AND oc.closure_date IS NULL) AS is_workday
FROM generate_series($2::date::timestamp, $3::date::timestamp, interval '1 day') d
LEFT JOIN metrics.office_closures oc ON oc.closure_date = d::date
LEFT JOIN activity ON day_ct = d::date
WHERE EXISTS (SELECT 1 FROM staff)
GROUP BY d, oc.closure_date, oc.label ORDER BY d`;

export type LizDailyCall = {
  day: string;
  calls: number;
  outbound: number;
  answered?: number;
  outbound_conversations: number;
  inbound_answered: number;
  unique_customers: number;
  new_lead_calls?: number;
  existing_customer_calls?: number;
  is_weekend?: boolean;
  is_closed?: boolean;
  closure_label?: string | null;
  is_workday?: boolean;
};

/**
 * Daily rows for the table and the 7-day chart.
 * Weekly unique-customer totals stay on metrics.v_csr_calls_weekly. Do not add up unique_customers:
 * the same person can appear on more than one day, so the daily counts do not sum to the week.
 */
export type LizOutboundDay = Pick<LizDailyCall, "day" | "outbound" | "outbound_conversations">;

export type LizDailyBundle = {
  today: string;
  table: LizDailyCall[];
  series: LizOutboundDay[];
  activity?: LizDailyCall[];
};

/** Mon 12/14 and Tue 12/15, the expected rows once metrics.v_csr_calls_daily is live. */
export const LIZ_BY_DAY_FIXTURE: LizDailyCall[] = [
  { day: "2026-12-14", calls: 28, outbound: 20, outbound_conversations: 2, inbound_answered: 8, unique_customers: 23 },
  { day: "2026-12-15", calls: 39, outbound: 32, outbound_conversations: 13, inbound_answered: 7, unique_customers: 35 },
];

type LizDailyRow = LizDailyCall & { csr_name?: string };

const num = (value: unknown) => Number(value);

export function lizWeekWindow(today: string): { from: string; to: string } {
  return { from: weekStartOf(today), to: today };
}

export function lizDayLabel(day: string): string {
  const dow = (new Date(Date.parse(`${day}T00:00:00Z`)).getUTCDay() + 6) % 7;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${WEEKDAY_LABELS[dow]} ${months[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
}

/** Keeps Liz's rows for Monday through today (Central). Drops other people and days outside the week. */
export function selectLizByDay(rows: LizDailyRow[], today: string): LizDailyCall[] {
  const { from, to } = lizWeekWindow(today);
  return rows
    .filter((row) => (row.csr_name ?? LIZ_CSR_NAME) === LIZ_CSR_NAME && row.day >= from && row.day <= to)
    .map((row) => {
      const mapped: LizDailyCall = {
        day: row.day,
        calls: num(row.calls),
        outbound: num(row.outbound),
        outbound_conversations: num(row.outbound_conversations),
        inbound_answered: num(row.inbound_answered),
        unique_customers: num(row.unique_customers),
      };
      if (row.new_lead_calls !== undefined) mapped.new_lead_calls = num(row.new_lead_calls);
      if (row.existing_customer_calls !== undefined) mapped.existing_customer_calls = num(row.existing_customer_calls);
      if (row.is_weekend !== undefined) mapped.is_weekend = Boolean(row.is_weekend);
      if (row.is_closed !== undefined) mapped.is_closed = Boolean(row.is_closed);
      if (row.closure_label !== undefined) mapped.closure_label = row.closure_label;
      if (row.is_workday !== undefined) mapped.is_workday = Boolean(row.is_workday);
      return mapped;
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

export function isMissingRelation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === "42P01" || code === "3F000") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /does not exist/i.test(message);
}

export function readLizByDayResponse(body: unknown): { rows: LizDailyCall[] | null; stale: boolean } {
  if (!body || typeof body !== "object") return { rows: null, stale: false };
  const record = body as { available?: unknown; rows?: unknown; stale?: unknown };
  if (record.available !== true || !Array.isArray(record.rows)) return { rows: null, stale: false };
  return { rows: record.rows as LizDailyCall[], stale: record.stale === true };
}

/** Outbound and conversations only. unique_customers is left off so it cannot be summed into a weekly total. */
export function outboundSeries(rows: LizDailyCall[]): LizOutboundDay[] {
  return rows.map(({ day, outbound, outbound_conversations }) => ({ day, outbound, outbound_conversations }));
}

export async function loadLizByDay(today: string = chicagoToday()): Promise<LizDailyBundle> {
  const from = addDays(weekStartOf(today), -7);
  const rows = await queryReadOnly<LizDailyRow>(LIZ_BY_DAY_SQL, [LIZ_CSR_NAME, from, today], 25000);
  if (!rows.length) throw new Error("Liz's active call identity is unavailable");
  const chartStart = lastSevenDays(today)[0];
  return {
    today,
    table: selectLizByDay(rows, today),
    series: outboundSeries(rows.filter(row => row.day >= chartStart)),
    activity: rows,
  };
}

const lizByDayCache = createLastGoodCache<LizDailyBundle>({
  store: inboundLastGoodStore(),
  freshMs: WEEKLY_CACHE_TTL_MS,
  ttlSec: LAST_GOOD_TTL_SEC,
  onRefreshError: (error) => console.error("[liz-daily] refresh", error instanceof Error ? error.message : error),
});

function keyFor(today: string): string {
  return `liz-activity-v3:${today}`;
}

export function getLizByDayCached(today: string = chicagoToday(), loader: (today: string) => Promise<LizDailyBundle> = loadLizByDay, mode: LastGoodMode = "swr"): Promise<LastGoodResult<LizDailyBundle>> {
  return lizByDayCache.get(keyFor(today), () => loader(today), mode);
}

export function refreshLizByDay(today: string = chicagoToday(), loader: (today: string) => Promise<LizDailyBundle> = loadLizByDay): Promise<LastGoodResult<LizDailyBundle>> {
  return lizByDayCache.get(keyFor(today), () => loader(today), "refresh");
}

export function clearLizByDayCache(): Promise<void> {
  return lizByDayCache.clear();
}
