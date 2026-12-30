import { Pool } from "pg";

/** Default statement timeout for queryReadOnly (ms). */
export const QUERY_READ_ONLY_TIMEOUT_MS = 25000;
/** Pool client timeout (ms). Must stay at or above QUERY_READ_ONLY_TIMEOUT_MS. */
export const POOL_QUERY_TIMEOUT_MS = 30000;
/** Pool session statement_timeout (ms), same ceiling as POOL_QUERY_TIMEOUT_MS. */
export const POOL_STATEMENT_TIMEOUT_MS = 30000;

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error("DATABASE_URL environment variable is not set");
    }

    pool = new Pool({
      connectionString: dbUrl,
      // Keep each Fluid Compute instance from exhausting Supabase connections
      // when dashboard routes fan out several queries at once.
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      // Client-side query_timeout and the server statement_timeout share one ceiling.
      // queryReadOnly lowers statement_timeout per transaction (default 25s).
      statement_timeout: POOL_STATEMENT_TIMEOUT_MS,
      query_timeout: POOL_QUERY_TIMEOUT_MS,
      ssl: { rejectUnauthorized: false },
    });

    pool.on("error", (err) => {
      console.error("[DB] Pool error:", err.message);
    });
  }
  return pool;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const client = getPool();
  const result = await client.query(text, params);
  return result.rows as T[];
}

export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/**
 * Runs one SELECT inside a READ ONLY transaction with its own statement timeout (default 25s; the pool allows 30s).
 * The metrics.v_csr_* views take ~8-12s cold and sometimes longer. The database rejects any write attempted through this helper.
 */
export async function queryReadOnly<T = Record<string, unknown>>(text: string, params?: unknown[], timeoutMs = QUERY_READ_ONLY_TIMEOUT_MS): Promise<T[]> {
  const client = await getPool().connect();
  // The pool only listens for errors on idle clients. A dropped connection
  // during a transaction must fail this request without crashing the process.
  let disconnected = false;
  const onDisconnect = () => { disconnected = true; };
  client.on("error", onDisconnect);
  try {
    await client.query("BEGIN READ ONLY");
    // Let Postgres cancel first so ROLLBACK can finish before the client timeout.
    const limit = Math.min(QUERY_READ_ONLY_TIMEOUT_MS, Math.max(1000, Math.floor(timeoutMs)));
    await client.query(`SET LOCAL statement_timeout = ${limit}`);
    const result = await client.query(text, params);
    await client.query("COMMIT");
    return result.rows as T[];
  } catch (error) {
    if (!disconnected) await client.query("ROLLBACK").catch(onDisconnect);
    throw error;
  } finally {
    client.off("error", onDisconnect);
    client.release(disconnected);
  }
}
