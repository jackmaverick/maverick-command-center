import { querySalesReadOnly } from "@/lib/sales-query";
import {
  SNAPSHOT_STALE_MS,
  type SalesSnapshotStatus,
} from "@/lib/sales-snapshots-shared";

export * from "@/lib/sales-snapshots-shared";

/**
 * Read snapshot freshness. On failure returns null so callers keep serving tiles.
 * Server-only — do not import from client components.
 */
export async function fetchSalesSnapshotStatus(
  now = new Date(),
): Promise<SalesSnapshotStatus | null> {
  try {
    const rows = await querySalesReadOnly<{
      last_successful_started_at: Date | string | null;
      last_successful_refresh_at: Date | string | null;
    }>(
      `SELECT last_successful_started_at, last_successful_refresh_at
       FROM metrics.sales_dashboard_snapshot_status
       WHERE id = true`,
      [],
      5_000,
    );
    const row = rows[0];
    if (!row) return null;
    const startedAt = toIsoOrNull(row.last_successful_started_at);
    const refreshAt = toIsoOrNull(row.last_successful_refresh_at);
    const mayBeOutOfDate =
      startedAt != null &&
      now.getTime() - new Date(startedAt).getTime() > SNAPSHOT_STALE_MS;
    return {
      lastSuccessfulStartedAt: startedAt,
      lastSuccessfulRefreshAt: refreshAt,
      mayBeOutOfDate,
    };
  } catch (error) {
    console.error(
      "[sales] snapshot status unavailable",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
