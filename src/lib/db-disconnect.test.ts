import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { queryReadOnly } from "./db";

const connect = vi.hoisted(() => vi.fn());
vi.mock("pg", () => ({
  Pool: class extends EventEmitter {
    connect = connect;
  },
}));

it("discards a disconnected reader and allows the next request", async () => {
  vi.stubEnv("DATABASE_URL", "postgres://localhost/test");
  try {
    const client = Object.assign(new EventEmitter(), {
      query: vi.fn(async (sql: string) => {
        if (sql === "SELECT broken") {
          client.emit("error", new Error("connection lost"));
          throw new Error("query interrupted");
        }
        return { rows: [{ ok: true }] };
      }),
      release: vi.fn(),
    });
    connect.mockResolvedValue(client);
    await expect(queryReadOnly("SELECT broken", [], 50_000)).rejects.toThrow("query interrupted");
    expect(client.query).toHaveBeenCalledWith("SET LOCAL statement_timeout = 25000");
    expect(client.release).toHaveBeenCalledWith(true);
    expect(client.listenerCount("error")).toBe(0);
    await expect(queryReadOnly("SELECT ok")).resolves.toEqual([{ ok: true }]);
    expect(client.release).toHaveBeenLastCalledWith(false);
  } finally {
    vi.unstubAllEnvs();
  }
});
