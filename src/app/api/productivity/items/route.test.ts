import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "@/lib/command-center-auth";

const { query, connect, clientQuery } = vi.hoisted(() => {
  const clientQuery = vi.fn();
  const connect = vi.fn(async () => ({
    query: clientQuery,
    release: vi.fn(),
  }));
  return {
    query: vi.fn(),
    connect,
    clientQuery,
  };
});

vi.mock("@/lib/db", () => ({
  query,
  queryOne: vi.fn(),
  getPool: () => ({ connect }),
}));

import { GET, POST } from "./route";

const original = { ...process.env };

afterEach(() => {
  process.env = { ...original };
  vi.restoreAllMocks();
  query.mockReset();
  connect.mockClear();
  clientQuery.mockReset();
});

function configureAuth() {
  process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
  process.env.COMMAND_CENTER_SESSION_SECRET =
    "fake-test-secret-that-is-at-least-32-characters";
}

function getRequest(search = "") {
  return new NextRequest(`https://example.test/api/productivity/items${search}`);
}

function postRequest(body: unknown, headers: Record<string, string> = {}) {
  configureAuth();
  const cookie = `cc_session=${createSessionToken()}`;
  return new NextRequest("https://example.test/api/productivity/items", {
    method: "POST",
    headers: {
      origin: "https://example.test",
      "content-type": "application/json",
      cookie,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("GET /api/productivity/items", () => {
  it("returns items + meta and builds filtered SELECT", async () => {
    query.mockResolvedValue([
      {
        id: "550e8400-e29b-41d4-a716-446655440000",
        external_key: null,
        parent_id: null,
        kind: "task",
        title: "Daily focus",
        details: null,
        links: [],
        tags: [],
        horizon: "daily",
        period_start: "2026-12-23",
        section: "to_be_completed",
        owner_type: "human",
        owner_key: "jack",
        priority: "high",
        status: "open",
        completed_at: null,
        completed_by: null,
        big_date: null,
        due_date: null,
        scheduled_date: "2026-12-23",
        slot_time: null,
        focus_rank: 1,
        version: 1,
        created_by: "jack",
        updated_by: "jack",
        created_at: "2026-12-22T18:00:00.000Z",
        updated_at: "2026-12-22T18:00:00.000Z",
      },
    ]);

    const response = await GET(
      getRequest("?horizon=daily&period_start=2026-12-23&owner_key=jack"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].title).toBe("Daily focus");
    expect(body.meta.count).toBe(1);
    expect(body.meta.include_completed).toBe(false);
    expect(body.meta.filters.horizon).toBe("daily");

    const [sql, params] = query.mock.calls[0];
    expect(String(sql)).toMatch(/SELECT[\s\S]*FROM public\.team_task_items/);
    expect(String(sql)).toContain("status NOT IN ('done', 'dropped')");
    expect(params).toEqual(["daily", "2026-12-23", "jack"]);
  });

  it("rejects invalid query enums", async () => {
    const response = await GET(getRequest("?horizon=yearly"));
    expect(response.status).toBe(400);
  });
});

describe("POST /api/productivity/items", () => {
  it("requires session + same-origin (never bearer-only writes)", async () => {
    configureAuth();
    process.env.COMMAND_CENTER_API_TOKEN = "fake-api-token";
    const bare = new NextRequest("https://example.test/api/productivity/items", {
      method: "POST",
      headers: {
        authorization: "Bearer fake-api-token",
        "content-type": "application/json",
        origin: "https://example.test",
      },
      body: JSON.stringify({
        title: "Nope",
        horizon: "daily",
        period_start: "2026-12-23",
        section: "to_be_completed",
        owner_type: "human",
        owner_key: "jack",
      }),
    });
    expect((await POST(bare)).status).toBe(401);

    const badOrigin = postRequest(
      {
        title: "Nope",
        horizon: "daily",
        period_start: "2026-12-23",
        section: "to_be_completed",
        owner_type: "human",
        owner_key: "jack",
      },
      { origin: "https://evil.example" },
    );
    expect((await POST(badOrigin)).status).toBe(403);
  });

  it("creates an item, stamps jack, and appends a created event", async () => {
    const createdRow = {
      id: "550e8400-e29b-41d4-a716-446655440001",
      external_key: null,
      parent_id: null,
      kind: "task",
      title: "New task",
      details: null,
      links: [],
      tags: ["kelly-2026-12-22"],
      horizon: "weekly",
      period_start: "2026-12-21",
      section: "radar",
      owner_type: "human",
      owner_key: "jack",
      priority: "medium",
      status: "open",
      completed_at: null,
      completed_by: null,
      big_date: null,
      due_date: null,
      scheduled_date: null,
      slot_time: null,
      focus_rank: null,
      version: 1,
      created_by: "jack",
      updated_by: "jack",
      created_at: "2026-12-22T19:00:00.000Z",
      updated_at: "2026-12-22T19:00:00.000Z",
    };

    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.startsWith("BEGIN") || s.startsWith("COMMIT") || s.startsWith("ROLLBACK")) {
        return { rows: [] };
      }
      if (s.includes("INSERT INTO public.team_task_items")) {
        return { rows: [createdRow] };
      }
      if (s.includes("INSERT INTO public.team_task_events")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const response = await POST(
      postRequest({
        title: "New task",
        horizon: "weekly",
        period_start: "2026-12-21",
        section: "radar",
        owner_type: "human",
        owner_key: "jack",
        tags: ["kelly-2026-12-22"],
      }),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.item.title).toBe("New task");
    expect(body.item.created_by).toBe("jack");
    expect(body.item.updated_by).toBe("jack");

    const sqls = clientQuery.mock.calls.map(([sql]) => String(sql));
    expect(sqls.some((s) => s.includes("INSERT INTO public.team_task_items"))).toBe(true);
    expect(sqls.some((s) => s.includes("INSERT INTO public.team_task_events"))).toBe(true);

    const eventCall = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO public.team_task_events"),
    );
    expect(eventCall?.[1]?.[1]).toBe("created");
    expect(eventCall?.[1]?.[2]).toBe("jack");
  });

  it("rejects invalid create bodies", async () => {
    const response = await POST(
      postRequest({
        title: "Bad owner",
        horizon: "daily",
        period_start: "2026-12-23",
        section: "to_be_completed",
        owner_type: "human",
        owner_key: "unknown-person",
      }),
    );
    expect(response.status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });
});
