import { describe, expect, it } from "vitest";
import {
  isArchivedOrTestJob,
  parseReferrerFromDescription,
} from "./referrals";

describe("parseReferrerFromDescription", () => {
  it("parses the observed ReferPro referral format", () => {
    const description =
      "Test Customer was referred by Nick Carter (Customer) via ReferPro. For convenience, referrer contact information is shown below:\n\nNick Carter\n8014066813\nnick@test.com";
    expect(parseReferrerFromDescription(description)).toBe("Nick Carter");
  });

  it("parses when the parenthetical role is omitted before via ReferPro", () => {
    expect(
      parseReferrerFromDescription(
        "Robin Crossland was referred by Julie Ferguson via ReferPro dashboard.",
      ),
    ).toBe("Julie Ferguson");
  });

  it("returns null for self-request descriptions", () => {
    expect(
      parseReferrerFromDescription(
        "Nick Carter requested service via ReferPro. This is an existing customer requesting service for themselves. No referral incentive has been promised.",
      ),
    ).toBeNull();
  });

  it("returns null for empty or unrelated descriptions", () => {
    expect(parseReferrerFromDescription(null)).toBeNull();
    expect(parseReferrerFromDescription("")).toBeNull();
    expect(parseReferrerFromDescription("full house windows")).toBeNull();
  });
});

describe("isArchivedOrTestJob", () => {
  it("excludes archived jobs", () => {
    expect(isArchivedOrTestJob({ isArchived: true, name: "Real Homeowner" })).toBe(
      true,
    );
  });

  it("excludes Test Customer and similar names", () => {
    expect(
      isArchivedOrTestJob({
        isArchived: false,
        name: "Some address",
        primaryContactName: "Test Customer",
      }),
    ).toBe(true);
    expect(
      isArchivedOrTestJob({
        isArchived: false,
        name: "Jane Tester - 123 Main",
        primaryContactName: "Jane Tester",
      }),
    ).toBe(true);
  });

  it("excludes ReferPro UUID shell job titles", () => {
    expect(
      isArchivedOrTestJob({
        isArchived: false,
        name: "ReferPro Lead - d99718de-cdd8-4751-b7e8-7efa8de603af",
      }),
    ).toBe(true);
  });

  it("excludes jobs flagged in metrics.lead_exclusions", () => {
    expect(
      isArchivedOrTestJob({
        isArchived: false,
        name: "Robin Crossland",
        inLeadExclusions: true,
      }),
    ).toBe(true);
  });

  it("keeps live non-test jobs", () => {
    expect(
      isArchivedOrTestJob({
        isArchived: false,
        name: "Robin Crossland - 5216 West 128th Street",
        primaryContactName: "Robin Crossland",
        inLeadExclusions: false,
      }),
    ).toBe(false);
  });
});
