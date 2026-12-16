import { describe, expect, it } from "vitest";
import { shouldCatchUp, wantsFresh } from "./fresh-query";

describe("fresh query flag", () => {
  it("is only the fresh=1 search param", () => {
    expect(wantsFresh(new Request("https://example.test/api/inbound-sales/weekly?fresh=1"))).toBe(true);
    expect(wantsFresh(new Request("https://example.test/api/inbound-sales/weekly"))).toBe(false);
    expect(wantsFresh(new Request("https://example.test/api/inbound-sales/weekly?fresh=0"))).toBe(false);
  });

  it("pauses while hidden and catches up after 15 minutes", () => {
    const start = 1_000_000;
    expect(shouldCatchUp(start, start + 14 * 60 * 1000, false)).toBe(false);
    expect(shouldCatchUp(start, start + 15 * 60 * 1000, false)).toBe(true);
    expect(shouldCatchUp(start, start + 20 * 60 * 1000, true)).toBe(false);
    expect(shouldCatchUp(0, start + 20 * 60 * 1000, false)).toBe(false);
  });
});
