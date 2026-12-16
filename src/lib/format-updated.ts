import { formatInTimeZone } from "date-fns-tz";
import { INBOUND_TZ } from "./inbound-sales-weekly";

/** "10:23 AM" in America/Chicago. */
export function formatUpdatedCt(iso: string): string {
  return formatInTimeZone(new Date(iso), INBOUND_TZ, "h:mm a").replace(/\s+/g, " ");
}

/** "Updated 10:23 AM CT" or "Updated 10:23 AM CT (cached)". */
export function updatedLabel(iso: string, stale = false): string {
  return `Updated ${formatUpdatedCt(iso)} CT${stale ? " (cached)" : ""}`;
}
