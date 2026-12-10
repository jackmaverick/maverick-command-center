import { describe, expect, it } from "vitest";
import { PILL_LABEL_DESCRIPTIONS, STATUS_DESCRIPTIONS, describePill, whyLine, type WhyInput } from "./descriptions";
import type { CampaignStatus } from "./status";

const ALL_STATUSES: CampaignStatus[] = ["live", "live_idle", "shadow", "paused", "broken", "unknown"];
const NOW = new Date("2026-12-10T18:00:00Z");
const base: WhyInput = { id: "seq:x", status: "paused", wired: true, sendsVisible: true, lastRealSendAt: null };
const engine = { enabled: true, sendLive: true, effective: "live" as const, stepsEnabled: 3, stepsTotal: 3 };

describe("status descriptions", () => {
  it("every status has a non-empty description", () => {
    for (const s of ALL_STATUSES) expect(STATUS_DESCRIPTIONS[s]?.length).toBeGreaterThan(20);
    expect(Object.keys(STATUS_DESCRIPTIONS).sort()).toEqual([...ALL_STATUSES].sort());
  });

  it("Off and Not wired pills have their own descriptions", () => {
    expect(describePill("paused", "Off")).toBe(PILL_LABEL_DESCRIPTIONS.Off);
    expect(describePill("unknown", "Not wired")).toBe(PILL_LABEL_DESCRIPTIONS["Not wired"]);
    expect(describePill("paused", "Not a campaign")).toBe(PILL_LABEL_DESCRIPTIONS["Not a campaign"]);
    expect(describePill("live")).toBe(STATUS_DESCRIPTIONS.live);
  });

  it("uses the real thresholds", () => {
    expect(STATUS_DESCRIPTIONS.live).toContain("14 days");
    expect(STATUS_DESCRIPTIONS.paused).toContain("45+");
    expect(STATUS_DESCRIPTIONS.unknown).toContain("14–45");
  });
});

describe("whyLine", () => {
  it("is null for live, live_idle and broken", () => {
    for (const s of ["live", "live_idle", "broken"] as CampaignStatus[]) expect(whyLine({ ...base, status: s }, NOW)).toBeNull();
  });
  it("explains enabled = false, including when send_live is on", () => {
    expect(whyLine({ ...base, engine: { ...engine, enabled: false, effective: "off" } }, NOW)).toBe(
      "Switched off (enabled = false, even though send_live = true).",
    );
  });
  it("explains all steps off", () => {
    expect(whyLine({ ...base, engine: { ...engine, stepsEnabled: 0, effective: "off" } }, NOW)).toBe("Every step switched off (0 of 3 steps on).");
  });
  it("explains seq shadow from send_live", () => {
    expect(whyLine({ ...base, status: "shadow", engine: { ...engine, sendLive: false, effective: "shadow" } }, NOW)).toMatch(/send_live = false/);
  });
  it("explains the review system shadow", () => {
    expect(whyLine({ ...base, id: "rv:review_system", status: "shadow" }, NOW)).toMatch(/send_enabled = false/);
  });
  it("explains inferred pauses and quiet spells by days", () => {
    expect(whyLine({ ...base, lastRealSendAt: "2026-09-01T00:00:00Z" }, NOW)).toMatch(/^No real sends in 100 days/);
    expect(whyLine({ ...base, status: "unknown", lastRealSendAt: "2026-11-20T00:00:00Z" }, NOW)).toMatch(/^Last real send 20 days ago/);
  });
  it("explains unwired and invisible sources", () => {
    expect(whyLine({ ...base, status: "unknown", wired: false, sendsVisible: false }, NOW)).toMatch(/^Not wired/);
    expect(whyLine({ ...base, status: "unknown", sendsVisible: false }, NOW)).toMatch(/aren't recorded/);
  });
});

describe("owner why lines", () => {
  it("cover every campaign Campaigns Manager reported and are one line each", async () => {
    const { OWNER_WHY, NOT_A_CAMPAIGN } = await import("./why");
    expect(Object.keys(OWNER_WHY).length).toBe(15);
    for (const v of Object.values(OWNER_WHY)) expect(v).not.toMatch(/\n/);
    expect(NOT_A_CAMPAIGN.has("sched:other_scheduled")).toBe(true);
  });
});
