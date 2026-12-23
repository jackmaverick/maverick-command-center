/** Shared Productivity Pack types for `public.team_task_items` / `team_task_events`. */

export const HUMAN_OWNER_KEYS = [
  "jack",
  "michael",
  "liz",
  "brent",
  "bob",
  "chester",
  "mia",
  "michelle",
  "kelly",
] as const;

export type HumanOwnerKey = (typeof HUMAN_OWNER_KEYS)[number];

export const HORIZONS = ["monthly", "weekly", "daily"] as const;
export type Horizon = (typeof HORIZONS)[number];

export const SECTIONS = ["to_be_completed", "radar", "study", "target"] as const;
export type Section = (typeof SECTIONS)[number];

export const KINDS = ["task", "big_date"] as const;
export type Kind = (typeof KINDS)[number];

export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["open", "in_progress", "blocked", "done", "dropped"] as const;
export type Status = (typeof STATUSES)[number];

export const OWNER_TYPES = ["human", "bot"] as const;
export type OwnerType = (typeof OWNER_TYPES)[number];

/** Actor stamped on UI cookie-session writes. */
export const UI_WRITE_ACTOR = "jack" as const;

export type TaskLink =
  | string
  | {
      href: string;
      label?: string;
    };

export interface TeamTaskItem {
  id: string;
  external_key: string | null;
  parent_id: string | null;
  kind: Kind;
  title: string;
  details: string | null;
  links: TaskLink[];
  tags: string[];
  horizon: Horizon;
  period_start: string;
  section: Section;
  owner_type: OwnerType;
  owner_key: string;
  priority: Priority;
  status: Status;
  completed_at: string | null;
  completed_by: string | null;
  big_date: string | null;
  due_date: string | null;
  scheduled_date: string | null;
  slot_time: string | null;
  focus_rank: number | null;
  version: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface TeamTaskEvent {
  id: string;
  item_id: string;
  event_type: string;
  actor: string;
  old_status: string | null;
  new_status: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface ListItemsFilters {
  horizon?: Horizon;
  period_start?: string;
  owner_key?: string;
  owner_type?: OwnerType;
  status?: Status;
  priority?: Priority;
  section?: Section;
  /** When false (default), excludes `done` and `dropped` unless `status` is set. */
  include_completed?: boolean;
  from?: string;
  to?: string;
}

export interface ListItemsMeta {
  count: number;
  include_completed: boolean;
  filters: {
    horizon: Horizon | null;
    period_start: string | null;
    owner_key: string | null;
    owner_type: OwnerType | null;
    status: Status | null;
    priority: Priority | null;
    section: Section | null;
    from: string | null;
    to: string | null;
  };
}

/** Raw row shape returned by `pg` for `team_task_items`. */
export interface TeamTaskItemRow {
  id: string;
  external_key: string | null;
  parent_id: string | null;
  kind: Kind;
  title: string;
  details: string | null;
  links: unknown;
  tags: string[] | null;
  horizon: Horizon;
  period_start: Date | string;
  section: Section;
  owner_type: OwnerType;
  owner_key: string;
  priority: Priority;
  status: Status;
  completed_at: Date | string | null;
  completed_by: string | null;
  big_date: Date | string | null;
  due_date: Date | string | null;
  scheduled_date: Date | string | null;
  slot_time: string | null;
  focus_rank: number | null;
  version: number;
  created_by: string;
  updated_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}
