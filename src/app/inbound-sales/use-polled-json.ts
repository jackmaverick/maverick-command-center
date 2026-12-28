"use client";

import { useQueryClient } from "@tanstack/react-query";
import { feedKey, readReport } from "@/lib/navigation-data";
import { useCallback, useEffect, useRef, useState } from "react";
import { SCORECARD_POLL_MS, shouldCatchUp } from "@/lib/fresh-query";

export const REFRESH_ERROR = "Couldn't refresh. Showing the last saved copy.";

export type PolledJson<T> = {
  status: "loading" | "ready" | "error";
  data: T | null;
  refreshing: boolean;
  refreshError: string | null;
  reload: (fresh?: boolean) => Promise<void>;
};

/**
 * Loads a scorecard route. `reload(true)` adds `?fresh=1`. A failure keeps the payload already on screen.
 * Every 15 minutes, while the tab is visible, it refetches the cached path. A hidden tab waits, then catches up once.
 */
export function usePolledJson<T>(path: string): PolledJson<T> {
  const client = useQueryClient();
  const initial = client.getQueryState<T>(feedKey(path));
  const saved = initial && Date.now() - initial.dataUpdatedAt < 30_000 ? initial.data ?? null : null;
  const [status, setStatus] = useState<PolledJson<T>["status"]>(saved ? "ready" : "loading");
  const [data, setData] = useState<T | null>(saved);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const dataRef = useRef<T | null>(saved);
  const lastSuccessAt = useRef(0);
  const pathRef = useRef(path);
  pathRef.current = path;

  const reload = useCallback(async (fresh = false) => {
    setRefreshing(true);
    try {
      const joiner = pathRef.current.includes("?") ? "&" : "?";
      const url = pathRef.current;
      const queryKey = feedKey(url);
      const body: T & { refresh_error?: boolean } = fresh
        ? await readReport(url + joiner + "fresh=1")
        : await client.fetchQuery({ queryKey, queryFn: () => readReport(url), staleTime: 30_000, retry: false });
      if (fresh) client.setQueryData(queryKey, body);
      dataRef.current = body;
      lastSuccessAt.current = Date.now();
      setData(body);
      setStatus("ready");
      setRefreshError(body.refresh_error ? REFRESH_ERROR : null);
    } catch {
      if (dataRef.current) setRefreshError(REFRESH_ERROR);
      else setStatus("error");
    } finally {
      setRefreshing(false);
    }
  }, [client]);

  useEffect(() => {
    void reload(false);
  }, [path, reload]);

  useEffect(() => {
    let timer = 0;
    const arm = () => {
      window.clearInterval(timer);
      if (document.visibilityState === "hidden") return;
      timer = window.setInterval(() => {
        if (document.visibilityState !== "hidden") void reload(false);
      }, SCORECARD_POLL_MS);
    };
    const onVisibility = () => {
      if (shouldCatchUp(lastSuccessAt.current, Date.now(), document.visibilityState === "hidden")) void reload(false);
      arm();
    };
    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [path, reload]);

  return { status, data, refreshing, refreshError, reload };
}
