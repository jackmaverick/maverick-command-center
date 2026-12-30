import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const protectedRead = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({
  query: async () => [],
  queryReadOnly: async (sql: string) => sql.includes("v_true_close_rate_monthly")
    ? protectedRead()
    : [{ clean_leads: "10", same_month_net_sold: "3" }],
}));

it("keeps weekly sales on appointment timeout and retries the missing rate", async () => {
  protectedRead.mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValue([{ held_n: "5", held_sold_n: "2", protected_close_rate_pct: "40" }]);
  const req = new NextRequest("https://example.org/api/sales?period=week");
  const partial = await GET(req);
  expect(partial.status).toBe(200);
  expect((await partial.json()).summary).toMatchObject({
    monthlyCloseRate: 30, protectedCloseRate: null, protectedCloseSample: null,
  });
  const retry = await GET(req);
  expect((await retry.json()).summary.protectedCloseRate).toBe(40);
  const month = await GET(new NextRequest("https://example.org/api/sales?period=month"));
  expect((await month.json()).period.key).toBe("month");
  expect(protectedRead).toHaveBeenCalledTimes(2);
});
