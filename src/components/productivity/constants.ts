import type {
  Horizon,
  Priority,
  Section,
  Status,
} from "@/lib/productivity/types";
import { HUMAN_OWNER_KEYS } from "@/lib/productivity/types";

export type ViewMode = "month" | "week" | "day";

export const VIEW_TO_HORIZON: Record<ViewMode, Horizon> = {
  month: "monthly",
  week: "weekly",
  day: "daily",
};

export const SECTION_LABELS: Record<Section, string> = {
  to_be_completed: "TO BE COMPLETED",
  radar: "RADAR",
  study: "STUDY",
  target: "TARGETS",
};

export const SECTIONS_ORDER: Section[] = [
  "to_be_completed",
  "radar",
  "study",
  "target",
];

/** PDF day-view time-block column labels. */
export const DAY_SLOT_TIMES = ["5:00AM", "8:00AM", "1:00PM", "5:30PM"] as const;

export const PRIORITY_LABELS: Record<Priority, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const STATUS_LABELS: Record<Status, string> = {
  open: "Open",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
  dropped: "Dropped",
};

export const HUMAN_OWNER_OPTIONS = HUMAN_OWNER_KEYS.map((key) => ({
  value: key,
  label: key.charAt(0).toUpperCase() + key.slice(1),
}));

export const WEEKDAY_LABELS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const PRIORITY_COLORS: Record<Priority, string> = {
  high: "text-[#f85149]",
  medium: "text-[#d29922]",
  low: "text-[#8b949e]",
};

export const STATUS_BADGE: Record<Status, string> = {
  open: "bg-[#58a6ff]/15 text-[#58a6ff]",
  in_progress: "bg-[#d29922]/15 text-[#d29922]",
  blocked: "bg-[#f85149]/15 text-[#f85149]",
  done: "bg-[#3fb950]/15 text-[#3fb950]",
  dropped: "bg-[#8b949e]/15 text-[#8b949e]",
};
