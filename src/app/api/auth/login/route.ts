import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  FailureRateLimiter,
  isAuthConfigured,
  safeNext,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  verifyPassword,
} from "@/lib/command-center-auth";

const WINDOW_MS = 15 * 60 * 1000;
const limiter = new FailureRateLimiter();

function clientKey(request: NextRequest) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

function sameOrigin(request: NextRequest) {
  return request.headers.get("origin") === request.nextUrl.origin;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(request: NextRequest) {
  if (!isAuthConfigured()) return NextResponse.json({ error: "Authentication is not configured" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });

  const now = Date.now();
  const key = clientKey(request);
  const prior = limiter.get(key, now);
  if (prior && prior.count >= 5) return NextResponse.json({ error: "Too many attempts" }, { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((prior.resetAt - now) / 1000))) } });

  let body: { password?: unknown; next?: unknown };
  try { body = await request.json() as { password?: unknown; next?: unknown }; } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); }
  const password = typeof body.password === "string" ? body.password : "";
  if (!verifyPassword(password)) {
    limiter.record(key, WINDOW_MS, now);
    await delay(300);
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  limiter.clear(key);
  const response = NextResponse.json({ ok: true, redirectTo: safeNext(body.next) });
  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken(), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE_SECONDS });
  return response;
}
