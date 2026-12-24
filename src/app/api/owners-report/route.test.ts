import { afterEach, describe, expect, it, vi } from "vitest";

const { queryReadOnly } = vi.hoisted(() => ({ queryReadOnly: vi.fn() }));
vi.mock("@/lib/db", () => ({ queryReadOnly, query: queryReadOnly }));

import { evictServerCacheByPrefix } from "@/lib/server-cache";
import { GET } from "./route";

function req(url: string) {
  return new Request(url) as unknown as Parameters<typeof GET>[0];
}

afterEach(() => {
  vi.restoreAllMocks();
  queryReadOnly.mockReset();
  evictServerCacheByPrefix("owners-report:");
});

describe("GET /api/owners-report", () => {
  it("only issues SELECT statements through the read-only helper", async () => {
    queryReadOnly.mockResolvedValue([]);
    await GET(req("http://localhost/api/owners-report?window=mtd"));
    expect(queryReadOnly).toHaveBeenCalled();
    for (const [sql] of queryReadOnly.mock.calls) {
      const s = String(sql).trim().toUpperCase();
      expect(s.startsWith("SELECT") || s.startsWith("WITH")).toBe(true);
      expect(s).not.toMatch(
        /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT)\b/,
      );
    }
  });

  it("casts IDEA_AGG_SQL window params as timestamptz for AT TIME ZONE", async () => {
    queryReadOnly.mockResolvedValue([]);
    await GET(req("http://localhost/api/owners-report?window=mtd"));
    const ideaAggSql = queryReadOnly.mock.calls
      .map(([sql]) => String(sql))
      .find((sql) => sql.includes("idea_spend") && sql.includes("AT TIME ZONE"));
    expect(ideaAggSql).toBeDefined();
    expect(ideaAggSql).toContain("$1::timestamptz");
    expect(ideaAggSql).toContain("$2::timestamptz");
  });

  it("never selects phone or email columns", async () => {
    queryReadOnly.mockResolvedValue([]);
    await GET(req("http://localhost/api/owners-report?window=mtd"));
    for (const [sql] of queryReadOnly.mock.calls) {
      const s = String(sql);
      expect(s).not.toMatch(
        /\b(mobile_phone|home_phone|work_phone|email|primary_contact_email|primary_contact_number)\b/i,
      );
    }
  });

  it("falls back gracefully when marketing schema is missing (42P01)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    queryReadOnly.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("marketing.")) {
        throw Object.assign(
          new Error('relation "marketing.idea_registry" does not exist'),
          { code: "42P01" },
        );
      }
      // byLeadSource funnel
      return [
        {
          source_name: "Website",
          leads: 4,
          sold_jobs: 1,
          revenue: 18000,
          billed_revenue: 12000,
          final_gp: 4500,
          sold_pending_gp: 0,
        },
        {
          source_name: "Unknown",
          leads: 2,
          sold_jobs: 0,
          revenue: 0,
          billed_revenue: 0,
          final_gp: 0,
          sold_pending_gp: 0,
        },
      ];
    });

    const response = await GET(
      req("http://localhost/api/owners-report?window=mtd"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.available).toBe(true);
    expect(body.marketingSchemaReady).toBe(false);
    expect(body.window.timezone).toBe("America/Chicago");
    expect(body.byLeadSource).toHaveLength(2);
    expect(body.byLeadSource[0].source).toBe("Website");
    expect(body.ideas).toEqual([]);
    expect(body.recentActivities).toEqual([]);
    expect(body.kpis.leads).toBe(6);
    expect(body.kpis.soldJobs).toBe(1);
    expect(body.kpis.revenue).toBe(18000);
    expect(body.kpis.finalGrossProfit).toBe(4500);
    expect(body.kpis.spend).toBe(0);
    expect(body.kpis.roi).toBeNull(); // never 0 when spend is 0
    expect(JSON.stringify(body)).not.toMatch(/@|phone|8014066813/i);
  });

  it("returns null ROI (not 0) when marketing spend is zero", async () => {
    queryReadOnly.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("COALESCE(NULLIF(TRIM(j.source_name)") && !q.includes("marketing.")) {
        return [
          {
            source_name: "Direct Mail",
            leads: 3,
            sold_jobs: 1,
            revenue: 9000,
            billed_revenue: 9000,
            final_gp: 3000,
            sold_pending_gp: 0,
          },
        ];
      }
      if (q.includes("idea_ids AS") || q.includes("FROM idea_ids")) {
        return [
          {
            idea_id: "MV001",
            idea_name: "Gingerbread Holiday Social",
            status: "draft",
            channels: ["instagram"],
            spend: 0,
            activities: 2,
            volume: 10,
            bots: ["postiz-bot"],
            leads: 1,
            sold_jobs: 1,
            revenue: 9000,
            final_gp: 3000,
            sold_pending_gp: 0,
          },
          {
            idea_id: "unknown",
            idea_name: "Unknown attribution",
            status: null,
            channels: [],
            spend: 0,
            activities: 0,
            volume: 0,
            bots: [],
            leads: 2,
            sold_jobs: 0,
            revenue: 0,
            final_gp: 0,
            sold_pending_gp: 0,
          },
        ];
      }
      if (q.includes("bot_activity_log") && q.includes("LIMIT 25")) {
        return [];
      }
      if (q.includes("bot_activity_log")) {
        return [
          {
            id: "act-1",
            launched_at: new Date("2026-12-10T15:00:00Z"),
            bot_name: "postiz-bot",
            idea_id: "MV001",
            activity_type: "social_post",
            channel: "instagram",
            volume: 5,
            spend: 0,
            spend_status: "none",
            vendor_ref: null,
            summary: "Posted gingerbread slide 1",
            evidence: { url: "https://example.com/post/1" },
          },
        ];
      }
      if (q.includes("v_job_attribution")) {
        return [
          {
            idea_id: "MV001",
            job_jnid: "job1",
            job_number: "4100",
            homeowner: "Pat Homeowner",
            street: "12 Oak Ave",
            sold: true,
            sold_value: 9000,
            final_gross_profit: 3000,
            is_final_gp_ready: true,
          },
        ];
      }
      return [];
    });

    const response = await GET(
      req("http://localhost/api/owners-report?window=mtd"),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.marketingSchemaReady).toBe(true);
    expect(body.kpis.roi).toBeNull();
    expect(body.kpis.unknownAttributionPct).toBeCloseTo(66.7, 1);
    expect(body.ideas[0].roi).toBeNull();
    expect(body.ideas[0].attributedJobs[0].label).toContain("Pat Homeowner");
    expect(body.ideas[0].attributedJobs[0].label).toContain("(4100)");
    expect(JSON.stringify(body)).not.toMatch(/mobile_phone|@gmail/i);
  });

  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    queryReadOnly.mockRejectedValue(
      new Error("connect ECONNREFUSED secret-host"),
    );
    const response = await GET(
      req("http://localhost/api/owners-report?window=mtd"),
    );
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret-host");
  });
});
