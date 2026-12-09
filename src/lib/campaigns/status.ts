/**
 * Campaign health rules for the Campaigns tab.
 *
 * Everything here is pure so the rules can be unit-tested and read in one
 * place. The API route gathers aggregate counts (SELECT only) and hands them
 * to `deriveCampaignStatus`, which applies the rules below **in order**; the
 * first rule that matches decides the pill.
 *
 *   1. paused     - the campaign's own `enabled` flag is false (read FIRST, so
 *                   enabled=false wins even when send_live=true), or every
 *                   step is disabled.
 *   2. broken     - it depends on the Mac mini seq-send-worker (or the review
 *                   system, for the review row) and that heartbeat is stale
 *                   (no beat for more than 3x its expected interval).
 *   3. shadow     - switched on but in dry-run: seq send_live = false,
 *                   rv_settings.send_enabled = false, or the worker reports a
 *                   non-live mode. Rows are evaluated but nothing is delivered.
 *   4. broken     - send_live is on and rows are queued PAST their send time
 *                   (due but not going out), or rows failed with no real send
 *                   in the last 14 days.
 *                   Rows skipped because their step is switched off
 *                   ("skipped: step off") are a configuration choice and never
 *                   count toward broken.
 *   5. live       - at least one real send in the last 14 days.
 *   6. live_idle  - send_live is on, nothing is due past its send time, and
 *                   nothing has sent recently: the campaign is armed and
 *                   waiting (nothing due, no enrollments, or never sent with
 *                   0 due).
 *   7. unknown    - we cannot see its sends at all (unwired sources).
 *   8. broken     - activity-inferred source (no on/off flag we can read) with
 *                   failures in the last 14 days and zero real sends then.
 *   9. paused     - activity-inferred source with no real send in 45+ days
 *                   (inferred from silence, not from a flag).
 *  10. unknown    - everything else, e.g. a quiet spell of 14-45 days that
 *                   could be "no work" or "stalled".
 */

export type CampaignStatus = "live" | "live_idle" | "shadow" | "paused" | "broken" | "unknown";

export const LIVE_WINDOW_DAYS = 14;
export const INFERRED_PAUSE_DAYS = 45;
export const HEARTBEAT_STALE_MULTIPLIER = 3;
export const WEEKS = 12;

export interface StatusInput {
  /**
   * How the campaign is switched, from its own config:
   * - "on" / "off" / "shadow" when we can read a flag
   * - "inferred" when there is no flag and we infer from activity
   * - "not_visible" when its sends never reach our data (unwired)
   */
  config: "on" | "off" | "shadow" | "inferred" | "not_visible";
  /** Worker heartbeat this campaign depends on, if any. */
  heartbeat?: { stale: boolean; mode: string | null } | null;
  /** Real sends in the last LIVE_WINDOW_DAYS. */
  realRecent: number;
  /** Failed rows in the last LIVE_WINDOW_DAYS. */
  failedRecent: number;
  /** Rows queued past their send time (due but not sent). Never includes step-off skips. */
  queuedPastDue: number;
  /** Most recent real send, ISO string. */
  lastRealSendAt: string | null;
  now?: Date;
}

export interface StatusResult {
  status: CampaignStatus;
  reason: string;
}

export function daysSince(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / 86_400_000;
}

export function isHeartbeatStale(
  lastBeatAt: string | null,
  expectedIntervalSeconds: number | null,
  now: Date = new Date(),
): boolean {
  if (!lastBeatAt) return true;
  const interval = expectedIntervalSeconds && expectedIntervalSeconds > 0 ? expectedIntervalSeconds : 300;
  const ageSeconds = (now.getTime() - Date.parse(lastBeatAt)) / 1000;
  return ageSeconds > interval * HEARTBEAT_STALE_MULTIPLIER;
}

export function deriveCampaignStatus(input: StatusInput): StatusResult {
  const now = input.now ?? new Date();
  const quietDays = daysSince(input.lastRealSendAt, now);

  // Rule 1
  if (input.config === "off") {
    return { status: "paused", reason: "Switched off in its own config (enabled = false or all steps off)." };
  }
  // Rule 2
  if (input.heartbeat?.stale) {
    return { status: "broken", reason: "The Mac mini worker it depends on has stopped beating." };
  }
  // Rule 3
  if (
    input.config === "shadow" ||
    (input.config === "on" && input.heartbeat && input.heartbeat.mode && input.heartbeat.mode !== "live")
  ) {
    return {
      status: "shadow",
      reason:
        input.queuedPastDue > 0
          ? `Dry-run: ${input.queuedPastDue} row(s) came due and were held in shadow, nothing delivered.`
          : "Switched on in dry-run: rows are evaluated but nothing is delivered.",
    };
  }
  if (input.config === "on") {
    // Rule 4
    if (input.queuedPastDue > 0) {
      return {
        status: "broken",
        reason: `Send flag is live but ${input.queuedPastDue} row(s) are queued past their send time.`,
      };
    }
    if (input.failedRecent > 0 && input.realRecent === 0) {
      return {
        status: "broken",
        reason: `${input.failedRecent} failure(s) and no real sends in the last ${LIVE_WINDOW_DAYS} days.`,
      };
    }
  }
  // Rule 5
  if (input.realRecent > 0) {
    return { status: "live", reason: `${input.realRecent} real send(s) in the last ${LIVE_WINDOW_DAYS} days.` };
  }
  // Rule 6
  if (input.config === "on") {
    return {
      status: "live_idle",
      reason:
        quietDays === null
          ? "Send flag is live; nothing is due yet, so nothing has sent."
          : `Send flag is live; nothing due right now (last real send ${Math.floor(quietDays)} days ago).`,
    };
  }
  // Rule 7
  if (input.config === "not_visible") {
    return { status: "unknown", reason: "Sends happen outside our data, so they can't be verified here." };
  }
  if (input.config === "inferred") {
    // Rule 8
    if (input.failedRecent > 0) {
      return {
        status: "broken",
        reason: `${input.failedRecent} failure(s) and no real sends in the last ${LIVE_WINDOW_DAYS} days.`,
      };
    }
    // Rule 9
    if (quietDays === null || quietDays >= INFERRED_PAUSE_DAYS) {
      return {
        status: "paused",
        reason:
          quietDays === null
            ? "No real send on record (inferred, no on/off flag to read)."
            : `No real send in ${Math.floor(quietDays)} days (inferred, no on/off flag to read).`,
      };
    }
  }
  // Rule 10
  return {
    status: "unknown",
    reason:
      quietDays === null
        ? "No real sends on record."
        : `Quiet for ${Math.floor(quietDays)} days: could be no work or a stall.`,
  };
}

/** Monday-start week keys (YYYY-MM-DD, America/Chicago) for the 12-week window, oldest first. */
export function chicagoWeekKeys(now: Date = new Date(), weeks: number = WEEKS): string[] {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // YYYY-MM-DD in Chicago
  const [y, m, d] = parts.split("-").map(Number);
  const local = new Date(Date.UTC(y, m - 1, d));
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  local.setUTCDate(local.getUTCDate() - dow);
  const keys: string[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const w = new Date(local);
    w.setUTCDate(w.getUTCDate() - i * 7);
    keys.push(w.toISOString().slice(0, 10));
  }
  return keys;
}

export interface WeekCount {
  week: string;
  real: number | null;
  notSent: number | null;
  /** Seq rows skipped because their step is switched off (config choice, not a failure). */
  stepOff: number;
  /** Seq rows the engine ended on purpose (exit:*, superseded, replies...). Not a problem. */
  normalExit: number;
  /** Seq rows deliberately held or cancelled by hand. Not a problem. */
  hold: number;
}

/** Fill every week in the window, defaulting missing weeks to 0 (or null when sends are not visible). */
export function fillWeeks(
  weekKeys: string[],
  rows: {
    wk: string;
    real: number | null;
    not_sent: number | null;
    step_off?: number | null;
    normal_exit?: number | null;
    hold?: number | null;
  }[],
  opts: { realVisible?: boolean } = {},
): WeekCount[] {
  const realVisible = opts.realVisible ?? true;
  const byWeek = new Map(rows.map((r) => [r.wk, r]));
  return weekKeys.map((week) => {
    const r = byWeek.get(week);
    return {
      week,
      real: realVisible ? Number(r?.real ?? 0) : null,
      notSent: Number(r?.not_sent ?? 0),
      stepOff: Number(r?.step_off ?? 0),
      normalExit: Number(r?.normal_exit ?? 0),
      hold: Number(r?.hold ?? 0),
    };
  });
}
