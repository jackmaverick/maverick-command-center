import { describe, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { GET } from "./route";

vi.mock("@/lib/db", () => ({ query: vi.fn().mockResolvedValue([]) }));

// Exercise the dashboard SQL against synthetic rows and the engine's real window
// function. A mocked hold count alone cannot catch a broken recipient match.
describe.runIf(Boolean(process.env.DATABASE_URL))("Estimate Sent daily limit", () => {
  it("holds across jobs only for the right recipient, channel and Central day, through the next opening", async () => {
    await GET();
    const sql = vi.mocked(query).mock.calls.find(([q]) => q.includes("AS daily_cap_holds"))?.[0];
    if (!sql) throw new Error("Campaign totals query missing");
    const db = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
    const totals = sql.replaceAll("public.seq_outreach", "fixture_outreach")
      .replaceAll("public.seq_campaigns", "fixture_campaigns")
      .replaceAll("public.jobs", "fixture_jobs")
      .replaceAll("public.seq_job_exclusions", "fixture_exclusions")
      .replaceAll("now()", "clock.at_time");
    const rows = await db.query(`
      WITH fixture_campaigns(key, enabled, settings, send_window) AS (
        VALUES ('estimate_sent', true, '{}'::jsonb, '{"start":"08:00","end":"19:00","isodow":[1,2,3,4,5]}'::jsonb)
      ), fixture_jobs(jnid, number, primary_contact_jnid) AS (SELECT ''::text, '', '' WHERE false),
      fixture_exclusions(job_number) AS (SELECT ''::text WHERE false),
      fixture_outreach(campaign_key, job_jnid, status, channel, contact_jnid, to_email, to_phone, send_at, sent_at, delay_reason) AS (
        SELECT 'estimate_sent', 'job-a', 'queued', 'email', recipient, destination, null::text,
               timestamptz '2026-12-28 08:00 America/Chicago', null::timestamptz, null::text
          FROM (VALUES ('shared','a'), ('other','b'), ('different-channel','c'), ('prior-day','d')) q(recipient,destination)
        UNION ALL
        SELECT 'estimate_sent', 'job-b', 'sent', channel, recipient, destination, null, sent, sent, null
          FROM (VALUES
            ('email','shared','changed', timestamptz '2026-12-28 08:05 America/Chicago'),
            ('email','shared','changed', timestamptz '2026-12-28 08:06 America/Chicago'),
            ('email','alternate','b', timestamptz '2026-12-28 09:00 America/Chicago'),
            ('text','different-channel',null, timestamptz '2026-12-28 09:00 America/Chicago'),
            ('email','prior-day','d', timestamptz '2026-12-28 02:00 UTC')
          ) s(channel,recipient,destination,sent)
      )
      SELECT daily_cap_holds, queued_past_due, due_now, overdue_24h
        FROM (VALUES (timestamptz '2026-12-28 10:00 America/Chicago'),
                     (timestamptz '2026-12-29 07:59 America/Chicago'),
                     (timestamptz '2026-12-29 08:00 America/Chicago'),
                     (timestamptz '2026-12-29 08:01 America/Chicago')) clock(at_time)
        CROSS JOIN LATERAL (${totals}) t ORDER BY clock.at_time`);
    const held = { daily_cap_holds: 2, queued_past_due: 4, due_now: 2, overdue_24h: 0 };
    expect(rows).toEqual([held, held,
      { daily_cap_holds: 0, queued_past_due: 4, due_now: 4, overdue_24h: 0 },
      { daily_cap_holds: 0, queued_past_due: 4, due_now: 0, overdue_24h: 4 },
    ]);
  }, 15000);
});
