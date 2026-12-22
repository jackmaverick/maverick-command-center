import { it, expect } from "vitest";
import { review, type Lead } from "./lead-review";
const lead: Lead = {
  day: "2026-12-21",
  minutes: 5,
  covered: true,
  estimated: false,
  business: true,
  booked: true,
  sold: false,
  eligible: true,
  replied: true,
  kind: "Retail",
  source: "Web",
};
it("separates answered, timed and total leads and pools response minutes", () => {
  const { periods: p } = review(
    [
      lead,
      { ...lead, minutes: 15, business: false },
      { ...lead, minutes: null, eligible: false },
      { ...lead, minutes: null, eligible: false, covered: false },
    ],
    "2026-12-22",
  );
  expect(p.week).toMatchObject({
    total: 4,
    covered: 3,
    answered: 2,
    median: 10,
    business: 5,
    after: 15,
    five: 1,
    fifteen: 2,
    replied: 2,
  });
  expect(p.today.median).toBeNull();
  expect(p.yesterday.total).toBe(4);
});
it("keeps complete weeks across New Year outside YTD", () => {
  const { periods: p, weeks } = review(
    [
      { ...lead, day: "2026-12-27" },
      { ...lead, day: "2027-01-01" },
    ],
    "2027-01-01",
  );
  expect([p.year.total, p.last.total, p.week.total, p.rolling.total, weeks[11].total]).toEqual([
    1, 1, 1, 1, 1,
  ]);
});
