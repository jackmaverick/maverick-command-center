import { describe, expect, it } from "vitest";
import { parseGuides } from "./guides";
import {
  isNavigationTabActive,
  navigationGroups,
} from "@/components/layout/navigation";

const example = {
  name: "Example",
  slug: "example",
  team: "Sales",
  reports: "Lead",
  systems: "Calendar",
  sop: "Availability",
  procedures: ["Slot review"],
  goal: "Check availability",
  trigger: "Request",
  check: "Check date",
  hold: "Ask before booking",
  proof: "Calendar entry",
  date: "2026-12-30",
  question: "Booked?",
  answer: "Check the calendar",
  update: "Draft",
};

describe("shared bot training", () => {
  it("keeps guides under System in both menus", () => {
    expect(
      navigationGroups.find((group) => group.label === "System")?.tabs,
    ).toContainEqual({ href: "/shared-bots", label: "Shared Bots" });
    expect(isNavigationTabActive("/shared-bots/example", "/shared-bots")).toBe(
      true,
    );
  });
  it("requires complete guides with unique safe links", () => {
    expect(parseGuides(undefined)).toEqual([]);
    expect(parseGuides(JSON.stringify([example]))).toEqual([example]);
    for (const rows of [
      [example, example],
      [{ ...example, slug: "../other" }],
      [{ ...example, hold: "" }],
      [{ ...example, procedures: [] }],
      [{ ...example, proof: null }],
    ]) {
      expect(() => parseGuides(JSON.stringify(rows))).toThrow(
        "Invalid shared bot catalog",
      );
    }
  });
});
