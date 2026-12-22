import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "@/lib/command-center-auth";

const { connect, clientQuery } = vi.hoisted(() => {
  const clientQuery = vi.fn();
  const connect = vi.fn(async () => ({
    query: clientQuery,
    release: vi.fn(),
  }));
  return { connect, clientQuery };
});

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  getPool: () => ({ connect }),
}));

import { PATCH } from "./route";

const original = { ...process.env };
const ITEM_ID = "550e8400-e29b-41d4-a716-446655440000";

afterEach(() => {
  process.env = { ...original };
  vi.restoreAllMocks();
  connect.mockClear();
  clientQuery.mockReset();
});

function configureAuth() {
  process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
  process.env.COMMAND_CENTER_SESSION_SECRET =
    "fake-test-secret-that-is-at-least-32-characters";
}

function patchRequest(body: unknown, id = ITEM_ID, headers: Record<string, string> = {}) {
  configureAuth();
  const cookie = `cc_session=${createSessionToken()}`;
  return new NextRequest(`https://example.test/api/productivity/items/${id}`, {
    method: "PATCH",
    headers: {
      origin: "https://example.test",
      "content-type": "application/json",
      cookie,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_ID,
    external_key: null,
    parent_id: null,
    kind: "task",
    title: "Focus item",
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
    ...overrides,
  };
}

describe("PATCH /api/productivity/items/[id]", () => {
  it("returns 409 with current item on stale expected_version", async () => {
    const current = baseRow({ version: 3, title: "Newer title" });
    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.startsWith("BEGIN") || s.startsWith("ROLLBACK") || s.startsWith("COMMIT")) {
        return { rows: [] };
      }
      if (s.includes("FOR UPDATE")) return { rows: [current] };
      return { rows: [] };
    });

    const response = await PATCH(patchRequest({ expected_version: 1, title: "Stale write" }), {
      params: Promise.resolve({ id: ITEM_ID }),
    });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toBe("Version conflict");
    expect(body.item.version).toBe(3);
    expect(body.item.title).toBe("Newer title");
  });

  it("returns 404 when the item is missing", async () => {
    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.startsWith("BEGIN") || s.startsWith("ROLLBACK")) return { rows: [] };
      if (s.includes("FOR UPDATE")) return { rows: [] };
      return { rows: [] };
    });

    const response = await PATCH(patchRequest({ expected_version: 1, status: "done" }), {
      params: Promise.resolve({ id: ITEM_ID }),
    });
    expect(response.status).toBe(404);
  });

  it("marks done with completed_at/completed_by and logs status_changed", async () => {
    const current = baseRow({ version: 2, status: "open" });
    const updated = baseRow({
      version: 3,
      status: "done",
      completed_at: "2026-12-22T20:00:00.000Z",
      completed_by: "jack",
    });

    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.startsWith("BEGIN") || s.startsWith("COMMIT") || s.startsWith("ROLLBACK")) {
        return { rows: [] };
      }
      if (s.includes("FOR UPDATE")) return { rows: [current] };
      if (s.includes("UPDATE public.team_task_items")) return { rows: [updated] };
      if (s.includes("INSERT INTO public.team_task_events")) return { rows: [] };
      return { rows: [] };
    });

    const response = await PATCH(patchRequest({ expected_version: 2, status: "done" }), {
      params: Promise.resolve({ id: ITEM_ID }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.item.status).toBe("done");
    expect(body.item.completed_by).toBe("jack");
    expect(body.item.version).toBe(3);

    const updateSql = String(
      clientQuery.mock.calls.find(([sql]) => String(sql).includes("UPDATE public.team_task_items"))?.[0],
    );
    expect(updateSql).toMatch(/WHERE id = \$\d+ AND version = \$\d+/);
    expect(updateSql).toContain("version = version + 1");
    expect(updateSql).toContain("completed_at");
    expect(updateSql).toContain("completed_by");

    const eventArgs = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO public.team_task_events"),
    )?.[1] as unknown[];
    expect(eventArgs?.[1]).toBe("status_changed");
    expect(eventArgs?.[3]).toBe("open");
    expect(eventArgs?.[4]).toBe("done");
  });

  it("clears completed_at when reopening from done", async () => {
    const current = baseRow({
      version: 4,
      status: "done",
      completed_at: "2026-12-22T20:00:00.000Z",
      completed_by: "jack",
    });
    const updated = baseRow({
      version: 5,
      status: "open",
      completed_at: null,
      completed_by: null,
    });

    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.startsWith("BEGIN") || s.startsWith("COMMIT") || s.startsWith("ROLLBACK")) {
        return { rows: [] };
      }
      if (s.includes("FOR UPDATE")) return { rows: [current] };
      if (s.includes("UPDATE public.team_task_items")) return { rows: [updated] };
      if (s.includes("INSERT INTO public.team_task_events")) return { rows: [] };
      return { rows: [] };
    });

    const response = await PATCH(patchRequest({ expected_version: 4, status: "open" }), {
      params: Promise.resolve({ id: ITEM_ID }),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.item.status).toBe("open");
    expect(body.item.completed_at).toBeNull();
    expect(body.item.completed_by).toBeNull();

    const updateCall = clientQuery.mock.calls.find(([sql]) =>
      String(sql).includes("UPDATE public.team_task_items"),
    );
    const params = updateCall?.[1] as unknown[];
    expect(params).toContain(null);
  });

  it("rejects bearer-only and invalid uuid", async () => {
    configureAuth();
    process.env.COMMAND_CENTER_API_TOKEN = "fake-api-token";
    const bearerOnly = new NextRequest(
      `https://example.test/api/productivity/items/${ITEM_ID}`,
      {
        method: "PATCH",
        headers: {
          authorization: "Bearer fake-api-token",
          origin: "https://example.test",
          "content-type": "application/json",
        },
        body: JSON.stringify({ expected_version: 1, status: "done" }),
      },
    );
    expect(
      (
        await PATCH(bearerOnly, {
          params: Promise.resolve({ id: ITEM_ID }),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await PATCH(patchRequest({ expected_version: 1, status: "done" }, "not-a-uuid"), {
          params: Promise.resolve({ id: "not-a-uuid" }),
        })
      ).status,
    ).toBe(400);
  });
});
