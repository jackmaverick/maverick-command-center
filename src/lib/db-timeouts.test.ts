import { describe, expect, it } from "vitest";
import {
  POOL_QUERY_TIMEOUT_MS,
  POOL_STATEMENT_TIMEOUT_MS,
  QUERY_READ_ONLY_TIMEOUT_MS,
} from "./db";
import {
  SALES_CLIENT_TIMEOUT_MS,
  SALES_STATEMENT_TIMEOUT_MS,
} from "./sales-query";

describe("read timeouts", () => {
  it("keeps shared pool ceilings aligned and statement timeout under the client", () => {
    expect(POOL_QUERY_TIMEOUT_MS).toBe(30000);
    expect(POOL_STATEMENT_TIMEOUT_MS).toBe(POOL_QUERY_TIMEOUT_MS);
    // queryReadOnly defaults under the pool client ceiling so Postgres cancels first.
    expect(QUERY_READ_ONLY_TIMEOUT_MS).toBe(25000);
    expect(QUERY_READ_ONLY_TIMEOUT_MS).toBeLessThan(POOL_QUERY_TIMEOUT_MS);
  });

  it("sales routes keep statement_timeout under the client timeout", () => {
    expect(SALES_STATEMENT_TIMEOUT_MS).toBeLessThan(SALES_CLIENT_TIMEOUT_MS);
    expect(SALES_CLIENT_TIMEOUT_MS).toBe(POOL_QUERY_TIMEOUT_MS);
    expect(SALES_CLIENT_TIMEOUT_MS - SALES_STATEMENT_TIMEOUT_MS).toBe(2000);
  });
});
