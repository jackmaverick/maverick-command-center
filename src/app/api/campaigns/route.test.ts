import { afterEach, describe, expect, it, vi } from "vitest";
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", () => ({ query }));
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  query.mockReset();
});

describe("GET /api/campaigns", () => {
  it("only issues SELECT/WITH statements", async () => {
    query.mockResolvedValue([]);
    await GET();
    expect(query).toHaveBeenCalled();
    for (const [sql] of query.mock.calls) {
      const s = String(sql).trim().toUpperCase();
      expect(s.startsWith("SELECT") || s.startsWith("WITH")).toBe(true);
      expect(s).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT)\b/);
    }
  });
  it("never selects phone, email or message bodies into the response", async () => {
    for (const [sql] of (await (async () => { query.mockResolvedValue([]); await GET(); return query.mock.calls; })())) {
      const s = String(sql);
      // body columns may be used inside WHERE/regex but never returned as plain columns
      expect(s).not.toMatch(/SELECT[^;]*\b(to_phone|to_email|phone_e164|to_number|to_addr|email_to)\b\s*(,|FROM)/i);
    }
  });
  it("returns 200 with no-store, no Hatch rows, and Insurance Denial marked not wired", async () => {
    query.mockResolvedValue([]);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const body = await r.json();
    const ids = body.campaigns.map((c: { id: string }) => c.id);
    expect(ids.some((id: string) => /hatch|speed_to_lead/i.test(id))).toBe(false);
    expect(JSON.stringify(body.campaigns)).not.toMatch(/hatch/i);
    const denial = body.campaigns.find((c: { id: string }) => c.id === "unwired:insurance_denial");
    expect(denial.wired).toBe(false);
    expect(denial.sendsVisible).toBe(false);
    expect(denial.real12w).toBeNull();
    expect(body.weeks).toHaveLength(12);
    expect(typeof body.generatedAt).toBe("string");
  });
  it("lists the three engine services even when no heartbeat rows exist (stale)", async () => {
    query.mockResolvedValue([]);
    const body = await (await GET()).json();
    expect(body.workers.map((w: { service: string }) => w.service)).toEqual([
      "mac-mini:seq-send-worker",
      "mac-mini:seq-worker-watchdog",
      "supabase:seq-engine-deadman",
    ]);
    expect(body.workers.every((w: { stale: boolean }) => w.stale)).toBe(true);
  });
  it("excludes test jobs with the engine's own rule, not a name match", async () => {
    query.mockResolvedValue([]);
    await GET();
    const sql = query.mock.calls.map(([q]) => String(q)).join("\n");
    expect(sql).toContain("seq_job_exclusions");
    expect(sql).toContain("excluded_job_jnids");
    expect(sql).not.toMatch(/~\*\s*'test'/);
    expect(sql).not.toContain("hatch_webhook_events");
  });
  it("shows enabled=false as OFF even when send_live is true (adjuster_appt_sched)", async () => {
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.seq_campaigns c") && q.includes("steps_total")) {
        return [
          { key: "adjuster_appt_sched", name: "Adjuster Appointment Scheduled", owner_bot: null, enabled: false, send_live: true,
            live_guard: null, off_reason: null, steps_total: 1, steps_enabled: 1, window_open: true },
          { key: "waiting_on_claim", name: "Waiting on Claim", owner_bot: null, enabled: true, send_live: true,
            live_guard: "trigger_status", off_reason: null, steps_total: 2, steps_enabled: 2, window_open: true },
        ];
      }
      return [];
    });
    const body = await (await GET()).json();
    const adj = body.campaigns.find((c: { id: string }) => c.id === "seq:adjuster_appt_sched");
    expect(adj.engine.effective).toBe("off");
    expect(adj.engine.sendLive).toBe(true);
    expect(adj.status).toBe("paused");
    const wait = body.campaigns.find((c: { id: string }) => c.id === "seq:waiting_on_claim");
    expect(wait.engine.liveGuard).toBe("trigger_status");
    expect(wait.engine.effective).toBe("live");
  });
  it("buckets seq rows into normal exits vs real problems", async () => {
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.seq_campaigns c") && q.includes("steps_total"))
        return [{ key: "estimate_sent", name: "Estimate Sent", owner_bot: null, enabled: true, send_live: true,
          live_guard: null, off_reason: null, steps_total: 2, steps_enabled: 2, window_open: true }];
      if (q.includes("AS sent, count(*)::int AS n"))
        return [
          { key: "estimate_sent", wk: "2026-12-07", status: "cancelled", skip_reason: "exit:status_changed", sent: false, n: 44 },
          { key: "estimate_sent", wk: "2026-12-07", status: "cancelled", skip_reason: "exit:reply", sent: false, n: 61 },
          { key: "estimate_sent", wk: "2026-12-07", status: "skipped", skip_reason: "no_mobile", sent: false, n: 1 },
          { key: "estimate_sent", wk: "2026-12-07", status: "failed", skip_reason: null, sent: false, n: 2 },
          { key: "estimate_sent", wk: "2026-12-07", status: "sent", skip_reason: null, sent: true, n: 7 },
        ];
      return [];
    });
    const body = await (await GET()).json();
    const est = body.campaigns.find((c: { id: string }) => c.id === "seq:estimate_sent");
    expect(est.breakdown.normalExits.total).toBe(105);
    expect(est.breakdown.problems.total).toBe(3);
    expect(est.notSent12w).toBe(3);
    expect(est.real12w).toBe(7);
  });
  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("connect ECONNREFUSED secret-host"));
    const r = await GET();
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain("secret-host");
  });
});
