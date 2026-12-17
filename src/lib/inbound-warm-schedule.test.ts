import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INBOUND_WARM_PATH, INBOUND_WARM_SCHEDULES } from "./inbound-warm-schedule";

describe("inbound warm cron", () => {
  it("registers the CST weekday schedules on the warm path", () => {
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    const warm = vercel.crons.filter((cron) => cron.path === INBOUND_WARM_PATH);
    expect(warm.map((cron) => cron.schedule)).toEqual([...INBOUND_WARM_SCHEDULES]);
    expect(INBOUND_WARM_SCHEDULES).toEqual(["*/4 13-23 * * 1-5", "*/4 0 * * 2-6", "0 1 * * 2-6"]);
  });
});
