import crypto from "node:crypto";

export const SESSION_COOKIE_NAME = "cc_session";
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const PASSWORD_HASH_PREFIX_LENGTH = 16;

export type AuthConfig = {
  configured: boolean;
  missing: string[];
};

export function authConfig(): AuthConfig {
  const missing: string[] = [];
  if (!process.env.COMMAND_CENTER_PASSWORD) missing.push("COMMAND_CENTER_PASSWORD");
  if (!process.env.COMMAND_CENTER_SESSION_SECRET || process.env.COMMAND_CENTER_SESSION_SECRET.length < 32) {
    missing.push("COMMAND_CENTER_SESSION_SECRET");
  }
  return { configured: missing.length === 0, missing };
}

export function isAuthConfigured(): boolean {
  return authConfig().configured;
}

export function authConfigurationMessage(): string {
  const missing = authConfig().missing;
  return missing.length === 0
    ? "Authentication is configured."
    : `Login is not configured. Set ${missing.join(" and ")} in the environment.`;
}

function passwordHash(password: string): Buffer {
  return crypto.createHash("sha256").update(password).digest();
}

function passwordHashPrefix(password: string): string {
  return passwordHash(password).toString("hex").slice(0, PASSWORD_HASH_PREFIX_LENGTH);
}

function timingSafeEqual(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sign(value: string): string {
  const secret = process.env.COMMAND_CENTER_SESSION_SECRET;
  if (!secret) throw new Error("COMMAND_CENTER_SESSION_SECRET is not configured");
  return crypto.createHmac("sha256", secret).update(value).digest("base64url");
}

export function verifyPassword(candidate: string): boolean {
  const expected = process.env.COMMAND_CENTER_PASSWORD;
  if (!expected || !isAuthConfigured()) return false;
  return timingSafeEqual(passwordHash(candidate), passwordHash(expected));
}

export function createSessionToken(now = Date.now()): string {
  if (!isAuthConfigured()) throw new Error(authConfigurationMessage());
  const expiry = Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = `v1.${expiry}.${passwordHashPrefix(process.env.COMMAND_CENTER_PASSWORD!)}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  if (!token || !isAuthConfigured()) return false;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const [, expiryText, hashPrefix, signature] = parts;
  if (!/^[0-9]+$/.test(expiryText) || !/^[0-9a-f]{16}$/.test(hashPrefix) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return false;
  const expiry = Number(expiryText);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(now / 1000)) return false;
  const payload = `v1.${expiry}.${passwordHashPrefix(process.env.COMMAND_CENTER_PASSWORD!)}`;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)));
}

export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") || value.startsWith("/login") || value.startsWith("/api/")) return "/";
  return value;
}

export function bearerMatches(request: Request, envName: string): boolean {
  const expected = process.env[envName];
  if (!expected) return false;
  const authorization = request.headers.get("authorization");
  const provided = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  return Boolean(provided && timingSafeEqual(Buffer.from(provided), Buffer.from(expected)));
}

export function cronBearerMatches(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  return bearerMatches(request, "CRON_SECRET") || (() => {
    const provided = request.headers.get("x-cron-secret");
    return Boolean(provided && timingSafeEqual(Buffer.from(provided), Buffer.from(expected)));
  })();
}

export class FailureRateLimiter {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly maxEntries = 10_000) {}

  get(key: string, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  record(key: string, windowMs: number, now = Date.now()) {
    this.prune(now);
    const current = this.get(key, now);
    const entry = { count: (current?.count ?? 0) + 1, resetAt: current?.resetAt ?? now + windowMs };
    this.entries.set(key, entry);
    return entry;
  }

  clear(key: string) { this.entries.delete(key); }

  private prune(now: number) {
    for (const [key, entry] of this.entries) if (entry.resetAt <= now) this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
  }
}
