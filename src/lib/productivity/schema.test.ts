import { describe, expect, it } from "vitest";
import {
  createItemBodySchema,
  focusRankSchema,
  listItemsQuerySchema,
  ownerKeySchema,
  patchItemBodySchema,
} from "./schema";
import { HUMAN_OWNER_KEYS } from "./types";

const baseCreate = {
  title: "Ship Productivity Pack API",
  horizon: "daily" as const,
  period_start: "2026-12-23",
  section: "to_be_completed" as const,
  owner_type: "human" as const,
  owner_key: "jack",
};

describe("productivity schema", () => {
  it("accepts allowlisted human owners and bot slugs", () => {
    for (const key of HUMAN_OWNER_KEYS) {
      expect(createItemBodySchema.safeParse({ ...baseCreate, owner_key: key }).success).toBe(true);
    }
    expect(
      createItemBodySchema.safeParse({
        ...baseCreate,
        owner_type: "bot",
        owner_key: "metrics-chief",
      }).success,
    ).toBe(true);
    expect(ownerKeySchema.safeParse("metrics_chief").success).toBe(true);
    expect(ownerKeySchema.safeParse("a").success).toBe(true);
  });

  it("rejects unknown human owners and invalid bot slugs", () => {
    expect(
      createItemBodySchema.safeParse({ ...baseCreate, owner_key: "not-a-teammate" }).success,
    ).toBe(false);
    expect(
      createItemBodySchema.safeParse({
        ...baseCreate,
        owner_type: "bot",
        owner_key: "MetricsChief",
      }).success,
    ).toBe(false);
    expect(ownerKeySchema.safeParse("-bad").success).toBe(false);
    expect(ownerKeySchema.safeParse("Bad_Slug").success).toBe(false);
    expect(ownerKeySchema.safeParse("").success).toBe(false);
  });

  it("enforces focus_rank 1–3 and status/horizon/section enums", () => {
    expect(focusRankSchema.safeParse(1).success).toBe(true);
    expect(focusRankSchema.safeParse(3).success).toBe(true);
    expect(focusRankSchema.safeParse(0).success).toBe(false);
    expect(focusRankSchema.safeParse(4).success).toBe(false);
    expect(focusRankSchema.safeParse(1.5).success).toBe(false);

    expect(createItemBodySchema.safeParse({ ...baseCreate, horizon: "yearly" }).success).toBe(
      false,
    );
    expect(createItemBodySchema.safeParse({ ...baseCreate, section: "inbox" }).success).toBe(
      false,
    );
    expect(createItemBodySchema.safeParse({ ...baseCreate, status: "cancelled" }).success).toBe(
      false,
    );
    expect(createItemBodySchema.safeParse({ ...baseCreate, status: "done" }).success).toBe(false);
    expect(
      createItemBodySchema.safeParse({ ...baseCreate, focus_rank: 2, priority: "high" }).success,
    ).toBe(true);
  });

  it("requires expected_version and at least one patch field", () => {
    expect(patchItemBodySchema.safeParse({ expected_version: 1 }).success).toBe(false);
    expect(patchItemBodySchema.safeParse({ status: "done" }).success).toBe(false);
    expect(
      patchItemBodySchema.safeParse({ expected_version: 1, status: "done" }).success,
    ).toBe(true);
    expect(
      patchItemBodySchema.safeParse({
        expected_version: 2,
        title: "Renamed",
        focus_rank: 1,
      }).success,
    ).toBe(true);
  });

  it("parses list query filters including include_completed default", () => {
    const empty = listItemsQuerySchema.parse({});
    expect(empty.include_completed).toBeUndefined();

    const parsed = listItemsQuerySchema.parse({
      horizon: "weekly",
      period_start: "2026-12-21",
      owner_key: "jack",
      owner_type: "human",
      include_completed: "true",
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(parsed.include_completed).toBe(true);
    expect(parsed.horizon).toBe("weekly");

    expect(listItemsQuerySchema.safeParse({ include_completed: "false" }).success).toBe(true);
    expect(listItemsQuerySchema.safeParse({ from: "2026-12-31", to: "2026-12-01" }).success).toBe(
      false,
    );
  });
});
