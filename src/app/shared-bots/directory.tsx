"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  Search,
  BookOpen,
  Users,
  Layers,
  ClipboardCheck,
  BadgeDollarSign,
  Radio,
  Settings2,
  Compass,
} from "lucide-react";
import Handoff from "./handoff";
import Editing from "./editing";
import type { Guide } from "./guides";

type Entry = Pick<
  Guide,
  | "slug"
  | "name"
  | "goal"
  | "team"
  | "access"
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
export default function Directory({
  bots,
  editing,
}: {
  bots: Entry[];
  editing: string[];
}) {
  const [access, setAccess] = useState("All access");
  const [team, setTeam] = useState("All teams");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(false);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const visible = bots.filter(
    (bot) =>
      (access === "All access" || access === bot.access) &&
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
      <Handoff bots={bots} />
      <Editing notes={editing} />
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
            <select
              aria-label="Filter by access evidence"
              className="max-w-full rounded-lg border border-slate-700 bg-[#161b22] px-3 py-2 text-sm"
              value={access}
              onChange={(e) => setAccess(e.target.value)}
            >
              {["All access", ...new Set(bots.map((b) => b.access))].map(
                (label) => (
                  <option key={label}>{label}</option>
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
                  <dt className="text-slate-400">Access evidence</dt>
                  <dd>{bot.access}</dd>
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
              setAccess("All access");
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
