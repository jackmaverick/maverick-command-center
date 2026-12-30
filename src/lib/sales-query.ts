import { getPool, POOL_QUERY_TIMEOUT_MS } from "@/lib/db";

/**
 * Sales-route timeouts: Postgres statement_timeout fires shortly before the
 * client-side query_timeout so the server cancels work instead of leaving
 * orphan queries after the pool client gives up. Scoped to /sales family only.
 */
export const SALES_CLIENT_TIMEOUT_MS = POOL_QUERY_TIMEOUT_MS; // 30s
/** Statement timeout for sales reads — ~2s under the client ceiling. */
export const SALES_STATEMENT_TIMEOUT_MS = Math.max(
  1000,
  SALES_CLIENT_TIMEOUT_MS - 2000,
);

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; message?: string; name?: string };
  if (err.code === "57014" || err.code === "SALES_QUERY_TIMEOUT") return true;
  const msg = `${err.message ?? ""} ${err.name ?? ""}`.toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("query read timeout") ||
    msg.includes("canceling statement")
  );
}

/**
 * READ ONLY query for /sales routes with statement_timeout under the client
 * timeout. On a client-side timeout or disconnect the pool connection is
 * discarded so the next checkout does not inherit a stuck session.
 */
export async function querySalesReadOnly<T = Record<string, unknown>>(
  text: string,
  params?: unknown[],
  timeoutMs = SALES_STATEMENT_TIMEOUT_MS,
): Promise<T[]> {
  const client = await getPool().connect();
  // The pool only listens for errors on idle clients. A dropped connection
  // during a transaction must fail this request without crashing the process.
  let discard = false;
  const onDisconnect = () => {
    discard = true;
  };
  client.on("error", onDisconnect);
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(
      `SET LOCAL statement_timeout = ${Math.max(1000, Math.floor(timeoutMs))}`,
    );
    // Bound the client wait at SALES_CLIENT_TIMEOUT_MS so we discard the
    // connection if the pool client wins the race against statement_timeout.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      client.query(text, params).finally(() => {
        if (timer) clearTimeout(timer);
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(
            `Sales query read timeout after ${SALES_CLIENT_TIMEOUT_MS}ms`,
          );
          (err as { code?: string }).code = "SALES_QUERY_TIMEOUT";
          reject(err);
        }, SALES_CLIENT_TIMEOUT_MS);
      }),
    ]);
    await client.query("COMMIT");
    return result.rows as T[];
  } catch (error) {
    if (isTimeoutError(error)) discard = true;
    if (!discard) await client.query("ROLLBACK").catch(onDisconnect);
    throw error;
  } finally {
    client.off("error", onDisconnect);
    client.release(discard);
  }
}

/**
 * Run async tasks with a concurrency ceiling. Used so /api/sales does not
 * open five heavy scans at once on a cold pool.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next++;
      try {
        const value = await fn(items[index], index);
        results[index] = { status: "fulfilled", value };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    worker(),
  );
  await Promise.all(workers);
  return results;
}

export function sectionErrorMessage(error: unknown): string {
  if (isTimeoutError(error)) {
    return "Query timed out. Try again in a moment.";
  }
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}
