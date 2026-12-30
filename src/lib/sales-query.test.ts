import { describe, expect, it } from "vitest";
import {
  SALES_CLIENT_TIMEOUT_MS,
  SALES_STATEMENT_TIMEOUT_MS,
  mapWithConcurrency,
  sectionErrorMessage,
} from "./sales-query";
import { POOL_QUERY_TIMEOUT_MS } from "./db";

describe("sales query timeouts", () => {
  it("fires the Postgres statement timeout shortly before the client timeout", () => {
    expect(SALES_CLIENT_TIMEOUT_MS).toBe(POOL_QUERY_TIMEOUT_MS);
    expect(SALES_STATEMENT_TIMEOUT_MS).toBeLessThan(SALES_CLIENT_TIMEOUT_MS);
    expect(SALES_CLIENT_TIMEOUT_MS - SALES_STATEMENT_TIMEOUT_MS).toBe(2000);
  });
});

describe("mapWithConcurrency", () => {
  it("limits how many tasks run at once and isolates rejections", async () => {
    let live = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5];
    const results = await mapWithConcurrency(items, 2, async (n) => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 10));
      live -= 1;
      if (n === 3) throw new Error("boom");
      return n * 2;
    });
    expect(peak).toBeLessThanOrEqual(2);
    expect(results[0]).toEqual({ status: "fulfilled", value: 2 });
    expect(results[2].status).toBe("rejected");
    expect(results[4]).toEqual({ status: "fulfilled", value: 10 });
  });
});

describe("sectionErrorMessage", () => {
  it("labels timeout errors clearly", () => {
    expect(
      sectionErrorMessage(
        Object.assign(new Error("Query read timeout"), { code: "57014" }),
      ),
    ).toMatch(/timed out/i);
  });
});
