import { NextRequest, NextResponse } from "next/server";
import {
  authConfigurationMessage,
  bearerMatches,
  cronBearerMatches,
  isAuthConfigured,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/command-center-auth";

// Public by design: the login flow itself.
const PUBLIC_PATHS = new Set(["/login", "/api/auth/login", "/api/auth/logout", "/api/qbo/webhook", "/api/qbo/callback"]);
const CRON_PATHS = new Set(["/api/qbo/cron", "/api/qbo/sheet-sync", "/api/snapshots/generate", "/api/sync", "/api/loop-health", "/api/inbound-sales/warm"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

function unavailable(request: NextRequest) {
  const message = authConfigurationMessage();
  if (request.nextUrl.pathname.startsWith("/api/")) return noStore(NextResponse.json({ error: message }, { status: 503 }));
  return noStore(new NextResponse(`<!doctype html><title>Service unavailable</title><p>${message}</p>`, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }));
}

function unauthorized(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) return noStore(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
  const url = new URL("/login", request.url);
  url.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return noStore(NextResponse.redirect(url));
}

function sameOrigin(request: NextRequest) {
  return request.headers.get("origin") === request.nextUrl.origin;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Legal pages are public because Intuit/QuickBooks requires public privacy and EULA URLs.
  if (path.startsWith("/legal/")) return NextResponse.next();
  // QBO webhook and callback validate Intuit's HMAC/signature state in their route handlers.
  if (PUBLIC_PATHS.has(path) && ((path === "/api/qbo/webhook" && request.method === "POST") || (path === "/api/qbo/callback" && request.method === "GET") || !path.startsWith("/api/qbo/"))) return NextResponse.next();

  // Optional API token is read-only for bots, so it can never authorize mutations.
  if (path.startsWith("/api/") && SAFE_METHODS.has(request.method) && bearerMatches(request, "COMMAND_CENTER_API_TOKEN")) return NextResponse.next();
  // Cron bearer exemptions are limited to scheduled/machine routes; handlers still verify it.
  if (CRON_PATHS.has(path) && (path !== "/api/loop-health" || request.method === "GET") && cronBearerMatches(request)) return NextResponse.next();
  // Recovery is an explicit admin-only machine operation.
  if (path === "/api/recovery" && request.method === "POST" && bearerMatches(request, "ADMIN_RECOVERY_KEY")) return NextResponse.next();

  if (!verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value)) return isAuthConfigured() ? unauthorized(request) : unavailable(request);
  if (path.startsWith("/api/") && !SAFE_METHODS.has(request.method) && !sameOrigin(request)) return noStore(NextResponse.json({ error: "Invalid origin" }, { status: 403 }));
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|css|js)$).*)"] };
