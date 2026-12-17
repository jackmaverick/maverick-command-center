import { describe, expect, it } from "vitest";
import { formatUpdatedCt, updatedLabel } from "./format-updated";

describe("updated label", () => {
  it("formats the fetch time in Central time and marks a stale payload", () => {
    expect(formatUpdatedCt("2026-12-14T16:23:00.000Z")).toBe("10:23 AM");
    expect(updatedLabel("2026-12-14T16:23:00.000Z")).toBe("Updated 10:23 AM CT");
    expect(updatedLabel("2026-12-14T16:23:00.000Z", true)).toBe("Updated 10:23 AM CT (cached)");
  });
});
