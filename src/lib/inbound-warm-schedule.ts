export const INBOUND_WARM_PATH = "/api/inbound-sales/warm";

/**
 * Vercel cron runs in UTC. These expressions match 7:00 AM–7:00 PM America/Chicago
 * under CST (UTC-6), Monday through Friday, every 4 minutes including 7:00 PM.
 *
 *   every 4 minutes, hours 13-23 UTC, Monday-Friday: 7:00 AM–5:56 PM CST
 *   every 4 minutes, hour 0 UTC, Tuesday-Saturday: 6:00 PM–6:56 PM CST (next UTC day)
 *   01:00 UTC Tuesday-Saturday: 7:00 PM CST, Monday–Friday
 *
 * Day-of-week is 0 = Sunday. Evening hours fall on the next UTC calendar day, so the
 * 6:00–7:00 PM CST window uses Tuesday–Saturday rather than Monday–Friday.
 *
 * DST caveat: during CDT (UTC-5, roughly mid-March through early November) the same
 * UTC times run one hour later locally, 8:00 AM–8:00 PM CT. Vercel cron has no timezone
 * field, so this schedule is pinned to CST on purpose.
 *
 * Plan limit: Hobby cron jobs can only run once per day. This repo already deploys
 * an every-15-minutes cron, and Pro's minimum interval is one minute, so a 4-minute
 * schedule is inside that limit. A deploy that rejects these expressions means the
 * plan is blocking them.
 */
export const INBOUND_WARM_SCHEDULES = [
  "*/4 13-23 * * 1-5",
  "*/4 0 * * 2-6",
  "0 1 * * 2-6",
] as const;
