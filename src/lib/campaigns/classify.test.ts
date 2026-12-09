import { describe, expect, it } from "vitest";
import {
  classifyOutreach,
  describeLiveGuard,
  ENGINE_SERVICES,
  expectedIntervalS,
  isServiceStale,
  reasonLabel,
  seqEffectiveState,
  serviceStaleAfterS,
  topReasonList,
} from "./classify";

const c = (status: string, skipReason: string | null = null, sentAt: unknown = null) =>
  classifyOutreach({ status, skipReason, sentAt });

describe("classifyOutreach: every distinct (status, skip_reason) seen in seq_outreach on 2026-12-09", () => {
  it.each([
    ["sent", null, "real"],
    ["queued", null, "pending"],
    ["cancelled", "exit:reply", "normal_exit"],
    ["cancelled", "exit:status_changed", "normal_exit"],
    ["cancelled", "exit:completed", "normal_exit"],
    ["cancelled", "exit:live_status", "normal_exit"],
    ["cancelled", "exit:claim_number_filled", "normal_exit"],
    ["cancelled", "exit:revised_estimate", "normal_exit"],
    ["cancelled", "restart_superseded:jack_2026-12-08", "normal_exit"],
    ["skipped", "superseded", "normal_exit"],
    ["skipped", "suppressed:customer_replied", "normal_exit"],
    ["skipped", "stale_pre_golive", "normal_exit"],
    ["skipped", "homeowner_texted_3d", "normal_exit"],
    ["skipped", "step_disabled", "step_off"],
    ["cancelled", "claim_update_hold_1209", "hold"],
    ["skipped", "hold_jack_1207", "hold"],
    ["cancelled", "stale_backdated_hold:campaigns-manager_2026-12-09", "hold"],
    ["skipped", "expired_day0_window", "problem"],
    ["skipped", "no_mobile", "problem"],
  ] as const)("%s / %s -> %s", (status, reason, bucket) => {
    expect(c(status, reason)).toBe(bucket);
  });

  it("failures and errors are problems", () => {
    expect(c("failed")).toBe("problem");
    expect(c("error", "gmail 403")).toBe("problem");
  });
  it("an unrecognised skip or cancel reason is a problem, never silently normal", () => {
    expect(c("skipped", "something_new")).toBe("problem");
    expect(c("cancelled", null)).toBe("problem");
    expect(c("weird_status")).toBe("problem");
  });
  it("sent_at wins over everything else", () => {
    expect(c("skipped", "step_disabled", "2026-12-09T12:00:00Z")).toBe("real");
  });
  it("a threshold-like word is not mistaken for a hold", () => {
    expect(c("skipped", "threshold_exceeded")).toBe("problem");
  });
});

describe("reasonLabel / topReasonList", () => {
  it("folds dated suffixes together", () => {
    expect(reasonLabel("cancelled", "restart_superseded:jack_2026-12-08")).toBe("restart_superseded");
    expect(reasonLabel("cancelled", "stale_backdated_hold:campaigns-manager_2026-12-09")).toBe("stale_backdated_hold");
    expect(reasonLabel("skipped", "hold_jack_1207")).toBe("hold_jack");
    expect(reasonLabel("failed", null)).toBe("failed");
  });
  it("lists the biggest reasons in one bucket only", () => {
    const rows = [
      { status: "cancelled", skip_reason: "exit:reply", sent: false, n: 61 },
      { status: "cancelled", skip_reason: "exit:status_changed", sent: false, n: 44 },
      { status: "skipped", skip_reason: "no_mobile", sent: false, n: 1 },
    ];
    expect(topReasonList(rows, "normal_exit")).toEqual([
      { reason: "exit:reply", n: 61 },
      { reason: "exit:status_changed", n: 44 },
    ]);
    expect(topReasonList(rows, "problem")).toEqual([{ reason: "no_mobile", n: 1 }]);
  });
});

describe("seqEffectiveState / describeLiveGuard", () => {
  it("enabled=false is OFF even when send_live is true", () => {
    expect(seqEffectiveState({ enabled: false, sendLive: true, stepsEnabled: 3 })).toBe("off");
  });
  it("all steps off is OFF; send_live false is shadow; otherwise live", () => {
    expect(seqEffectiveState({ enabled: true, sendLive: true, stepsEnabled: 0 })).toBe("off");
    expect(seqEffectiveState({ enabled: true, sendLive: false, stepsEnabled: 3 })).toBe("shadow");
    expect(seqEffectiveState({ enabled: true, sendLive: true, stepsEnabled: 3 })).toBe("live");
  });
  it("names the trigger_status guard and the per-campaign defaults", () => {
    expect(describeLiveGuard("waiting_on_claim", "trigger_status")).toMatch(/^trigger_status/);
    expect(describeLiveGuard("estimate_sent", null)).toMatch(/estimate rules/);
    expect(describeLiveGuard("cold_rehash_roof", null)).toMatch(/cold-lead/);
    expect(describeLiveGuard("filing_claim", null)).toMatch(/claim rules/);
  });
});

describe("worker staleness thresholds", () => {
  const now = new Date("2026-12-09T16:00:00Z");
  const ago = (sec: number) => new Date(now.getTime() - sec * 1000).toISOString();
  it("uses service_heartbeats.expected_interval_s, falling back to 300 s", () => {
    expect(expectedIntervalS(300)).toBe(300);
    expect(expectedIntervalS(120)).toBe(120);
    expect(expectedIntervalS(null)).toBe(300);
    expect(expectedIntervalS(0)).toBe(300);
  });
  it("is stale after 3x the expected interval (300 s -> 15 min)", () => {
    expect(serviceStaleAfterS(300)).toBe(900);
    expect(serviceStaleAfterS(null)).toBe(900);
    expect(isServiceStale(300, ago(400), now)).toBe(false);
    expect(isServiceStale(300, ago(850), now)).toBe(false);
    expect(isServiceStale(300, ago(1000), now)).toBe(true);
    expect(isServiceStale(120, ago(400), now)).toBe(true);
  });
  it("no beat on record is stale", () => {
    expect(isServiceStale(300, null, now)).toBe(true);
    expect(isServiceStale(300, "not a date", now)).toBe(true);
  });
  it("the panel lists the review system too", () => {
    expect(ENGINE_SERVICES.map((s) => s.service)).toContain("mac-mini:review-system");
  });
});
