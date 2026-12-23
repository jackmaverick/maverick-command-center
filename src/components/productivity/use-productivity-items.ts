"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type {
  Horizon,
  ListItemsMeta,
  Priority,
  Section,
  Status,
  TeamTaskItem,
} from "@/lib/productivity/types";
import { HUMAN_OWNER_KEYS, UI_WRITE_ACTOR } from "@/lib/productivity/types";

export interface ProductivityFilters {
  horizon: Horizon;
  period_start: string;
  owner_key: string; // "all" | human | bot slug
  status: string; // "all" | Status
  priority: string; // "all" | Priority
  include_completed: boolean;
}

export interface ListItemsResponse {
  items: TeamTaskItem[];
  meta: ListItemsMeta;
}

export class ProductivityApiError extends Error {
  status: number;
  item?: TeamTaskItem;

  constructor(message: string, status: number, item?: TeamTaskItem) {
    super(message);
    this.name = "ProductivityApiError";
    this.status = status;
    this.item = item;
  }
}

function buildListUrl(filters: ProductivityFilters): string {
  const params = new URLSearchParams();
  params.set("horizon", filters.horizon);
  params.set("period_start", filters.period_start);
  if (filters.owner_key !== "all") params.set("owner_key", filters.owner_key);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.priority !== "all") params.set("priority", filters.priority);
  if (filters.include_completed) params.set("include_completed", "true");
  return `/api/productivity/items?${params.toString()}`;
}

export function productivityQueryKey(filters: ProductivityFilters): QueryKey {
  return [
    "productivity-items",
    filters.horizon,
    filters.period_start,
    filters.owner_key,
    filters.status,
    filters.priority,
    filters.include_completed,
  ];
}

async function parseError(res: Response): Promise<ProductivityApiError> {
  let message = `Request failed (${res.status})`;
  let item: TeamTaskItem | undefined;
  try {
    const body = (await res.json()) as {
      error?: string;
      item?: TeamTaskItem;
    };
    if (body.error) message = body.error;
    if (body.item) item = body.item;
  } catch {
    // ignore JSON parse errors
  }
  return new ProductivityApiError(message, res.status, item);
}

export function useProductivityItems(filters: ProductivityFilters) {
  return useQuery<ListItemsResponse>({
    queryKey: productivityQueryKey(filters),
    queryFn: async () => {
      const res = await fetch(buildListUrl(filters));
      if (!res.ok) throw await parseError(res);
      return res.json();
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export interface ToggleDoneVars {
  item: TeamTaskItem;
}

export interface CreateItemVars {
  title: string;
  section: Section;
  horizon: Horizon;
  period_start: string;
  owner_key: string;
}

export interface PatchItemVars {
  id: string;
  expected_version: number;
  patch: Record<string, unknown>;
}

export function resolveOwnerForCreate(ownerFilter: string): {
  owner_type: "human" | "bot";
  owner_key: string;
} {
  if (
    ownerFilter !== "all" &&
    (HUMAN_OWNER_KEYS as readonly string[]).includes(ownerFilter)
  ) {
    return { owner_type: "human", owner_key: ownerFilter };
  }
  if (ownerFilter !== "all") {
    return { owner_type: "bot", owner_key: ownerFilter };
  }
  return { owner_type: "human", owner_key: UI_WRITE_ACTOR };
}

export function useToggleDone(filters: ProductivityFilters) {
  const queryClient = useQueryClient();
  const key = productivityQueryKey(filters);

  return useMutation({
    mutationFn: async ({ item }: ToggleDoneVars) => {
      const nextStatus: Status = item.status === "done" ? "open" : "done";
      const res = await fetch(`/api/productivity/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_version: item.version,
          status: nextStatus,
        }),
      });
      if (!res.ok) throw await parseError(res);
      return (await res.json()) as { item: TeamTaskItem };
    },
    onMutate: async ({ item }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ListItemsResponse>(key);
      const nextStatus: Status = item.status === "done" ? "open" : "done";
      const now = new Date().toISOString();

      queryClient.setQueryData<ListItemsResponse>(key, (old) => {
        if (!old) return old;
        return {
          ...old,
          items: old.items.map((row) => {
            if (row.id !== item.id) return row;
            return {
              ...row,
              status: nextStatus,
              completed_at: nextStatus === "done" ? now : null,
              completed_by: nextStatus === "done" ? UI_WRITE_ACTOR : null,
              version: row.version + 1,
            };
          }),
        };
      });

      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(key, context.previous);
      }
      void queryClient.invalidateQueries({ queryKey: ["productivity-items"] });
      return error;
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ListItemsResponse>(key, (old) => {
        if (!old) return old;
        return {
          ...old,
          items: old.items.map((row) =>
            row.id === data.item.id ? data.item : row,
          ),
        };
      });
    },
  });
}

export function useCreateItem(filters: ProductivityFilters) {
  const queryClient = useQueryClient();
  const key = productivityQueryKey(filters);

  return useMutation({
    mutationFn: async (vars: CreateItemVars) => {
      const owner = resolveOwnerForCreate(vars.owner_key);
      const res = await fetch("/api/productivity/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: vars.title,
          horizon: vars.horizon,
          period_start: vars.period_start,
          section: vars.section,
          owner_type: owner.owner_type,
          owner_key: owner.owner_key,
          priority: "medium" satisfies Priority,
          status: "open",
        }),
      });
      if (!res.ok) throw await parseError(res);
      return (await res.json()) as { item: TeamTaskItem };
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ListItemsResponse>(key, (old) => {
        if (!old) {
          return {
            items: [data.item],
            meta: {
              count: 1,
              include_completed: filters.include_completed,
              filters: {
                horizon: filters.horizon,
                period_start: filters.period_start,
                owner_key: filters.owner_key === "all" ? null : filters.owner_key,
                owner_type: null,
                status: filters.status === "all" ? null : (filters.status as Status),
                priority:
                  filters.priority === "all"
                    ? null
                    : (filters.priority as Priority),
                section: null,
                from: null,
                to: null,
              },
            },
          };
        }
        return {
          ...old,
          items: [...old.items, data.item],
          meta: { ...old.meta, count: old.meta.count + 1 },
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["productivity-items"] });
    },
  });
}

export function usePatchItem(filters: ProductivityFilters) {
  const queryClient = useQueryClient();
  const key = productivityQueryKey(filters);

  return useMutation({
    mutationFn: async ({ id, expected_version, patch }: PatchItemVars) => {
      const res = await fetch(`/api/productivity/items/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expected_version, ...patch }),
      });
      if (!res.ok) throw await parseError(res);
      return (await res.json()) as { item: TeamTaskItem };
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ListItemsResponse>(key, (old) => {
        if (!old) return old;
        return {
          ...old,
          items: old.items.map((row) =>
            row.id === data.item.id ? data.item : row,
          ),
        };
      });
      void queryClient.invalidateQueries({ queryKey: ["productivity-items"] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["productivity-items"] });
    },
  });
}
