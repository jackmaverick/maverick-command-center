import { describe, expect, it, vi } from "vitest";

const queryReadOnly = vi.hoisted(() =>
  vi.fn(async (..._args: [string?, unknown[]?, number?]) => [] as unknown[]),
);
vi.mock("@/lib/db", () => ({ queryReadOnly }));

import { loadMonthly } from "./inbound-sales-monthly-api";

describe("loadMonthly", () => {
  it("runs the three monthly selects through queryReadOnly with a 25s timeout", async () => {
    const body = await loadMonthly("2026-12-16");
    expect(queryReadOnly).toHaveBeenCalledTimes(3);
    for (const call of queryReadOnly.mock.calls) expect(call[2]).toBe(25000);
    expect(body.windows.today).toBe("2026-12-16");
    expect(body.generatedAt).toEqual(expect.any(String));
  });
});
