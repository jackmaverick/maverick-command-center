import { describe, expect, it } from "vitest";
import { chicagoWeekKeys, deriveCampaignStatus, fillWeeks, isHeartbeatStale } from "./status";

const now = new Date("2026-12-08T00:00:00Z"); // Mon 12/7 6pm CT
const base = { realRecent: 0, failedRecent: 0, queuedPastDue: 0, lastRealSendAt: null, now };
const liveWorker = { stale: false, mode: "live" };

describe("deriveCampaignStatus", () => {
  it("enabled=false wins even when send_live is true (adjuster_appt_sched)", () => {
    expect(deriveCampaignStatus({ ...base, config: "off", heartbeat: { stale: true, mode: null } }).status).toBe("paused");
  });
  it("broken when its worker heartbeat is stale", () => {
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: { stale: true, mode: "live" } }).status).toBe("broken");
  });
  it("shadow when send_live is off, even with rows past due (estimate_sent)", () => {
    expect(deriveCampaignStatus({ ...base, config: "shadow", heartbeat: liveWorker, queuedPastDue: 7 }).status).toBe("shadow");
  });
  it("shadow when flag is on but worker is not live", () => {
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: { stale: false, mode: "shadow" } }).status).toBe("shadow");
  });
  it("broken when send_live is on and rows are queued past their send time", () => {
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: liveWorker, queuedPastDue: 3 }).status).toBe("broken");
  });
  it("broken when send_live is on and only failures recently", () => {
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: liveWorker, failedRecent: 2 }).status).toBe("broken");
  });
  it("live, idle when send_live is on with nothing due (filing_claim: step-off skips only)", () => {
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: liveWorker }).status).toBe("live_idle");
  });
  it("live with a recent real send", () => {
    expect(deriveCampaignStatus({ ...base, config: "inferred", realRecent: 2, lastRealSendAt: "2026-12-03T15:58:00Z" }).status).toBe("live");
    expect(deriveCampaignStatus({ ...base, config: "on", heartbeat: liveWorker, realRecent: 1 }).status).toBe("live");
  });
  it("unknown when sends are not visible", () => {
    expect(deriveCampaignStatus({ ...base, config: "not_visible" }).status).toBe("unknown");
  });
  it("inferred: broken on only failures, unknown at 25 quiet days, paused at 45+", () => {
    expect(deriveCampaignStatus({ ...base, config: "inferred", failedRecent: 3 }).status).toBe("broken");
    expect(deriveCampaignStatus({ ...base, config: "inferred", lastRealSendAt: "2026-11-12T14:30:00Z" }).status).toBe("unknown");
    expect(deriveCampaignStatus({ ...base, config: "inferred", lastRealSendAt: "2026-04-27T22:55:00Z" }).status).toBe("paused");
  });
});

describe("helpers", () => {
  it("builds 12 Monday-start Chicago weeks ending this week", () => {
    const keys = chicagoWeekKeys(now);
    expect(keys).toHaveLength(12);
    expect(keys[11]).toBe("2026-12-07");
    expect(keys[0]).toBe("2026-09-21");
  });
  it("uses Chicago date, not UTC, near midnight", () => {
    // Mon 12/7 00:30 UTC is still Sun 12/6 in Chicago -> week of 11/30
    expect(chicagoWeekKeys(new Date("2026-12-07T00:30:00Z")).at(-1)).toBe("2026-11-30");
  });
  it("fills missing weeks and hides real counts when not visible", () => {
    const filled = fillWeeks(["2026-11-30", "2026-12-07"], [{ wk: "2026-12-07", real: 2, not_sent: 1 }]);
    expect(filled).toEqual([
      { week: "2026-11-30", real: 0, notSent: 0, stepOff: 0, normalExit: 0, hold: 0 },
      { week: "2026-12-07", real: 2, notSent: 1, stepOff: 0, normalExit: 0, hold: 0 },
    ]);
    expect(fillWeeks(["2026-12-07"], [], { realVisible: false })[0].real).toBeNull();
  });
  it("flags stale heartbeats after 3x interval", () => {
    expect(isHeartbeatStale("2026-12-07T23:50:00Z", 300, now)).toBe(false);
    expect(isHeartbeatStale("2026-12-07T23:30:00Z", 300, now)).toBe(true);
    expect(isHeartbeatStale(null, 300, now)).toBe(true);
  });
});
