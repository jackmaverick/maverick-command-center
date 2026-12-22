import type { PoolClient } from "pg";
import { getPool, query, queryOne } from "@/lib/db";
import type { CreateItemBody, PatchItemBody } from "./schema";
import type {
  ListItemsFilters,
  ListItemsMeta,
  TaskLink,
  TeamTaskItem,
  TeamTaskItemRow,
} from "./types";
import { HUMAN_OWNER_KEYS, UI_WRITE_ACTOR } from "./types";

const ITEM_COLUMNS = `
  id, external_key, parent_id, kind, title, details, links, tags,
  horizon, period_start, section, owner_type, owner_key, priority, status,
  completed_at, completed_by, big_date, due_date, scheduled_date, slot_time,
  focus_rank, version, created_by, updated_by, created_at, updated_at
`;

function asDateString(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  const s = String(value);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function asIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function asLinks(value: unknown): TaskLink[] {
  if (!Array.isArray(value)) return [];
  return value as TaskLink[];
}

export function mapItemRow(row: TeamTaskItemRow): TeamTaskItem {
  return {
    id: row.id,
    external_key: row.external_key,
    parent_id: row.parent_id,
    kind: row.kind,
    title: row.title,
    details: row.details,
    links: asLinks(row.links),
    tags: Array.isArray(row.tags) ? row.tags : [],
    horizon: row.horizon,
    period_start: asDateString(row.period_start)!,
    section: row.section,
    owner_type: row.owner_type,
    owner_key: row.owner_key,
    priority: row.priority,
    status: row.status,
    completed_at: asIso(row.completed_at),
    completed_by: row.completed_by,
    big_date: asDateString(row.big_date),
    due_date: asDateString(row.due_date),
    scheduled_date: asDateString(row.scheduled_date),
    slot_time: row.slot_time,
    focus_rank: row.focus_rank == null ? null : Number(row.focus_rank),
    version: Number(row.version),
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: asIso(row.created_at)!,
    updated_at: asIso(row.updated_at)!,
  };
}

/** Stable ORDER BY for Month / Week / Day boards. */
export const LIST_ORDER_BY = `
  CASE section
    WHEN 'to_be_completed' THEN 1
    WHEN 'radar' THEN 2
    WHEN 'study' THEN 3
    WHEN 'target' THEN 4
    ELSE 5
  END,
  CASE kind WHEN 'big_date' THEN 0 ELSE 1 END,
  focus_rank ASC NULLS LAST,
  CASE priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END,
  COALESCE(scheduled_date, due_date, big_date) ASC NULLS LAST,
  title ASC,
  created_at ASC
`;

export interface BuiltQuery {
  text: string;
  params: unknown[];
  meta: ListItemsMeta;
}

/**
 * Builds a parameterized SELECT for team_task_items with board-friendly ordering.
 * Exported for unit tests (no DB required).
 */
export function buildListItemsQuery(filters: ListItemsFilters = {}): BuiltQuery {
  const params: unknown[] = [];
  const where: string[] = [];
  const includeCompleted = filters.include_completed === true;

  const push = (value: unknown, clause: string) => {
    params.push(value);
    where.push(clause.replace("?", `$${params.length}`));
  };

  if (filters.horizon) push(filters.horizon, "horizon = ?");
  if (filters.period_start) push(filters.period_start, "period_start = ?::date");
  if (filters.owner_key) push(filters.owner_key, "owner_key = ?");
  if (filters.owner_type) push(filters.owner_type, "owner_type = ?");
  if (filters.priority) push(filters.priority, "priority = ?");
  if (filters.section) push(filters.section, "section = ?");

  if (filters.status) {
    push(filters.status, "status = ?");
  } else if (!includeCompleted) {
    where.push("status NOT IN ('done', 'dropped')");
  }

  if (filters.from) push(filters.from, "period_start >= ?::date");
  if (filters.to) push(filters.to, "period_start <= ?::date");

  const sql = `
    SELECT ${ITEM_COLUMNS}
    FROM public.team_task_items
    WHERE ${where.length ? where.join(" AND ") : "TRUE"}
    ORDER BY ${LIST_ORDER_BY}
  `;

  return {
    text: sql,
    params,
    meta: {
      count: 0,
      include_completed: includeCompleted,
      filters: {
        horizon: filters.horizon ?? null,
        period_start: filters.period_start ?? null,
        owner_key: filters.owner_key ?? null,
        owner_type: filters.owner_type ?? null,
        status: filters.status ?? null,
        priority: filters.priority ?? null,
        section: filters.section ?? null,
        from: filters.from ?? null,
        to: filters.to ?? null,
      },
    },
  };
}

export async function listItems(
  filters: ListItemsFilters = {},
): Promise<{ items: TeamTaskItem[]; meta: ListItemsMeta }> {
  const built = buildListItemsQuery(filters);
  const rows = await query<TeamTaskItemRow>(built.text, built.params);
  const items = rows.map(mapItemRow);
  return { items, meta: { ...built.meta, count: items.length } };
}

export async function getItemById(id: string): Promise<TeamTaskItem | null> {
  const row = await queryOne<TeamTaskItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM public.team_task_items WHERE id = $1`,
    [id],
  );
  return row ? mapItemRow(row) : null;
}

async function insertEvent(
  client: PoolClient,
  args: {
    itemId: string;
    eventType: string;
    actor: string;
    oldStatus: string | null;
    newStatus: string | null;
    payload: Record<string, unknown>;
  },
) {
  await client.query(
    `INSERT INTO public.team_task_events
       (item_id, event_type, actor, old_status, new_status, payload)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      args.itemId,
      args.eventType,
      args.actor,
      args.oldStatus,
      args.newStatus,
      JSON.stringify(args.payload),
    ],
  );
}

export async function createItem(
  body: CreateItemBody,
  actor: string = UI_WRITE_ACTOR,
): Promise<TeamTaskItem> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<TeamTaskItemRow>(
      `INSERT INTO public.team_task_items (
         external_key, parent_id, kind, title, details, links, tags,
         horizon, period_start, section, owner_type, owner_key, priority, status,
         big_date, due_date, scheduled_date, slot_time, focus_rank,
         version, created_by, updated_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6::jsonb, $7::text[],
         $8, $9::date, $10, $11, $12, $13, $14,
         $15::date, $16::date, $17::date, $18, $19,
         1, $20, $20
       )
       RETURNING ${ITEM_COLUMNS}`,
      [
        body.external_key ?? null,
        body.parent_id ?? null,
        body.kind,
        body.title,
        body.details ?? null,
        JSON.stringify(body.links ?? []),
        body.tags ?? [],
        body.horizon,
        body.period_start,
        body.section,
        body.owner_type,
        body.owner_key,
        body.priority,
        body.status,
        body.big_date ?? null,
        body.due_date ?? null,
        body.scheduled_date ?? null,
        body.slot_time ?? null,
        body.focus_rank ?? null,
        actor,
      ],
    );
    const row = result.rows[0];
    await insertEvent(client, {
      itemId: row.id,
      eventType: "created",
      actor,
      oldStatus: null,
      newStatus: row.status,
      payload: {
        external_key: row.external_key,
        version: row.version,
        source: "api",
      },
    });
    await client.query("COMMIT");
    return mapItemRow(row);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export type PatchResult =
  | { ok: true; item: TeamTaskItem }
  | { ok: false; conflict: true; current: TeamTaskItem | null }
  | { ok: false; notFound: true };

const PATCHABLE_COLUMNS = [
  "external_key",
  "parent_id",
  "kind",
  "title",
  "details",
  "links",
  "tags",
  "horizon",
  "period_start",
  "section",
  "owner_type",
  "owner_key",
  "priority",
  "status",
  "big_date",
  "due_date",
  "scheduled_date",
  "slot_time",
  "focus_rank",
] as const;

type PatchableColumn = (typeof PATCHABLE_COLUMNS)[number];

export function buildPatchSetClauses(
  body: PatchItemBody,
  actor: string,
  previousStatus: string,
): { sets: string[]; params: unknown[]; nextStatus: string; eventType: string } {
  const sets: string[] = [];
  const params: unknown[] = [];
  const pushSet = (column: string, value: unknown, cast?: string) => {
    params.push(value);
    sets.push(`${column} = $${params.length}${cast ?? ""}`);
  };

  for (const key of PATCHABLE_COLUMNS) {
    if (!(key in body) || body[key as keyof PatchItemBody] === undefined) continue;
    const value = body[key as PatchableColumn];
    if (key === "links") {
      pushSet("links", JSON.stringify(value), "::jsonb");
    } else if (key === "tags") {
      pushSet("tags", value, "::text[]");
    } else if (key === "period_start" || key === "big_date" || key === "due_date" || key === "scheduled_date") {
      pushSet(key, value, "::date");
    } else {
      pushSet(key, value as unknown);
    }
  }

  const nextStatus = body.status ?? previousStatus;
  if (body.status !== undefined && body.status !== previousStatus) {
    if (body.status === "done") {
      pushSet("completed_at", new Date().toISOString(), "::timestamptz");
      pushSet("completed_by", actor);
    } else if (previousStatus === "done") {
      pushSet("completed_at", null);
      pushSet("completed_by", null);
    }
  }

  pushSet("updated_by", actor);
  sets.push("version = version + 1");
  // updated_at is handled by the set_updated_at trigger; also set explicitly for clarity.
  sets.push("updated_at = now()");

  const eventType =
    body.status !== undefined && body.status !== previousStatus ? "status_changed" : "updated";

  return { sets, params, nextStatus, eventType };
}

export async function patchItem(
  id: string,
  body: PatchItemBody,
  actor: string = UI_WRITE_ACTOR,
): Promise<PatchResult> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");

    const currentResult = await client.query<TeamTaskItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM public.team_task_items WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return { ok: false, notFound: true };
    }

    if (Number(current.version) !== body.expected_version) {
      await client.query("ROLLBACK");
      return { ok: false, conflict: true, current: mapItemRow(current) };
    }

    // Validate human owner pair against current+patch before UPDATE (DB also checks).
    const nextOwnerType = body.owner_type ?? current.owner_type;
    const nextOwnerKey = body.owner_key ?? current.owner_key;
    if (
      nextOwnerType === "human" &&
      !HUMAN_OWNER_KEYS.includes(nextOwnerKey as (typeof HUMAN_OWNER_KEYS)[number])
    ) {
      await client.query("ROLLBACK");
      throw Object.assign(
        new Error(`Human owner_key must be one of: ${HUMAN_OWNER_KEYS.join(", ")}`),
        { code: "VALIDATION" },
      );
    }

    const { sets, params, nextStatus, eventType } = buildPatchSetClauses(
      body,
      actor,
      current.status,
    );
    params.push(id);
    params.push(body.expected_version);

    const update = await client.query<TeamTaskItemRow>(
      `UPDATE public.team_task_items
       SET ${sets.join(", ")}
       WHERE id = $${params.length - 1} AND version = $${params.length}
       RETURNING ${ITEM_COLUMNS}`,
      params,
    );

    const updated = update.rows[0];
    if (!updated) {
      // Race: another writer won between FOR UPDATE and UPDATE (should be rare).
      const again = await client.query<TeamTaskItemRow>(
        `SELECT ${ITEM_COLUMNS} FROM public.team_task_items WHERE id = $1`,
        [id],
      );
      await client.query("ROLLBACK");
      const row = again.rows[0];
      return row
        ? { ok: false, conflict: true, current: mapItemRow(row) }
        : { ok: false, notFound: true };
    }

    await insertEvent(client, {
      itemId: id,
      eventType,
      actor,
      oldStatus: current.status,
      newStatus: nextStatus,
      payload: {
        expected_version: body.expected_version,
        version: updated.version,
        source: "api",
        fields: Object.keys(body).filter((k) => k !== "expected_version"),
      },
    });

    await client.query("COMMIT");
    return { ok: true, item: mapItemRow(updated) };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
