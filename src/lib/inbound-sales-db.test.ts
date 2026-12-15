import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({ connect: vi.fn(), query: vi.fn(), release: vi.fn() }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ connect }) }));
import { withInboundReadOnly } from "./inbound-sales-db";

beforeEach(() => {
  vi.clearAllMocks();
  query.mockResolvedValue({ rows: [] });
  connect.mockResolvedValue({ query, release });
});

describe("withInboundReadOnly", () => {
  it("leases one client, uses transaction-local and per-query limits, commits and releases", async () => {
    query.mockImplementation(async (config) => ({ rows: typeof config === "object" ? [{ n: 3 }] : [] }));
    const value = await withInboundReadOnly(async (read) => {
      const first = await read<{ n: number }>("SELECT $1 AS n", [3]);
      const second = await read("SELECT 3 AS n");
      return { first, second };
    });
    expect(value).toEqual({ first: [{ n: 3 }], second: [{ n: 3 }] });
    expect(connect).toHaveBeenCalledTimes(1);
    expect(query.mock.calls.map(([config]) => config)).toEqual([
      "BEGIN READ ONLY", "SET LOCAL statement_timeout = 30000",
      { text: "SELECT $1 AS n", values: [3], query_timeout: 35000 },
      { text: "SELECT 3 AS n", values: undefined, query_timeout: 35000 }, "COMMIT",
    ]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("rolls back on read failure, preserves the original error and releases even if rollback fails", async () => {
    const failure = new Error("statement timeout");
    query.mockImplementation(async (config) => {
      if (typeof config === "object") throw failure;
      if (config === "ROLLBACK") throw new Error("connection lost");
      return { rows: [] };
    });
    await expect(withInboundReadOnly(async (read) => read("SELECT 1"))).rejects.toBe(failure);
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(query).not.toHaveBeenCalledWith("COMMIT");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("does not attempt cleanup on a connection it never acquired", async () => {
    connect.mockRejectedValue(new Error("acquisition timeout"));
    await expect(withInboundReadOnly(async () => [])).rejects.toThrow("acquisition timeout");
    expect(query).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it("rolls back and releases on commit failure", async () => {
    query.mockImplementation(async (config) => {
      if (config === "COMMIT") throw new Error("commit failed");
      return { rows: [] };
    });
    await expect(withInboundReadOnly(async () => 1)).rejects.toThrow("commit failed");
    expect(query).toHaveBeenCalledWith("ROLLBACK");
    expect(release).toHaveBeenCalledTimes(1);
  });
});
