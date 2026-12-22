import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/command-center-auth";

/**
 * Mutations require a valid `cc_session` cookie and same-origin `Origin`.
 * `COMMAND_CENTER_API_TOKEN` is read-only (enforced in `src/proxy.ts`); this
 * helper is defense-in-depth so route handlers never accept bearer-only writes.
 */
export function requireUiWriteAccess(
  request: NextRequest,
): NextResponse | null {
  const session = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  // Bearer tokens must never authorize writes, even if a cookie is also present
  // and somehow forged — cookie session is the only write path.
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ") && !session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
}
