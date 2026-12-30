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
  it("keeps the shared pool client and session statement ceilings aligned", () => {
    expect(POOL_QUERY_TIMEOUT_MS).toBe(30000);
    expect(POOL_STATEMENT_TIMEOUT_MS).toBe(30000);
    // queryReadOnly may raise statement_timeout above the pool client ceiling
    // for long CSR views; sales routes use sales-query.ts instead.
    expect(QUERY_READ_ONLY_TIMEOUT_MS).toBe(50000);
  });

  it("sales routes keep statement_timeout under the client timeout", () => {
    expect(SALES_STATEMENT_TIMEOUT_MS).toBeLessThan(SALES_CLIENT_TIMEOUT_MS);
    expect(SALES_CLIENT_TIMEOUT_MS).toBe(POOL_QUERY_TIMEOUT_MS);
  });
});
