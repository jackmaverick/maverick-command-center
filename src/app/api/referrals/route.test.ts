import { afterEach, describe, expect, it, vi } from "vitest";

const { queryReadOnly } = vi.hoisted(() => ({ queryReadOnly: vi.fn() }));
vi.mock("@/lib/db", () => ({ queryReadOnly, query: queryReadOnly }));

import { evictServerCacheByPrefix } from "@/lib/server-cache";
import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  queryReadOnly.mockReset();
  evictServerCacheByPrefix("referrals:");
});

describe("GET /api/referrals", () => {
  it("only issues SELECT statements through the read-only helper", async () => {
    queryReadOnly.mockResolvedValue([]);
    await GET();
    expect(queryReadOnly).toHaveBeenCalled();
    for (const [sql] of queryReadOnly.mock.calls) {
      const s = String(sql).trim().toUpperCase();
      expect(s.startsWith("SELECT") || s.startsWith("WITH")).toBe(true);
      expect(s).not.toMatch(
        /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT)\b/,
      );
    }
  });

  it("never selects phone or email columns", async () => {
    queryReadOnly.mockResolvedValue([]);
    await GET();
    for (const [sql] of queryReadOnly.mock.calls) {
      const s = String(sql);
      expect(s).not.toMatch(
        /\b(mobile_phone|home_phone|work_phone|email|primary_contact_email|primary_contact_number)\b/i,
      );
    }
  });

  it("excludes archived/test rows from KPIs while returning them separately", async () => {
    queryReadOnly.mockImplementation(async (sql: string) => {
      const q = String(sql);
      if (q.includes("j.source_name = $1") && q.includes("archived_or_test")) {
        return [
          {
            jnid: "live1",
            number: "3001",
            name: "Live Customer - 100 Main",
            primary_contact_name: "Live Customer",
            address_line1: "100 Main St",
            status_name: "Estimating",
            description:
              "Live Customer was referred by Pat Friend (Customer) via ReferPro.",
            created_at: new Date("2026-12-01T16:00:00Z"),
            sold: false,
            sold_value: 0,
            final_gross_profit: null,
            is_final_gp_ready: false,
            archived_or_test: false,
          },
          {
            jnid: "test1",
            number: "2895",
            name: "ReferPro Lead - d99718de-cdd8-4751-b7e8-7efa8de603af",
            primary_contact_name: "Test Customer",
            address_line1: null,
            status_name: "Lead",
            description:
              "Test Customer was referred by Nick Carter (Customer) via ReferPro.",
            created_at: new Date("2026-11-03T20:36:51Z"),
            sold: false,
            sold_value: 0,
            final_gross_profit: null,
            is_final_gp_ready: false,
            archived_or_test: true,
          },
        ];
      }
      if (q.includes("ILIKE '%referral%'")) {
        return [
          {
            source_name: "Customer Referral",
            leads: 10,
            sold_jobs: 3,
            revenue: 45000,
            final_gp: 12000,
          },
          {
            source_name: "ReferPro",
            leads: 1,
            sold_jobs: 0,
            revenue: 0,
            final_gp: 0,
          },
        ];
      }
      return [];
    });

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.available).toBe(true);
    expect(body.kpis.leads).toBe(1);
    expect(body.archivedOrTestCount).toBe(1);
    expect(body.leads).toHaveLength(1);
    expect(body.leads[0].referrer).toBe("Pat Friend");
    expect(body.archivedOrTestLeads[0].referrer).toBe("Nick Carter");
    expect(body.sources[0].source).toBe("Customer Referral");
    expect(JSON.stringify(body)).not.toMatch(/8014066813|nick@test\.com/i);
  });

  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    queryReadOnly.mockRejectedValue(
      new Error("connect ECONNREFUSED secret-host"),
    );
    const response = await GET();
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret-host");
  });
});
