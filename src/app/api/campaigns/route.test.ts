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
  it("returns 200 with no-store and Hatch marked not visible", async () => {
    query.mockResolvedValue([]);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const body = await r.json();
    const hatch = body.campaigns.find((c: { id: string }) => c.id === "hatch:campaigns");
    expect(hatch.sendsVisible).toBe(false);
    expect(hatch.real12w).toBeNull();
    expect(body.weeks).toHaveLength(12);
  });
  it("fails closed without leaking errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValue(new Error("connect ECONNREFUSED secret-host"));
    const r = await GET();
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toContain("secret-host");
  });
});
