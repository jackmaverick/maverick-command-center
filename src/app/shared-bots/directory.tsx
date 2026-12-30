"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  Search,
  ArrowRight,
  ArrowDown,
  Workflow,
  BookOpen,
  Users,
  Layers,
  ClipboardCheck,
  BadgeDollarSign,
  Radio,
  Settings2,
  Compass,
} from "lucide-react";
import type { Guide } from "./guides";

type Entry = Pick<
  Guide,
  | "slug"
  | "name"
  | "goal"
  | "team"
  | "reports"
  | "systems"
  | "sop"
  | "date"
  | "procedures"
  | "update"
>;
const departments = {
  Production: ClipboardCheck,
  Sales: Users,
  Finance: BadgeDollarSign,
  Marketing: Radio,
  Systems: Settings2,
  Leadership: Compass,
};
const walkthrough = [
  ["sold-job-team", "Scope", "What was sold?"],
  ["colors-bot", "Selections", "What was chosen?"],
  ["work-orders", "Crew", "What gets installed?"],
  ["materials-orders-manager", "Materials", "What gets ordered?"],
  ["production-lead", "Readiness", "What’s still open?"],
];

export default function Directory({ bots }: { bots: Entry[] }) {
  const steps = walkthrough.filter(([slug]) =>
    bots.some((bot) => bot.slug === slug),
  );
  const [team, setTeam] = useState("All teams");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(false);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = bots.filter(
    (bot) =>
      (team === "All teams" || team === bot.team) &&
      terms.every((term) =>
        Object.values(bot).join(" ").toLowerCase().includes(term),
      ),
  );
  if (recent) visible.sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="mx-auto max-w-7xl space-y-7 pb-12">
      <header>
        <div className="flex items-center gap-2 text-sm text-teal-300">
          <BookOpen size={17} /> Team training · Updated{" "}
          {bots
            .map((b) => b.date)
            .sort()
            .at(-1)}
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Shared bots
        </h1>
        <p className="mt-2 text-slate-300">
          Find the right bot, follow a handoff and learn how to check the
          result.
        </p>
      </header>
      {steps.length === walkthrough.length && (
        <section className="rounded-2xl border border-teal-800/70 bg-gradient-to-br from-teal-950/70 to-[#111923] p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Workflow className="text-teal-300" /> Follow a sold job
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            Explore each role in a new tab. Crew and material checks can happen
            in parallel.
          </p>
          <ol className="my-5 flex flex-col gap-1 xl:flex-row">
            {steps.map(([slug, label, question], i) => (
              <li
                key={slug}
                className="flex min-w-0 flex-1 flex-col items-center gap-1 xl:flex-row"
              >
                <a
                  href={`/shared-bots/${slug}`}
                  target="_blank"
                  rel="noopener"
                  className="w-full flex-1 rounded-xl border border-teal-800 bg-[#0e2026] p-3 hover:border-teal-300 xl:self-stretch"
                >
                  <div className="flex items-center gap-2 text-sm font-medium text-teal-200">
                    <span className="font-mono text-xs">0{i + 1}</span>
                    {label}
                    <ArrowUpRight size={14} className="ml-auto" />
                  </div>
                  <p className="mt-1 text-sm">{question}</p>
                </a>
                {i < steps.length - 1 && (
                  <>
                    <ArrowRight
                      aria-hidden
                      size={15}
                      className="hidden shrink-0 text-teal-400 xl:block"
                    />
                    <ArrowDown
                      aria-hidden
                      size={15}
                      className="text-teal-400 xl:hidden"
                    />
                  </>
                )}
              </li>
            ))}
          </ol>
          <p className="text-sm text-teal-100">
            If a check fails, return it to the responsible role. The sender
            tracks it until someone accepts it, then verifies the fix.
          </p>
        </section>
      )}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold" aria-live="polite">
            Bot directory{" "}
            <span className="ml-1 text-sm font-normal text-slate-400">
              {visible.length} of {bots.length}
            </span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <label className="flex w-full items-center gap-2 rounded-lg border border-slate-700 bg-[#161b22] px-3 sm:w-72">
              <Search size={16} className="text-slate-400" />
              <input
                type="search"
                aria-label="Search bots"
                className="min-w-0 flex-1 py-2 text-sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search bots, systems, SOPs, people"
              />
            </label>
            <select
              aria-label="Filter by team"
              className="rounded-lg border border-slate-700 bg-[#161b22] px-3 py-2 text-sm"
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            >
              {["All teams", ...new Set(bots.map((bot) => bot.team))].map(
                (t) => (
                  <option key={t}>{t}</option>
                ),
              )}
            </select>
            <button
              aria-pressed={recent}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm aria-pressed:border-teal-400 aria-pressed:text-teal-200"
              onClick={() => setRecent(!recent)}
            >
              Latest updates
            </button>
          </div>
        </div>
        <p className="my-4 max-w-4xl text-sm text-slate-400">
          Includes team listings, invitations and manager access recorded in the
          team audit. Access varies by person. These guides describe roles and
          review steps. They don’t grant permissions or show live activity.
        </p>
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {visible.map((bot) => {
            const Icon =
              departments[bot.team as keyof typeof departments] ?? Layers;
            return (
              <a
                key={bot.slug}
                href={`/shared-bots/${bot.slug}`}
                target="_blank"
                rel="noopener"
                className="group flex flex-col rounded-xl border border-[#30363d] bg-[#161b22] p-5 transition-colors hover:border-teal-500"
              >
                <div className="flex items-center gap-2 text-sm text-teal-300">
                  <Icon size={17} />
                  {bot.team}
                  <span className="ml-auto text-xs text-slate-400 group-hover:text-teal-200">
                    Open guide in new tab
                  </span>
                  <ArrowUpRight size={16} />
                </div>
                <h3 className="mt-3 text-lg font-semibold">{bot.name}</h3>
                <p className="mb-4 mt-1 text-sm leading-relaxed text-slate-300">
                  {bot.goal}
                </p>
                <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 border-t border-slate-700/70 pt-4 text-sm">
                  <dt className="text-slate-400">Systems</dt>
                  <dd>{bot.systems}</dd>
                  <dt className="text-slate-400">SOP topic</dt>
                  <dd>{bot.sop}</dd>
                  <dt className="text-slate-400">Reports / review</dt>
                  <dd>{bot.reports}</dd>
                </dl>
                {recent && (
                  <p className="mt-4 text-sm text-sky-200">
                    {bot.date} · {bot.update}
                  </p>
                )}
              </a>
            );
          })}
        </div>
        {!visible.length && (
          <button
            className="text-teal-300 underline"
            onClick={() => {
              setQuery("");
              setTeam("All teams");
            }}
          >
            No matches. Clear filters
          </button>
        )}
      </section>
    </div>
  );
}
