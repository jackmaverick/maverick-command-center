import { getPool } from "@/lib/db";
import type { QueryConfig } from "pg";

export type InboundRead = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

/**
 * Lease ONE shared-pool connection per inbound response and read sequentially.
 * Seven parallel weekly reads otherwise queue behind a five-client pool whose
 * acquisition timeout is only 5s. Cold KPI/cohort reads also exceed the shared
 * 12s statement / 15s client limits (observed cohort: 18.8s).
 * Keep the larger limits local to this READ ONLY transaction; never change the
 * pool defaults or leave session settings behind for other dashboard routes.
 */
export async function withInboundReadOnly<T>(load: (read: InboundRead) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = 30000");
    const read: InboundRead = async <R = Record<string, unknown>>(text: string, params?: unknown[]) => {
      // pg supports a per-query timeout; @types/pg only declares the pool option.
      const config: QueryConfig & { query_timeout: number } = { text, values: params, query_timeout: 35000 };
      const result = await client.query(config);
      return result.rows as R[];
    };
    const value = await load(read);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
