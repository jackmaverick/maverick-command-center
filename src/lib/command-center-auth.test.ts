import { afterEach, describe, expect, it } from "vitest";
import {
  authConfig,
  createSessionToken,
  safeNext,
  verifyPassword,
  verifySessionToken,
} from "@/lib/command-center-auth";

const original = { ...process.env };

afterEach(() => {
  process.env = { ...original };
});

function configure() {
  process.env.COMMAND_CENTER_PASSWORD = "fake-test-password";
  process.env.COMMAND_CENTER_SESSION_SECRET = "fake-test-secret-that-is-at-least-32-characters";
}

describe("command center auth", () => {
  it("fails closed when either required variable is missing or too short", () => {
    delete process.env.COMMAND_CENTER_PASSWORD;
    process.env.COMMAND_CENTER_SESSION_SECRET = "short";
    expect(authConfig()).toEqual({ configured: false, missing: ["COMMAND_CENTER_PASSWORD", "COMMAND_CENTER_SESSION_SECRET"] });
  });

  it("rejects tampering, expiry, and a password change", () => {
    configure();
    const now = Date.UTC(2026, 0, 1);
    const token = createSessionToken(now);
    expect(verifySessionToken(token, now)).toBe(true);
    expect(verifySessionToken(`${token}x`, now)).toBe(false);
    expect(verifySessionToken(token, now + 30 * 24 * 60 * 60 * 1000)).toBe(false);
    process.env.COMMAND_CENTER_PASSWORD = "changed-test-password";
    expect(verifySessionToken(token, now)).toBe(false);
  });

  it("compares passwords and validates local redirects", () => {
    configure();
    expect(verifyPassword("fake-test-password")).toBe(true);
    expect(verifyPassword("wrong")).toBe(false);
    expect(safeNext("/campaigns?view=all")).toBe("/campaigns?view=all");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext("/login/reset")).toBe("/");
    expect(safeNext("/api/campaigns")).toBe("/");
  });
});
