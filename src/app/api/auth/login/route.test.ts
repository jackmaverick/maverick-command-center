import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const original = { ...process.env };
afterEach(() => { process.env = { ...original }; });

function configure() {
  process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
  process.env.COMMAND_CENTER_SESSION_SECRET = "fake-test-secret-that-is-at-least-32-characters";
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("https://example.test/api/auth/login", { method: "POST", headers: { origin: "https://example.test", "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

describe("POST /api/auth/login", () => {
  it("sets the session cookie and rejects open redirects", async () => {
    configure();
    const response = await POST(post({ password: "fake-test-password", next: "https://evil.example" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, redirectTo: "/" });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("cc_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
    expect(cookie).toContain("Max-Age=2592000");
  });

  it("rejects bad origin and wrong passwords", async () => {
    configure();
    expect((await POST(post({ password: "fake-test-password" }, { origin: "https://other.example" }))).status).toBe(403);
    expect((await POST(post({ password: "wrong" }, { "x-forwarded-for": "login-test-wrong" }))).status).toBe(401);
  });
});
