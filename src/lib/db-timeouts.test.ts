import { describe, expect, it } from "vitest";
import { POOL_QUERY_TIMEOUT_MS, POOL_STATEMENT_TIMEOUT_MS, QUERY_READ_ONLY_TIMEOUT_MS } from "./db";

describe("read timeouts", () => {
  it("gives read-only queries 25s and the pool 30s for both client and statement timeouts", () => {
    expect(QUERY_READ_ONLY_TIMEOUT_MS).toBe(25000);
    expect(POOL_QUERY_TIMEOUT_MS).toBe(30000);
    expect(POOL_STATEMENT_TIMEOUT_MS).toBe(30000);
    expect(POOL_STATEMENT_TIMEOUT_MS).toBeGreaterThanOrEqual(QUERY_READ_ONLY_TIMEOUT_MS);
    expect(POOL_QUERY_TIMEOUT_MS).toBeGreaterThanOrEqual(QUERY_READ_ONLY_TIMEOUT_MS);
  });
});
