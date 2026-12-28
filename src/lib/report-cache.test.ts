import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cachedReport, invalidateReport } from "./report-cache";
import { prepareReports, reports } from "./navigation-data";
import { QueryClient } from "@tanstack/react-query";

const request = (path: string) => new NextRequest("https://example.org" + path);

it("shares exact defaults only, keeps responses private and invalidates writes", async () => {
  const path = "/api/example?period=month";
  const load = vi.fn(async () => Response.json({ count: 3 }));
  const get = cachedReport([path], 60, load);
  const pair = await Promise.all([get(request(path)), get(request(path))]);
  for (const r of pair) expect(await r.json()).toEqual({ count: 3 });
  const hit = await get(request(path));
  expect(hit.headers.get("cache-control")).toBe("private, no-store");
  expect(hit.headers.get("x-report-cache")).toBe("hit");
  expect(load).toHaveBeenCalledTimes(1);
  await get(request(path + "&segment=insurance"));
  await invalidateReport(path);
  await get(request(path));
  expect(load).toHaveBeenCalledTimes(3);
});

it("retries partial and failed reads without storing them", async () => {
  const load = vi.fn()
    .mockResolvedValueOnce(Response.json({}, { status: 500 }))
    .mockResolvedValueOnce(Response.json({}, { headers: { "X-Partial-Data": "costs" } }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  const get = cachedReport(["/api/partial"], 60, load);
  const req = request("/api/partial");
  expect((await get(req)).status).toBe(500);
  await get(req);
  expect(await (await get(req)).json()).toEqual({ ok: true });
});

it("shares scorecard feeds across pages and never preloads a forced refresh", async () => {
  const client = new QueryClient();
  const fetcher = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetcher);
  try {
    for (const href of ["/liz", "/monthly-pace", "/inbound-sales", "/settings"]) prepareReports(client, href);
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
    expect(fetcher).toHaveBeenCalledTimes(4);
    for (const [key, url] of reports["/liz"]) {
      expect(url).not.toContain("fresh=");
      expect(client.getQueryData(key)).toEqual({ ok: true });
    }
  } finally {
    client.clear();
    vi.unstubAllGlobals();
  }
});
