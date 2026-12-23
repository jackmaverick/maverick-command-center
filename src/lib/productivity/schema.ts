import { z } from "zod";
import {
  HORIZONS,
  HUMAN_OWNER_KEYS,
  KINDS,
  OWNER_TYPES,
  PRIORITIES,
  SECTIONS,
  STATUSES,
} from "./types";

/** Bot owner keys: lowercase slug. Human keys must also match this before allowlist. */
export const OWNER_KEY_SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/;

export const horizonSchema = z.enum(HORIZONS);
export const sectionSchema = z.enum(SECTIONS);
export const kindSchema = z.enum(KINDS);
export const prioritySchema = z.enum(PRIORITIES);
export const statusSchema = z.enum(STATUSES);
export const ownerTypeSchema = z.enum(OWNER_TYPES);

export const humanOwnerKeySchema = z.enum(HUMAN_OWNER_KEYS);
export const botOwnerKeySchema = z
  .string()
  .regex(OWNER_KEY_SLUG_RE, "Bot owner_key must be a lowercase slug");

export const ownerKeySchema = z
  .string()
  .regex(OWNER_KEY_SLUG_RE, "owner_key must be a lowercase slug");

export const dateSchema = z.iso.date();
export const uuidSchema = z.uuid();

export const linkSchema = z.union([
  z.string().max(2000),
  z
    .object({
      href: z.string().max(2000),
      label: z.string().max(200).optional(),
    })
    .strict(),
]);

export const linksSchema = z.array(linkSchema).max(50);
export const tagsSchema = z
  .array(z.string().min(1).max(64).regex(OWNER_KEY_SLUG_RE))
  .max(50);

export const focusRankSchema = z.number().int().min(1).max(3);

/** Owner pair: humans must be on the allowlist; bots use the slug regex only. */
export const ownerPairSchema = z
  .object({
    owner_type: ownerTypeSchema,
    owner_key: ownerKeySchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.owner_type === "human" && !HUMAN_OWNER_KEYS.includes(value.owner_key as (typeof HUMAN_OWNER_KEYS)[number])) {
      ctx.addIssue({
        code: "custom",
        path: ["owner_key"],
        message: `Human owner_key must be one of: ${HUMAN_OWNER_KEYS.join(", ")}`,
      });
    }
  });

const createBodyBase = z
  .object({
    external_key: z.string().min(1).max(200).nullable().optional(),
    parent_id: uuidSchema.nullable().optional(),
    kind: kindSchema.optional().default("task"),
    title: z.string().trim().min(1).max(500),
    details: z.string().max(10000).nullable().optional(),
    links: linksSchema.optional().default([]),
    tags: tagsSchema.optional().default([]),
    horizon: horizonSchema,
    period_start: dateSchema,
    section: sectionSchema,
    owner_type: ownerTypeSchema,
    owner_key: ownerKeySchema,
    priority: prioritySchema.optional().default("medium"),
    status: statusSchema.optional().default("open"),
    big_date: dateSchema.nullable().optional(),
    due_date: dateSchema.nullable().optional(),
    scheduled_date: dateSchema.nullable().optional(),
    slot_time: z.string().max(64).nullable().optional(),
    focus_rank: focusRankSchema.nullable().optional(),
  })
  .strict();

export const createItemBodySchema = createBodyBase.superRefine((value, ctx) => {
  if (value.owner_type === "human" && !HUMAN_OWNER_KEYS.includes(value.owner_key as (typeof HUMAN_OWNER_KEYS)[number])) {
    ctx.addIssue({
      code: "custom",
      path: ["owner_key"],
      message: `Human owner_key must be one of: ${HUMAN_OWNER_KEYS.join(", ")}`,
    });
  }
  if (value.status === "done") {
    ctx.addIssue({
      code: "custom",
      path: ["status"],
      message: "Create with status 'done' is not allowed; create open then PATCH",
    });
  }
});

export type CreateItemBody = z.infer<typeof createItemBodySchema>;

const patchFields = z
  .object({
    expected_version: z.number().int().min(1),
    external_key: z.string().min(1).max(200).nullable().optional(),
    parent_id: uuidSchema.nullable().optional(),
    kind: kindSchema.optional(),
    title: z.string().trim().min(1).max(500).optional(),
    details: z.string().max(10000).nullable().optional(),
    links: linksSchema.optional(),
    tags: tagsSchema.optional(),
    horizon: horizonSchema.optional(),
    period_start: dateSchema.optional(),
    section: sectionSchema.optional(),
    owner_type: ownerTypeSchema.optional(),
    owner_key: ownerKeySchema.optional(),
    priority: prioritySchema.optional(),
    status: statusSchema.optional(),
    big_date: dateSchema.nullable().optional(),
    due_date: dateSchema.nullable().optional(),
    scheduled_date: dateSchema.nullable().optional(),
    slot_time: z.string().max(64).nullable().optional(),
    focus_rank: focusRankSchema.nullable().optional(),
  })
  .strict();

export const patchItemBodySchema = patchFields.superRefine((value, ctx) => {
  const keys = Object.keys(value).filter((k) => k !== "expected_version");
  if (keys.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: "At least one field to update is required besides expected_version",
    });
  }
  if (value.owner_type === "human" || (value.owner_key !== undefined && value.owner_type === undefined)) {
    // When only owner_key is patched, allowlist check happens if owner_type is human or both provided.
  }
  if (value.owner_type === "human" && value.owner_key !== undefined) {
    if (!HUMAN_OWNER_KEYS.includes(value.owner_key as (typeof HUMAN_OWNER_KEYS)[number])) {
      ctx.addIssue({
        code: "custom",
        path: ["owner_key"],
        message: `Human owner_key must be one of: ${HUMAN_OWNER_KEYS.join(", ")}`,
      });
    }
  }
  if (value.owner_type === "human" && value.owner_key === undefined) {
    // owner_type alone is fine; key stays as-is and DB check enforces pair.
  }
});

export type PatchItemBody = z.infer<typeof patchItemBodySchema>;

export const listItemsQuerySchema = z
  .object({
    horizon: horizonSchema.optional(),
    period_start: dateSchema.optional(),
    owner_key: ownerKeySchema.optional(),
    owner_type: ownerTypeSchema.optional(),
    status: statusSchema.optional(),
    priority: prioritySchema.optional(),
    section: sectionSchema.optional(),
    include_completed: z
      .enum(["true", "false", "1", "0"])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === "true" || v === "1")),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: "`to` must be on or after `from`",
      });
    }
    if (value.owner_type === "human" && value.owner_key !== undefined) {
      if (!HUMAN_OWNER_KEYS.includes(value.owner_key as (typeof HUMAN_OWNER_KEYS)[number])) {
        ctx.addIssue({
          code: "custom",
          path: ["owner_key"],
          message: `Human owner_key must be one of: ${HUMAN_OWNER_KEYS.join(", ")}`,
        });
      }
    }
  });

export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;

export function zodErrorMessage(error: z.ZodError): string {
  return error.issues.map((i) => {
    const path = i.path.length ? `${i.path.join(".")}: ` : "";
    return `${path}${i.message}`;
  }).join("; ");
}
