/**
 * ReferPro / referral helpers used by /api/referrals and its unit tests.
 * Pure functions only — no DB I/O here.
 */

/** Patterns that mark a JobNimbus job as an onboarding / QA test row. */
const TEST_NAME_PATTERN =
  /\b(test customer|jane tester|dummy|demo|sample|verification|scout[_ ]?test|codex test)\b/i;

/** Job names that are obviously ReferPro onboarding shells (UUID in the title). */
const REFERPRO_SHELL_NAME =
  /^referpro lead\s*-\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\s*$/i;

export type ReferralJobFlags = {
  isArchived?: boolean | null;
  name?: string | null;
  primaryContactName?: string | null;
  /** True when an active row exists in metrics.lead_exclusions for this job. */
  inLeadExclusions?: boolean | null;
};

/**
 * Parse the referrer name from a ReferPro JobNimbus description.
 * Observed format: "<Name> was referred by <Referrer> (Customer) via ReferPro..."
 * Returns null when the description is a self-request or has no referrer clause.
 */
export function parseReferrerFromDescription(
  description: string | null | undefined,
): string | null {
  if (!description) return null;
  const text = description.replace(/\s+/g, " ").trim();
  if (!text) return null;

  // Self-request: existing customer asking for themselves — no third-party referrer.
  if (
    /requesting service for themselves/i.test(text) ||
    /no referral incentive has been promised/i.test(text)
  ) {
    return null;
  }

  const match = text.match(
    /was referred by\s+(.+?)\s*(?:\(|via\s+ReferPro)/i,
  );
  if (!match?.[1]) return null;
  const referrer = match[1].replace(/\s+/g, " ").trim();
  return referrer.length > 0 ? referrer : null;
}

/**
 * True when a job must be excluded from KPI totals:
 * archived, obvious test naming, ReferPro shell titles, or metrics.lead_exclusions.
 */
export function isArchivedOrTestJob(flags: ReferralJobFlags): boolean {
  if (flags.isArchived === true) return true;
  if (flags.inLeadExclusions === true) return true;

  const name = (flags.name ?? "").trim();
  const contact = (flags.primaryContactName ?? "").trim();

  if (name && (TEST_NAME_PATTERN.test(name) || REFERPRO_SHELL_NAME.test(name))) {
    return true;
  }
  if (contact && TEST_NAME_PATTERN.test(contact)) {
    return true;
  }
  return false;
}

/** SQL fragment (boolean expression) mirroring isArchivedOrTestJob for Postgres. */
export const ARCHIVED_OR_TEST_SQL = `(
  COALESCE(j.is_archived, false) = true
  OR EXISTS (
    SELECT 1 FROM metrics.lead_exclusions le
    WHERE le.job_jnid = j.jnid AND COALESCE(le.active, true) = true
  )
  OR COALESCE(j.name, '') ~* '\\m(test customer|jane tester|dummy|demo|sample|verification|scout[_ ]?test|codex test)\\M'
  OR COALESCE(j.primary_contact_name, '') ~* '\\m(test customer|jane tester|dummy|demo|sample|verification|scout[_ ]?test|codex test)\\M'
  OR COALESCE(j.name, '') ~* '^ReferPro Lead\\s*-\\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\s*$'
)`;
