/** `?fresh=1` on the scorecard routes. It does not change auth; the proxy still requires a session. */
export function wantsFresh(request: Request): boolean {
  return new URL(request.url).searchParams.get("fresh") === "1";
}

export const SCORECARD_POLL_MS = 15 * 60 * 1000;

/** While a tab is hidden, skip the timer. When it returns, catch up once if the interval has elapsed. */
export function shouldCatchUp(lastSuccessAt: number, now: number, hidden: boolean, intervalMs = SCORECARD_POLL_MS): boolean {
  if (hidden || lastSuccessAt <= 0) return false;
  return now - lastSuccessAt >= intervalMs;
}
