import { z } from "zod";

const text = z.string().trim().min(1);
const schema = z
  .array(
    z.object({
      slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      name: text,
      team: text,
      reports: text,
      access: text,
      reference: text,
      systems: text,
      sop: text,
      goal: text,
      trigger: text,
      check: text,
      hold: text,
      proof: text,
      question: text,
      answer: text,
      date: z.iso.date(),
      update: text,
      procedures: z.array(text).min(1),
    }),
  )
  .min(1)
  .refine((rows) => new Set(rows.map((row) => row.slug)).size === rows.length);

export type Guide = z.infer<typeof schema>[number];

// This repository is public. The reviewed catalog stays in server configuration.
export function parseCatalog(raw: string | undefined) {
  if (!raw) return { guides: [], editing: [] };
  try {
    return z
      .object({ guides: schema, editing: z.array(text).min(1) })
      .parse(JSON.parse(raw));
  } catch {
    throw new Error("Invalid shared bot catalog");
  }
}

export const { guides, editing } = parseCatalog(process.env.SHARED_BOT_GUIDES);
