/**
 * Classification rules for the Campaigns tab (pure, unit-tested).
 *
 * seq_outreach rows are bucketed from (status, skip_reason, sent_at):
 *   real         - delivered (sent_at set or status 'sent')
 *   pending      - still queued (due / overdue / upcoming are counted separately)
 *   step_off     - skipped because the step is switched off (a config choice)
 *   normal_exit  - the engine ended the row on purpose: enrollment exits (exit:*),
 *                  superseded/restarted rows, completed sequences, replies/suppression,
 *                  stale pre-go-live backlog
 *   hold         - rows deliberately held or cancelled by hand (hold_*, *_hold_*)
 *   problem      - failures and any skip/cancel reason we do not recognise
 *                  (unknown reasons are shown as problems on purpose)
 *
 * The skip_reason/status values were derived from the distinct values in
 * public.seq_outreach on 2026-12-09 (see classify.test.ts for the full list).
 */

export type OutreachBucket = "real" | "pending" | "step_off" | "normal_exit" | "hold" | "problem";

const NORMAL_EXIT_PATTERNS: RegExp[] = [
  /^exit:/, // exit:reply, exit:status_changed, exit:completed, exit:live_status, exit:claim_number_filled, exit:revised_estimate, ...
  /^restart_superseded/, // restart_superseded:jack_2026-12-08
  /^superseded$/,
  /^completed$/,
  /^suppressed:/, // suppressed:customer_replied (homeowner replied / opted out)
  /^stale_pre_golive$/, // backlog older than go-live
  /^homeowner_texted_3d$/, // conversation guard (C11 now delays instead, older rows were skipped)
];

// claim_update_hold_1209, hold_jack_1207, stale_backdated_hold:campaigns-manager_2026-12-09
const HOLD_PATTERN = /(^|[_:])hold($|[_:\d])/;

export function classifyOutreach(row: {
  status: string | null;
  skipReason: string | null;
  sentAt?: unknown;
}): OutreachBucket {
  const status = (row.status ?? "").toLowerCase();
  const reason = row.skipReason ?? "";
  if (row.sentAt || status === "sent") return "real";
  if (status === "queued") return "pending";
  if (status === "failed" || status === "error") return "problem";
  if (status === "skipped" || status === "cancelled") {
    if (reason === "step_disabled") return "step_off";
    if (HOLD_PATTERN.test(reason)) return "hold";
    if (NORMAL_EXIT_PATTERNS.some((p) => p.test(reason))) return "normal_exit";
    return "problem";
  }
  return "problem";
}

/** The reason label shown in the breakdown lists (status when there is no skip_reason). */
export function reasonLabel(status: string | null, skipReason: string | null): string {
  const r = skipReason && skipReason.trim() ? skipReason : status ?? "unknown";
  // fold dated suffixes so "restart_superseded:jack_2026-12-08" and a later one group together
  return r.replace(/[:_-]?(jack|campaigns-manager)_\d{4}-\d{2}-\d{2}$/i, "").replace(/_\d{4}$/, "");
}

export interface OutreachFactRow {
  wk: string | null;
  /** Not sent and its send time is still in the future (e.g. a held row scheduled for next week). */
  future?: boolean;
  status: string | null;
  skip_reason: string | null;
  sent: boolean;
  n: number;
}

export interface BucketTotals {
  real: number;
  problem: number;
  normalExit: number;
  hold: number;
  stepOff: number;
  pending: number;
}

export function emptyBuckets(): BucketTotals {
  return { real: 0, problem: 0, normalExit: 0, hold: 0, stepOff: 0, pending: 0 };
}

const FIELD: Record<OutreachBucket, keyof BucketTotals> = {
  real: "real",
  problem: "problem",
  normal_exit: "normalExit",
  hold: "hold",
  step_off: "stepOff",
  pending: "pending",
};

export function addToBuckets(t: BucketTotals, bucket: OutreachBucket, n: number): void {
  t[FIELD[bucket]] += n;
}

/** Top reasons within one bucket, biggest first. */
export function topReasonList(
  rows: { status: string | null; skip_reason: string | null; sent: boolean; n: number }[],
  bucket: OutreachBucket,
  limit = 6,
): { reason: string; n: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (classifyOutreach({ status: r.status, skipReason: r.skip_reason, sentAt: r.sent ? 1 : null }) !== bucket) continue;
    const key = reasonLabel(r.status, r.skip_reason);
    m.set(key, (m.get(key) ?? 0) + r.n);
  }
  return [...m.entries()]
    .map(([reason, n]) => ({ reason, n }))
    .sort((a, b) => b.n - a.n)
    .slice(0, limit);
}

/** Effective on/off state of a seq campaign: enabled=false always wins over send_live. */
export function seqEffectiveState(c: {
  enabled: boolean;
  sendLive: boolean;
  stepsEnabled: number;
}): "off" | "shadow" | "live" {
  if (!c.enabled || c.stepsEnabled === 0) return "off";
  return c.sendLive ? "live" : "shadow";
}

export function describeLiveGuard(key: string, liveGuard: string | null): string {
  if (liveGuard === "trigger_status") return "trigger_status: job must still be in this campaign's trigger status";
  if (liveGuard) return liveGuard;
  if (key.startsWith("cold_rehash")) return "default (cold-lead rules)";
  if (key === "filing_claim") return "default (claim rules: status 1138, claim # blank)";
  return "default (estimate rules)";
}

// ---- Worker health -----------------------------------------------------------------------

export interface EngineService {
  service: string;
  label: string;
}

/** Services shown in the worker-health panel, in display order. */
export const ENGINE_SERVICES: EngineService[] = [
  { service: "mac-mini:seq-send-worker", label: "Send worker (Mac mini)" },
  { service: "mac-mini:seq-worker-watchdog", label: "Worker watchdog (Mac mini)" },
  { service: "supabase:seq-engine-deadman", label: "Engine dead-man check (Supabase)" },
  { service: "mac-mini:review-system", label: "Review system (Mac mini)" },
];

/** Used only when service_heartbeats.expected_interval_s is null or not positive. */
export const DEFAULT_BEAT_INTERVAL_S = 300;
export const SERVICE_STALE_MULTIPLIER = 3;

/** The interval the database says the service should beat at (service_heartbeats.expected_interval_s). */
export function expectedIntervalS(stored: number | null | undefined): number {
  return stored && stored > 0 ? stored : DEFAULT_BEAT_INTERVAL_S;
}

/** Stale after 3 missed beats of the stored expected interval. */
export function serviceStaleAfterS(stored: number | null | undefined): number {
  return expectedIntervalS(stored) * SERVICE_STALE_MULTIPLIER;
}

export function isServiceStale(
  stored: number | null | undefined,
  lastBeatAt: string | null,
  now: Date = new Date(),
): boolean {
  if (!lastBeatAt) return true;
  const t = Date.parse(lastBeatAt);
  if (Number.isNaN(t)) return true;
  return (now.getTime() - t) / 1000 > serviceStaleAfterS(stored);
}
