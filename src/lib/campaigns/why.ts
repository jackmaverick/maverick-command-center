/**
 * Campaigns Manager's own one-line reasons for campaigns that aren't fully live.
 * Campaigns Manager owns the engine; update this map when it reports a change.
 * Keyed by CampaignRow.id (see /api/campaigns). Last updated 2026-12-10.
 */
export const OWNER_WHY: Record<string, string> = {
  "seq:adjuster_appt_sched":
    "Off on purpose. It would text before the adjuster visit, but timing from the visit date isn't built yet. The copy is approved.",
  "seq:undecided_filing": "Off. None of its 6 messages is approved yet.",
  "seq:cold_rehash_repair": "Off. None of the 16 cold-rehash messages is approved, and existing cold jobs wouldn't enroll.",
  "seq:cold_rehash_roof": "Off. None of the 16 cold-rehash messages is approved, and existing cold jobs wouldn't enroll.",
  "seq:cold_rehash_windows": "Off. None of the 16 cold-rehash messages is approved, and existing cold jobs wouldn't enroll.",
  "legacy:google_review": "Retired Oct 14. Replaced by the Review-request system.",
  "out:storm-hail-1in": "One-time April storm email, not ongoing.",
  "sched:other_scheduled": "A catch-all bucket for scheduled messages that don't belong to a named campaign. Not counted in the status totals.",
  "rv:review_system":
    "Shadow / test mode. send_enabled is off and none of its active templates are approved — open Marketing → Reviews for queue and run detail.",
  "seq:filing_claim": "Live, but the 6 jobs already in Claim # Needed got there before it went live.",
  "seq:sent_est_insurance": "Live. The only job in that status is on hold for Jack.",
  "sched:contact_info_gap": "Quiet since Nov 26. Being checked.",
  "out:extra-labor-payout-subcontractor-sms": "Only one send ever (Nov 25). Being checked.",
  "out:repair_collections": "Quiet since Nov 12. Being checked.",
  "unwired:insurance_denial": "Not wired. It's a response workflow, not a send campaign.",
};

/** Rows listed on the page that are not campaigns; they're left out of the status totals. */
export const NOT_A_CAMPAIGN = new Set<string>(["sched:other_scheduled"]);

export function ownerWhy(id: string): string | null {
  return OWNER_WHY[id] ?? null;
}
