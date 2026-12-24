/**
 * Owners Meeting Revenue & ROI helpers.
 * Pure date/ROI/math utilities — no DB I/O here.
 */

import {
  addDays,
  format,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  startOfYear,
} from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { APP_TIME_ZONE, formatCtDateKey } from "@/lib/dates";

export const OWNERS_REPORT_TZ = APP_TIME_ZONE;

export type OwnersReportWindowKey =
  | "wtd"
  | "mtd"
  | "qtd"
  | "ytd"
  | "custom";

export const OWNERS_REPORT_WINDOW_KEYS: OwnersReportWindowKey[] = [
  "wtd",
  "mtd",
  "qtd",
  "ytd",
  "custom",
];

export function isOwnersReportWindowKey(
  value: string,
): value is OwnersReportWindowKey {
  return (OWNERS_REPORT_WINDOW_KEYS as string[]).includes(value);
}

export interface OwnersReportWindow {
  key: OwnersReportWindowKey;
  label: string;
  from: Date;
  to: Date;
  fromKey: string;
  toKey: string;
  timezone: typeof OWNERS_REPORT_TZ;
}

function ctBoundary(localDate: Date): Date {
  return fromZonedTime(localDate, OWNERS_REPORT_TZ);
}

function isYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseISO(value);
  return isValid(parsed);
}

/** Exclusive end-of-day next morning for an inclusive CT calendar day. */
function exclusiveEndOfCtDay(ymd: string): Date {
  return ctBoundary(addDays(parseISO(ymd), 1));
}

function startOfCtDay(ymd: string): Date {
  return ctBoundary(startOfDay(parseISO(ymd)));
}

/**
 * Resolve the Owners Meeting report window in America/Chicago.
 * Custom ranges use inclusive YYYY-MM-DD bounds (`from` start-of-day → `to` end-of-day).
 */
export function resolveOwnersReportWindow(
  windowKey: string | null | undefined,
  fromParam?: string | null,
  toParam?: string | null,
  now = new Date(),
): OwnersReportWindow {
  const key: OwnersReportWindowKey = isOwnersReportWindowKey(windowKey ?? "")
    ? (windowKey as OwnersReportWindowKey)
    : "mtd";

  const localNow = toZonedTime(now, OWNERS_REPORT_TZ);

  if (key === "custom") {
    const fromKey =
      fromParam && isYmd(fromParam)
        ? fromParam
        : formatCtDateKey(ctBoundary(startOfMonth(localNow)));
    let toKey =
      toParam && isYmd(toParam) ? toParam : formatCtDateKey(now);
    if (toKey < fromKey) toKey = fromKey;
    const from = startOfCtDay(fromKey);
    const to = exclusiveEndOfCtDay(toKey);
    return {
      key: "custom",
      label: `Custom · ${fromKey} → ${toKey}`,
      from,
      to,
      fromKey,
      toKey,
      timezone: OWNERS_REPORT_TZ,
    };
  }

  let startLocal: Date;
  let label: string;
  switch (key) {
    case "wtd":
      startLocal = startOfWeek(localNow, { weekStartsOn: 1 });
      label = "Week to Date";
      break;
    case "qtd":
      startLocal = startOfQuarter(localNow);
      label = "Quarter to Date";
      break;
    case "ytd":
      startLocal = startOfYear(localNow);
      label = "Year to Date";
      break;
    case "mtd":
    default:
      startLocal = startOfMonth(localNow);
      label = "Month to Date";
      break;
  }

  const from = ctBoundary(startLocal);
  return {
    key,
    label,
    from,
    to: now,
    fromKey: format(startLocal, "yyyy-MM-dd"),
    toKey: formatCtDateKey(now),
    timezone: OWNERS_REPORT_TZ,
  };
}

export function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function money(v: unknown): number {
  return Math.round(num(v) * 100) / 100;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * ROI = final GP / spend. Returns null when spend is 0 (never coerce to 0).
 */
export function computeRoi(
  finalGrossProfit: number,
  spend: number,
): number | null {
  if (!Number.isFinite(spend) || spend === 0) return null;
  if (!Number.isFinite(finalGrossProfit)) return null;
  return round2(finalGrossProfit / spend);
}

export function computeCpl(spend: number, leads: number): number | null {
  if (spend === 0 || leads === 0) return null;
  return round2(spend / leads);
}

export function computeCps(spend: number, soldJobs: number): number | null {
  if (spend === 0 || soldJobs === 0) return null;
  return round2(spend / soldJobs);
}

/**
 * Percentage of leads with unknown idea attribution.
 * Returns 0 when there are no leads (not null — UI can show 0%).
 */
export function computeUnknownAttributionPct(
  unknownLeads: number,
  totalLeads: number,
): number {
  if (totalLeads <= 0) return 0;
  return round1((unknownLeads / totalLeads) * 100);
}

/** Postgres missing-relation / missing-schema codes for pre-migration fallback. */
export function isMarketingSchemaMissing(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === "42P01" || code === "3F000") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    /marketing\./i.test(message) &&
    (/does not exist/i.test(message) || /schema .+ does not exist/i.test(message))
  );
}

/** Extract clickable evidence URLs from a bot_activity_log.evidence jsonb blob. */
export function evidenceLinks(evidence: unknown): { label: string; url: string }[] {
  if (!evidence || typeof evidence !== "object") return [];
  const links: { label: string; url: string }[] = [];
  const seen = new Set<string>();

  const push = (url: unknown, label?: string) => {
    if (typeof url !== "string") return;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    if (seen.has(trimmed)) return;
    seen.add(trimmed);
    links.push({ label: label?.trim() || trimmed, url: trimmed });
  };

  const obj = evidence as Record<string, unknown>;
  push(obj.url);
  push(obj.link);
  push(obj.href);
  if (Array.isArray(obj.urls)) {
    for (const item of obj.urls) {
      if (typeof item === "string") push(item);
      else if (item && typeof item === "object") {
        const row = item as Record<string, unknown>;
        push(row.url ?? row.href ?? row.link, typeof row.label === "string" ? row.label : undefined);
      }
    }
  }
  if (Array.isArray(obj.links)) {
    for (const item of obj.links) {
      if (typeof item === "string") push(item);
      else if (item && typeof item === "object") {
        const row = item as Record<string, unknown>;
        push(row.url ?? row.href ?? row.link, typeof row.label === "string" ? row.label : undefined);
      }
    }
  }
  return links;
}

/** Format attributed job label: homeowner · street (job#) — never phone/email. */
export function formatAttributedJobLabel(input: {
  homeowner?: string | null;
  street?: string | null;
  jobNumber?: string | null;
}): string {
  const name = (input.homeowner ?? "").trim() || "Unknown";
  const street = (input.street ?? "").trim();
  const job = (input.jobNumber ?? "").trim();
  const streetPart = street ? ` · ${street}` : "";
  const jobPart = job ? ` (${job})` : "";
  return `${name}${streetPart}${jobPart}`;
}
