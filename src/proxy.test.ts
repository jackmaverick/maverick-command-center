import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken } from "@/lib/command-center-auth";
import { proxy } from "@/proxy";

const original = { ...process.env };
afterEach(() => { process.env = { ...original }; });

const request = (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new NextRequest(`https://example.test${path}`, init);

describe("command center proxy", () => {
  it("redirects pages and returns JSON for APIs", async () => {
    process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
    process.env.COMMAND_CENTER_SESSION_SECRET = "fake-test-secret-that-is-at-least-32-characters";
    expect((await proxy(request("/campaigns"))).status).toBe(307);
    const api = await proxy(request("/api/campaigns"));
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: "Unauthorized" });
    expect((await proxy(request("/api/inbound-sales/weekly?fresh=1"))).status).toBe(401);
    expect((await proxy(request("/api/inbound-sales/monthly?fresh=1"))).status).toBe(401);
    expect((await proxy(request("/api/inbound-sales/liz-daily?fresh=1"))).status).toBe(401);
  });

  it("fails closed, while configured bearer exemptions remain available", async () => {
    process.env.CRON_SECRET = "fake-cron-secret";
    expect((await proxy(request("/api/campaigns"))).status).toBe(503);
    expect((await proxy(request("/api/inbound-sales/weekly?fresh=1"))).status).toBe(503);
    expect((await proxy(request("/api/qbo/cron", { headers: { authorization: "Bearer fake-cron-secret" } }))).status).toBe(200);
    expect((await proxy(request("/api/qbo/cron", { headers: { authorization: "Bearer wrong" } }))).status).toBe(503);
    expect((await proxy(request("/api/inbound-sales/warm", { headers: { authorization: "Bearer fake-cron-secret" } }))).status).toBe(200);
    expect((await proxy(request("/api/inbound-sales/warm", { headers: { authorization: "Bearer wrong" } }))).status).toBe(503);
  });

  it("accepts a session, protects mutations by origin, and limits API tokens to reads", async () => {
    process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
    process.env.COMMAND_CENTER_SESSION_SECRET = "fake-test-secret-that-is-at-least-32-characters";
    process.env.COMMAND_CENTER_API_TOKEN = "fake-api-token";
    const cookie = `cc_session=${createSessionToken()}`;
    expect((await proxy(request("/", { headers: { cookie } }))).status).toBe(200);
    expect((await proxy(request("/api/sync", { method: "POST", headers: { cookie } }))).status).toBe(403);
    expect((await proxy(request("/api/campaigns", { headers: { authorization: "Bearer fake-api-token" } }))).status).toBe(200);
    expect((await proxy(request("/api/campaigns", { method: "POST", headers: { authorization: "Bearer fake-api-token" } }))).status).toBe(401);
  });
});
