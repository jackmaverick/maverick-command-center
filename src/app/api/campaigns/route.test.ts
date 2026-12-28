import { afterEach, describe, expect, it, vi } from "vitest";
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", () => ({ query }));
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  query.mockReset();
});

describe("GET /api/campaigns", () => {
  it.each([[1, "live"], [2, "broken"]] as const)("separates a daily hold from %i past-due rows", async (due, status) => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("steps_total")) return [{ key: "estimate_sent", enabled: true, send_live: true, steps_enabled: 1, steps_total: 1 }];
      if (sql.includes("FROM public.service_heartbeats"))
        return [{ service: "mac-mini:seq-send-worker", mode: "live", last_beat_at: new Date() }];
      if (sql.includes("AS daily_cap_holds"))
        return [{ key: "estimate_sent", queued_past_due: due, due_now: due - 1, daily_cap_holds: 1, real_recent: 1, sent_all_time: 1 }];
      return [];
    });
    const body = await (await GET()).json();
    const est = body.campaigns.find((c: { id: string }) => c.id === "seq:estimate_sent");
    expect(est.status).toBe(status);
    expect(est.dueNow).toBe(due - 1);
    expect(est.duePast).toBe(due - 1);
    expect(est.working.join(" ")).toContain("1 held by the daily limit");
  });
  it("shares overlapping requests, bounds pool use and reads anew on refresh", async () => {
    let running = 0;
    let peak = 0;
    query.mockImplementation(async () => {
      peak = Math.max(peak, ++running);
      await Promise.resolve();
      running--;
      return [];
    });
    const [first, other] = await Promise.all([GET(), GET()]);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(await other.json());
    const count = query.mock.calls.length;
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
    await GET();
    expect(query).toHaveBeenCalledTimes(count * 2);
  });
  it("reads Day 0 history once and separates lifetime totals from weekly counts", async () => {
    query.mockImplementation(async (sql: string) => sql.includes("FROM public.activities") ? [
      { wk: null, sent_today: 2, sent_7d: 4, real_recent: 5, last_sent: new Date() },
    ] : []);
    const body = await (await GET()).json();
    const dayZero = body.campaigns.find((c: { id: string }) => c.id === "jn:day0_claim_email");
    expect(dayZero.sentToday).toBe(2);
    expect(dayZero.sent7d).toBe(4);
    expect(query.mock.calls.filter(([sql]) => sql.includes("FROM public.activities"))).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql.includes("FROM public.rv_shadow_log"))).toHaveLength(1);
  });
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
      "mac-mini:review-system",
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
      if (q.includes("AS future"))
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
  it("reads each worker's expected interval from service_heartbeats (300 s -> stale after 15 min)", async () => {
    const beat = new Date(Date.now() - 8 * 60 * 1000);
    query.mockImplementation(async (sql: string) =>
      String(sql).includes("FROM public.service_heartbeats")
        ? [{ service: "mac-mini:seq-send-worker", version: "v", status: "ok", last_beat_at: beat, last_ok_at: beat,
             expected_interval_s: 300, mode: "live", due: 0, sent: 0, shadow: 0, errors: 0, held: 0, delivered: null }]
        : [],
    );
    const body = await (await GET()).json();
    const w = body.workers.find((x: { service: string }) => x.service === "mac-mini:seq-send-worker");
    expect(w.beatEveryS).toBe(300);
    expect(w.staleAfterS).toBe(900);
    expect(w.stale).toBe(false);
    const rv = body.workers.find((x: { service: string }) => x.service === "mac-mini:review-system");
    expect(rv.beatEveryS).toBe(300);
    expect(rv.stale).toBe(true);
  });
  it("splits held rows into past (12 wk) and upcoming", async () => {
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.seq_campaigns c") && q.includes("steps_total"))
        return [{ key: "waiting_on_claim", name: "Waiting on Claim", owner_bot: null, enabled: true, send_live: true,
          live_guard: "trigger_status", off_reason: null, steps_total: 2, steps_enabled: 2, window_open: true }];
      if (q.includes("AS future"))
        return [
          { key: "waiting_on_claim", wk: "2026-12-14", status: "cancelled", skip_reason: "claim_update_hold_1209", sent: false, future: true, n: 17 },
          { key: "waiting_on_claim", wk: "2026-12-07", status: "skipped", skip_reason: "hold_jack_1207", sent: false, future: false, n: 2 },
        ];
      return [];
    });
    const body = await (await GET()).json();
    const w = body.campaigns.find((c: { id: string }) => c.id === "seq:waiting_on_claim");
    expect(w.c11.held12w).toBe(2);
    expect(w.c11.heldUpcoming).toBe(17);
    expect(w.breakdown.holds.total).toBe(2);
    expect(w.breakdown.holdsUpcoming.total).toBe(17);
  });
  it("review-system shadow decisions are not problems", async () => {
    query.mockImplementation(async (sql: string) =>
      String(sql).includes("'rv_review_system' AS key")
        ? [{ key: "rv_review_system", wk: "2026-12-07", real: 0, not_sent: 63 }]
        : [],
    );
    const body = await (await GET()).json();
    const rv = body.campaigns.find((c: { id: string }) => c.id === "rv:review_system");
    expect(rv.notSent12w).toBe(0);
    expect(rv.shadowDecisions12w).toBe(63);
    expect(rv.notSentLabel).toBe("shadow decisions");
  });
  it("review-system exposes upcoming asks and template approval issues", async () => {
    const beat = new Date();
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.service_heartbeats")) {
        return [
          {
            service: "mac-mini:review-system",
            version: "v",
            status: "ok",
            last_beat_at: beat,
            last_ok_at: beat,
            expected_interval_s: 300,
            mode: "shadow",
            due: 13,
            sent: 0,
            shadow: 13,
            errors: 0,
            held: 13,
            delivered: null,
          },
        ];
      }
      if (q.includes("'rv_review_system' AS key")) {
        return [{ key: "rv_review_system", wk: "2026-12-07", real: 0, not_sent: 10 }];
      }
      if (q.includes("templates_approved")) {
        return [
          {
            send_enabled: false,
            send_enabled_updated: new Date("2026-10-14T16:06:22Z"),
            email_enabled: false,
            reply_link_enabled: false,
            referral_enabled: false,
            daily_cap: 3,
            last_sent: null,
            real_recent: 0,
            shadow_rows_12w: 10,
            sent_today: 0,
            sent_7d: 0,
            active_members: 14,
            upcoming: 1,
            due_now: 10,
            overdue_24h: 3,
            due_past: 13,
            next_at: new Date("2026-12-22T16:00:00Z"),
            next_day: "2026-12-22",
            next_day_count: 1,
            templates_total: 10,
            templates_approved: 0,
            latest_run_at: new Date("2026-12-22T15:11:08Z"),
            latest_run_mode: "shadow:events",
            latest_run_error: null,
          },
        ];
      }
      return [];
    });
    const body = await (await GET()).json();
    const rv = body.campaigns.find((c: { id: string }) => c.id === "rv:review_system");
    expect(rv.name).toBe("Google Reviews request");
    expect(rv.upcoming).toBe(1);
    expect(rv.dueNow).toBe(10);
    expect(rv.overdue24h).toBe(3);
    expect(rv.status).toBe("shadow");
    expect(rv.issues.some((i: string) => /0 of 10 active templates approved/.test(i))).toBe(true);
    expect(rv.working.some((w: string) => /14 active\/pending member/.test(w))).toBe(true);
  });
  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("connect ECONNREFUSED secret-host"));
    const r = await GET();
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain("secret-host");
  });
});
