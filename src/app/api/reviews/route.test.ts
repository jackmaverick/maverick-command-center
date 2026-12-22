import { afterEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", () => ({ query }));

import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  query.mockReset();
});

describe("GET /api/reviews", () => {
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

  it("never returns phone, email, or message bodies as selected columns", async () => {
    query.mockResolvedValue([]);
    await GET();
    for (const [sql] of query.mock.calls) {
      const s = String(sql);
      expect(s).not.toMatch(
        /SELECT[\s\S]*?\b(phone|email|to_number|from_number|to_addr|from_addr|body|message_text)\b\s*(,|FROM)/i,
      );
    }
  });

  it("returns 200 with no-store and shadow mode when send_enabled is false", async () => {
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.rv_settings")) {
        return [
          { key: "send_enabled", value: false, updated_at: new Date("2026-10-14T16:06:22Z") },
          { key: "email_enabled", value: false, updated_at: null },
          { key: "reply_link_enabled", value: false, updated_at: null },
          { key: "referral_enabled", value: false, updated_at: null },
          { key: "daily_cap", value: 3, updated_at: null },
          {
            key: "window",
            value: { tz: "America/Chicago", end: "19:00", days: [1, 2, 3, 4, 5, 6], start: "08:00" },
            updated_at: null,
          },
        ];
      }
      if (q.includes("FROM public.rv_templates")) {
        return [
          {
            id: "ask_v1",
            step: "ask",
            channel: "sms",
            active: true,
            approved_by: null,
            approved_at: null,
          },
          {
            id: "yes_link_v1",
            step: "yes_link",
            channel: "sms",
            active: true,
            approved_by: null,
            approved_at: null,
          },
        ];
      }
      if (q.includes("FROM public.rv_runs")) {
        return [
          {
            started_at: new Date("2026-12-22T15:11:08Z"),
            finished_at: new Date("2026-12-22T15:11:50Z"),
            mode: "shadow:events",
            error: null,
            stats: { held: 13, mode: "shadow", delivered: 0 },
          },
        ];
      }
      if (q.includes("active_members")) {
        return [
          {
            active_members: 14,
            upcoming: 1,
            due_now: 10,
            overdue_24h: 3,
            next_at: new Date("2026-12-22T16:00:00Z"),
          },
        ];
      }
      if (q.includes("generate_series")) {
        return [
          { day: "2026-12-21", real_sends: 0, shadow_enrollments: 2, google_reviews: 0 },
          { day: "2026-12-22", real_sends: 0, shadow_enrollments: 1, google_reviews: 0 },
        ];
      }
      if (q.includes("FULL OUTER JOIN")) {
        return [{ wk: "2026-12-15", real_sends: 0, shadow_enrollments: 5, google_reviews: 1 }];
      }
      if (q.includes("FROM public.rv_members_v") && q.includes("homeowner")) {
        return [
          {
            id: "m1",
            homeowner: "Kurt Nichols",
            street: "5625 Kenwood Avenue",
            job_number: "2973",
            profile_name: "Maverick Roofing Overland Park/Leawood",
            status: "active",
            status_reason: null,
            next_channel: "sms",
            current_step: 0,
            next_step_at: new Date("2026-12-22T16:00:00Z"),
            joined_at: new Date("2026-12-22T14:08:12Z"),
            joined_in_shadow: true,
            last_touch_at: null,
            touches_sent: 0,
            touches_max: 3,
          },
        ];
      }
      if (q.includes("FROM public.google_reviews") && q.includes("AS total")) {
        return [{ total: 120, reviews_14d: 0, avg_stars: 4.9 }];
      }
      return [];
    });

    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const body = await r.json();
    expect(body.available).toBe(true);
    expect(body.summary.mode).toBe("shadow");
    expect(body.summary.templatesApproved).toBe(0);
    expect(body.summary.templatesTotal).toBe(2);
    expect(body.summary.upcomingAsks).toBe(1);
    expect(body.summary.shadowEnrollments14d).toBe(3);
    expect(body.summary.realSends14d).toBe(0);
    expect(body.queue).toHaveLength(1);
    expect(body.queue[0].homeowner).toBe("Kurt Nichols");
    expect(body.queue[0].joinedInShadow).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/to_number|from_number|"phone"|"email"|"body"/i);
  });

  it("marks live when send_enabled is true", async () => {
    query.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("FROM public.rv_settings")) {
        return [{ key: "send_enabled", value: true, updated_at: null }];
      }
      if (q.includes("FROM public.rv_templates")) {
        return [
          {
            id: "ask_v1",
            step: "ask",
            channel: "sms",
            active: true,
            approved_by: "jack",
            approved_at: new Date("2026-12-01T00:00:00Z"),
          },
        ];
      }
      return [];
    });
    const body = await (await GET()).json();
    expect(body.summary.mode).toBe("live");
    expect(body.summary.templatesReady).toBe(true);
  });

  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("connect ECONNREFUSED secret-host"));
    const r = await GET();
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain("secret-host");
  });
});
