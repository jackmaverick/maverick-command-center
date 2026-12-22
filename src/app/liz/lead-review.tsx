"use client";
import { useState } from "react";
import type { ReviewData } from "@/lib/lead-review";
import { UpdatedLine } from "../inbound-sales/weekly-views";

type Period = keyof ReviewData["periods"];
const labels = {
  today: "Today",
  yesterday: "Yesterday",
  week: "This week",
  last: "Last week",
  rolling: "12 weeks",
  year: "YTD",
};
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) + "%" : "—");
const time = (m: number | null) =>
  m == null ? "—" : m < 60 ? Math.round(m) + " min" : +(m / 60).toFixed(1) + " hr";
const date = (day: string) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const box = "rounded-2xl border border-white/10 bg-[#111a26] p-4";
const heading = "text-sm font-semibold text-white";

function IntakeQueue({ data }: { data: ReviewData }) {
  const { queue } = data;
  return (
    <details open className={box}>
      <summary className="cursor-pointer text-sm font-semibold text-white">
        Open intake · {queue.length} jobs{" "}
        <span className="ml-2 text-xs font-normal text-slate-400">JobNimbus sync · All open periods</span>
      </summary>
      <div className="my-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-amber-200">
        <span>{queue.filter((j) => j.waiting).length} missing first response</span>
        <span>{queue.filter((j) => j.due).length} with tasks due</span>
        <span>{queue.filter((j) => j.text_review).length} with texts to review</span>
      </div>
      {queue.map((j) => (
        <a
          key={j.id}
          target="_blank"
          rel="noreferrer"
          href={"https://app.jobnimbus.com/job/" + encodeURIComponent(j.id)}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 py-2.5 hover:bg-white/5"
        >
          <span className="font-semibold text-teal-200">#{j.number} ↗</span>
          <span className="w-20 text-slate-200">{j.stage}</span>
          <span>{j.kind}</span>
          <span className="ml-auto text-right text-amber-200">
            {[
              j.waiting ? "Check response · " + time(j.age) : "",
              j.text_review ? "Check text" : "",
              j.due ? "Task due " + date(j.due) : "",
            ]
              .filter(Boolean)
              .join(" · ") || <span className="text-slate-400">Open</span>}
          </span>
        </a>
      ))}
      <p className="mt-2 leading-5">
        Check call history before outreach. Text flags cover linked incoming texts in the last 14 days without
        a later sent text to that number. Tasks include overdue items across the team.
      </p>
    </details>
  );
}

function Mix({ title, entries, total }: { title: string; entries: [string, number][]; total: number }) {
  return (
    <div className={box}>
      <h4 className={heading}>{title}</h4>
      {!total && <p className="mt-3">No new leads in this period.</p>}
      {entries.map(([name, n]) => (
        <div key={name} className="mt-3">
          <div className="flex justify-between gap-2">
            <span>{name}</span>
            <span className="text-slate-200">
              {n} · {pct(n, total)}
            </span>
          </div>
          <div className="mt-1 h-1 rounded bg-slate-800">
            <div className="h-full rounded bg-sky-400" style={{ width: (n / total) * 100 + "%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function LeadReview({
  data,
  weekly = false,
  previous = false,
}: {
  data: ReviewData;
  weekly?: boolean;
  previous?: boolean;
}) {
  const [scope, setScope] = useState<Period | null>(null);
  const current = weekly ? (previous ? "last" : "week") : previous ? "yesterday" : "today";
  const period = scope ?? current;
  const options: Period[] = weekly
    ? ["week", "last", "rolling", "year"]
    : ["today", "yesterday", "week", "rolling", "year"];
  const p = data.periods[period];
  const peak = Math.max(1, ...data.weeks.map((w) => w.total));
  const cards = [
    ["New leads", p.total, p.covered + " with response timing"],
    ["Human response", pct(p.answered, p.covered), p.answered + " of " + p.covered + " timed leads"],
    ["First response", time(p.median), "Median · " + p.answered + " responses"],
    ["No response logged", p.covered - p.answered, "Of leads with timing"],
  ];
  const metrics = [
    ["Within 5 minutes", p.five, p.answered],
    ["Within 15 minutes", p.fifteen, p.answered],
    ["Text reply in 7 days", p.replied, p.eligible],
    ["Appointment booked", p.booked, p.total],
    ["Sold or later", p.sold, p.total],
  ] as const;
  return (
    <section
      aria-label="Team lead intake"
      className="space-y-3 text-xs leading-relaxed text-slate-400 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.18em] text-teal-300">Team · Inbound</p>
          <h2 className="text-xl font-semibold text-white">Lead response</h2>
        </div>
        <UpdatedLine at={data.fetched_at} stale={data.stale} />
      </div>
      {!weekly && <IntakeQueue data={data} />}
      <div
        className="flex flex-wrap gap-1 rounded-xl bg-slate-800/60 p-1"
        role="group"
        aria-label="Lead reporting period"
      >
        {options.map((k) => (
          <button
            type="button"
            key={k}
            onClick={() => setScope(k)}
            aria-pressed={period === k}
            className="rounded-lg px-3 py-2 font-medium hover:text-white aria-pressed:bg-slate-700 aria-pressed:text-teal-200"
          >
            {labels[k]}
          </button>
        ))}
      </div>
      {period === "year" && (
        <p className="text-amber-200">
          Lead volume and sales since Jan 1. Response and reply data begin {date(data.speedStart)}.
        </p>
      )}
      {p.total === 0 ? (
        <div className={box}>
          <h3 className={heading}>No new leads · {labels[period]}</h3>
          {data.periods.week.total > 0 && (
            <button className="mt-2 text-teal-200 hover:underline" onClick={() => setScope("week")}>
              See this week’s {data.periods.week.total} leads →
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {cards.map(([name, value, caption]) => (
              <div key={name} className={box}>
                <div className="font-medium text-slate-200">{name}</div>
                <div className="my-1 text-2xl font-semibold text-white">{value}</div>
                {caption}
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <article className={box}>
              <h3 className={heading}>When leads arrive</h3>
              <p className="mt-1">Median time to a human response</p>
              {(
                [
                  ["Business hours", p.business, p.businessN],
                  ["After hours", p.after, p.afterN],
                ] as const
              ).map(([label, m, n]) => (
                <div
                  key={label}
                  className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3"
                >
                  <span>
                    {label} · {n} replies
                  </span>
                  <strong className="text-lg text-teal-200">{time(m)}</strong>
                </div>
              ))}
              <p className="mt-3">Mon–Fri, 8 AM–6 PM CT · {p.estimated} estimated arrivals</p>
            </article>
            <article className={box}>
              <h3 className={heading}>Response and conversion</h3>
              {metrics.map(([name, n, total]) => (
                <div key={name} className="mt-3 flex gap-3">
                  <span className="flex-1">{name}</span>
                  <span>
                    {n} of {total}
                  </span>
                  <b className="w-10 text-right text-white">{pct(n, total)}</b>
                </div>
              ))}
            </article>
          </div>
        </>
      )}
      <details open={weekly} className={box}>
        <summary className="cursor-pointer text-sm font-semibold text-white">
          Last 12 complete weeks · Team
        </summary>
        <div className="mt-3 grid grid-cols-[3rem_1fr_4rem_3rem_3rem] items-center gap-x-2 gap-y-2 text-right text-[11px]">
          <span className="text-left">Week</span>
          <span>Leads</span>
          <span>Median</span>
          <span>≤5m</span>
          <span>≤15m</span>
          {data.weeks.map((w) => (
            <div className="contents" key={w.day}>
              <span className="text-left">{date(w.day)}</span>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <div
                    className="h-2 rounded-r bg-teal-400"
                    style={{ width: (w.total / peak) * 100 + "%" }}
                  />
                </div>
                <span className="w-5 text-white">{w.total}</span>
              </div>
              <span>{time(w.median)}</span>
              <span>{pct(w.five, w.answered)}</span>
              <span>{pct(w.fifteen, w.answered)}</span>
            </div>
          ))}
        </div>
      </details>
      <details open={weekly} className="space-y-3">
        <summary className="cursor-pointer text-sm font-semibold text-white">
          Lead mix · {labels[period]}
        </summary>
        <div className="grid gap-3 sm:grid-cols-2">
          <Mix title="Source" entries={p.sources} total={p.total} />
          <Mix title="Job type" entries={p.types} total={p.total} />
        </div>
      </details>
      {weekly && <IntakeQueue data={data} />}
      <details className="leading-5">
        <summary className="cursor-pointer text-slate-300">How to read these numbers</summary>
        <p>
          Team results follow leads created in the selected period, Central time. Timing starts with a
          recorded or estimated arrival. A live pickup or human call or text counts. Speed percentages include
          only responses. A dash means no denominator.
        </p>
        <p>
          Text replies use incoming SMS matched by job or contact within seven days after a non-instant first
          response. Recent leads are still developing. Bookings count approved appointment tasks by any staff
          member. Sold uses the current sales stage. These measures are independent of Liz’s outbound booking
          goal.
        </p>
      </details>
    </section>
  );
}
