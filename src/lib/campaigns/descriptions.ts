/**
 * Plain-English meaning of every pill on the Campaigns tab, and the one-line
 * "why" shown under paused / unknown / shadow campaigns.
 *
 * Keep these in step with the rules in status.ts (deriveCampaignStatus) and
 * classify.ts (seqEffectiveState). descriptions.test.ts fails if a status has
 * no description.
 */
import { INFERRED_PAUSE_DAYS, LIVE_WINDOW_DAYS, daysSince, type CampaignStatus } from "./status";

export const STATUS_DESCRIPTIONS: Record<CampaignStatus, string> = {
  live: `Really sent at least one message in the last ${LIVE_WINDOW_DAYS} days, and isn't in test mode or broken.`,
  live_idle:
    `Switched on with sending live and nothing past due, but nothing has gone out in the last ${LIVE_WINDOW_DAYS} days. ` +
    "It's waiting for someone to enter it or for the next scheduled send time.",
  shadow:
    "Test mode. It's switched on, but its send switch is off (send_live or send_enabled = false) or its worker isn't in live mode. " +
    "It works out and logs what it would send, but nothing actually goes out.",
  paused:
    "Switched off: its enabled flag is false (this wins even when send_live is on) or every step is turned off. " +
    `For sources with no on/off switch we can read, it means nothing has really sent in ${INFERRED_PAUSE_DAYS}+ days, or ever.`,
  unknown:
    "We can't tell. Its sends aren't recorded anywhere this page reads (or it isn't wired to this page yet), " +
    `or, for sources with no on/off switch, its last real send was ${LIVE_WINDOW_DAYS}–${INFERRED_PAUSE_DAYS} days ago, which could mean no work or a stall.`,
  broken:
    "It should be sending but isn't: the Mac mini worker it depends on stopped checking in (no heartbeat for 3× its expected interval), " +
    `or sending is live and messages are queued past their send time, or it only had failures (no real sends) in the last ${LIVE_WINDOW_DAYS} days.`,
};

/** Pills that replace the status label on some rows. */
export const PILL_LABEL_DESCRIPTIONS: Record<"Off" | "Not wired" | "Not a campaign", string> = {
  Off:
    "An engine campaign that is switched off (counted as Paused): enabled = false or every step is off, " +
    "so nothing sends even if send_live is true.",
  "Not wired":
    "Listed so it isn't forgotten, but no data source is connected to this page yet, so we can't see its sends. Counted as Unknown.",
  "Not a campaign":
    "A catch-all bucket for scheduled messages that don't belong to a named campaign. Shown for completeness, left out of the status totals.",
};

export function describePill(status: CampaignStatus, label?: string): string {
  if (label && label in PILL_LABEL_DESCRIPTIONS) return PILL_LABEL_DESCRIPTIONS[label as keyof typeof PILL_LABEL_DESCRIPTIONS];
  return STATUS_DESCRIPTIONS[status];
}

export interface WhyInput {
  id: string;
  status: CampaignStatus;
  wired: boolean;
  sendsVisible: boolean;
  lastRealSendAt: string | null;
  engine?: { enabled: boolean; sendLive: boolean; effective: "off" | "shadow" | "live"; stepsEnabled: number; stepsTotal: number };
}

/** One factual line explaining a paused / unknown / shadow pill, taken from the row's own fields. Null for other statuses. */
export function whyLine(c: WhyInput, now: Date = new Date()): string | null {
  if (c.status !== "paused" && c.status !== "unknown" && c.status !== "shadow") return null;
  const quiet = daysSince(c.lastRealSendAt, now);
  const e = c.engine;

  if (!c.wired) return "Not wired to this page yet (no data source for its sends).";

  if (e) {
    if (c.status === "paused") {
      if (!e.enabled) return `Switched off (enabled = false${e.sendLive ? ", even though send_live = true" : ""}).`;
      if (e.stepsEnabled === 0) return `Every step switched off (0 of ${e.stepsTotal} steps on).`;
    }
    if (c.status === "shadow") {
      if (!e.sendLive) return "Send switch off (send_live = false), so it runs in test mode.";
      return "Send switch is on, but the send worker reports a non-live mode, so it runs in test mode.";
    }
  }

  if (c.status === "shadow") {
    if (c.id === "rv:review_system") return "Send switch off (rv_settings.send_enabled = false), so it runs in test mode.";
    return "Running in test mode: nothing is delivered.";
  }

  if (!c.sendsVisible) return "Its sends aren't recorded anywhere this page can read.";

  if (c.status === "paused") {
    return quiet === null
      ? "No real send on record (no on/off switch to read)."
      : `No real sends in ${Math.floor(quiet)} days (${INFERRED_PAUSE_DAYS}+; no on/off switch to read).`;
  }
  // unknown
  return quiet === null
    ? "No real sends on record."
    : `Last real send ${Math.floor(quiet)} days ago (a ${LIVE_WINDOW_DAYS}–${INFERRED_PAUSE_DAYS} day quiet spell).`;
}
