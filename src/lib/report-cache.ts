import { getCache } from "@vercel/functions";
import type { NextRequest } from "next/server";

// Only identical, organization-wide default reports behind the session proxy.
// Never key on cookies or persist authenticated responses in a public CDN.
const reports = getCache({ namespace: "mcc-default-reports" });
const pending = new Map<string, Promise<string>>();
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });

function reportKey(path: string) {
  return [process.env.VERCEL_DEPLOYMENT_ID ?? "local", day.format(Date.now()), path].join(":");
}

export async function invalidateReport(path: string) {
  const key = reportKey(path);
  await pending.get(key)?.catch(() => undefined);
  await reports.delete(key).catch(() => undefined);
}

export function cachedReport(
  paths: string[], seconds: number, load: (request: NextRequest) => Promise<Response>,
) {
  return async function GET(request: NextRequest) {
    const { pathname, search } = new URL(request.url);
    const path = pathname + search;
    if (!paths.includes(path)) {
      return load(request);
    }
    const key = reportKey(path);
    let source = "shared";
    let task = pending.get(key);
    if (!task) {
      task = (async () => {
        const hit = await reports.get(key).catch(() => null);
        if (typeof hit === "string") {
          source = "hit";
          return hit;
        }
        source = "miss";
        const response = await load(request);
        if (!response.ok) throw response;
        const body = await response.text();
        if (Buffer.byteLength(body) < 1_500_000 && !response.headers.has("X-Partial-Data")) {
          await reports.set(key, body, { ttl: seconds }).catch(() => undefined);
        }
        return body;
      })().finally(() => pending.delete(key));
      pending.set(key, task);
    }
    try {
      const body = await task;
      return new Response(body, { headers: {
        "Content-Type": "application/json", "Cache-Control": "private, no-store",
        "X-Report-Cache": source,
      } });
    } catch (error) {
      if (error instanceof Response) return error.clone();
      throw error;
    }
  };
}
