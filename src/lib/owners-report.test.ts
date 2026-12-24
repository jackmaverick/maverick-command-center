import { describe, expect, it } from "vitest";
import {
  computeCpl,
  computeCps,
  computeRoi,
  computeUnknownAttributionPct,
  evidenceLinks,
  formatAttributedJobLabel,
  isMarketingSchemaMissing,
  resolveOwnersReportWindow,
} from "./owners-report";

describe("resolveOwnersReportWindow", () => {
  // Wednesday Dec 24, 2026 18:00 UTC = 12:00 CT (CST, UTC-6)
  const now = new Date("2026-12-24T18:00:00.000Z");

  it("defaults to MTD in America/Chicago", () => {
    const w = resolveOwnersReportWindow(undefined, null, null, now);
    expect(w.key).toBe("mtd");
    expect(w.timezone).toBe("America/Chicago");
    expect(w.fromKey).toBe("2026-12-01");
    expect(w.toKey).toBe("2026-12-24");
    expect(w.label).toBe("Month to Date");
    // Start of Dec 1 CT = 2026-12-01T06:00:00.000Z (CST)
    expect(w.from.toISOString()).toBe("2026-12-01T06:00:00.000Z");
    expect(w.to.toISOString()).toBe(now.toISOString());
  });

  it("resolves WTD from Monday CT", () => {
    const w = resolveOwnersReportWindow("wtd", null, null, now);
    expect(w.key).toBe("wtd");
    // Dec 24 2026 is Thursday; week starts Monday Dec 21
    expect(w.fromKey).toBe("2026-12-21");
    expect(w.from.toISOString()).toBe("2026-12-21T06:00:00.000Z");
  });

  it("resolves QTD and YTD in CT", () => {
    const qtd = resolveOwnersReportWindow("qtd", null, null, now);
    expect(qtd.fromKey).toBe("2026-10-01");
    const ytd = resolveOwnersReportWindow("ytd", null, null, now);
    expect(ytd.fromKey).toBe("2026-01-01");
    expect(ytd.from.toISOString()).toBe("2026-01-01T06:00:00.000Z");
  });

  it("resolves custom inclusive YYYY-MM-DD bounds in CT", () => {
    const w = resolveOwnersReportWindow(
      "custom",
      "2026-11-15",
      "2026-12-20",
      now,
    );
    expect(w.key).toBe("custom");
    expect(w.fromKey).toBe("2026-11-15");
    expect(w.toKey).toBe("2026-12-20");
    expect(w.from.toISOString()).toBe("2026-11-15T06:00:00.000Z");
    // Exclusive end of Dec 20 CT = Dec 21 06:00Z
    expect(w.to.toISOString()).toBe("2026-12-21T06:00:00.000Z");
  });

  it("swaps inverted custom bounds safely", () => {
    const w = resolveOwnersReportWindow(
      "custom",
      "2026-12-20",
      "2026-11-15",
      now,
    );
    expect(w.fromKey).toBe("2026-12-20");
    expect(w.toKey).toBe("2026-12-20");
  });
});

describe("computeRoi", () => {
  it("returns null when spend is 0 — never 0", () => {
    expect(computeRoi(12000, 0)).toBeNull();
    expect(computeRoi(0, 0)).toBeNull();
  });

  it("returns final GP / spend when spend > 0", () => {
    expect(computeRoi(12000, 4000)).toBe(3);
    expect(computeRoi(1000, 3000)).toBe(0.33);
  });
});

describe("computeUnknownAttributionPct", () => {
  it("returns 0 when there are no leads", () => {
    expect(computeUnknownAttributionPct(0, 0)).toBe(0);
  });

  it("rounds unknown attribution percentage to 1 decimal", () => {
    expect(computeUnknownAttributionPct(1, 3)).toBe(33.3);
    expect(computeUnknownAttributionPct(0, 10)).toBe(0);
    expect(computeUnknownAttributionPct(10, 10)).toBe(100);
  });
});

describe("computeCpl / computeCps", () => {
  it("returns null when spend or denominator is 0", () => {
    expect(computeCpl(0, 5)).toBeNull();
    expect(computeCpl(100, 0)).toBeNull();
    expect(computeCps(0, 2)).toBeNull();
    expect(computeCps(100, 0)).toBeNull();
  });

  it("computes cost ratios", () => {
    expect(computeCpl(1000, 4)).toBe(250);
    expect(computeCps(1000, 2)).toBe(500);
  });
});

describe("isMarketingSchemaMissing", () => {
  it("detects Postgres 42P01 and 3F000", () => {
    expect(
      isMarketingSchemaMissing(
        Object.assign(new Error('relation "marketing.idea_registry" does not exist'), {
          code: "42P01",
        }),
      ),
    ).toBe(true);
    expect(
      isMarketingSchemaMissing(
        Object.assign(new Error("schema marketing does not exist"), {
          code: "3F000",
        }),
      ),
    ).toBe(true);
  });

  it("does not treat unrelated errors as missing schema", () => {
    expect(isMarketingSchemaMissing(new Error("connect ECONNREFUSED"))).toBe(
      false,
    );
  });
});

describe("evidenceLinks / formatAttributedJobLabel", () => {
  it("extracts https evidence urls", () => {
    expect(
      evidenceLinks({
        url: "https://example.com/a",
        links: [{ label: "Sheet", url: "https://example.com/b" }],
      }),
    ).toEqual([
      { label: "https://example.com/a", url: "https://example.com/a" },
      { label: "Sheet", url: "https://example.com/b" },
    ]);
  });

  it("formats homeowner · street (job#) without PII fields", () => {
    expect(
      formatAttributedJobLabel({
        homeowner: "Jane Doe",
        street: "100 Main St",
        jobNumber: "3001",
      }),
    ).toBe("Jane Doe · 100 Main St (3001)");
  });
});
