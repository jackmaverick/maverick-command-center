"use client";

import { useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Workflow } from "lucide-react";
import type { Guide } from "./guides";

const stages = [
  [{ slug: "sold-job-team", label: "Signed scope" }],
  [{ slug: "colors-bot", label: "Written selections" }],
  [
    { slug: "work-orders", label: "Crew instructions" },
    { slug: "materials-orders-manager", label: "Order & PDF" },
  ],
  [{ slug: "production-lead", label: "Job readiness" }],
];

const examples = [
  {
    label: "1 · Conflict found",
    highlight: ["colors-bot"],
    title: "Hold both drafts",
    detail:
      "The signed selection says bronze trim. The job record says white. Ask for written confirmation and track who will resolve it.",
  },
  {
    label: "2 · Answer received",
    highlight: ["work-orders", "materials-orders-manager"],
    title: "Recheck both records",
    detail:
      "The team confirms bronze. The crew draft matches, but the order PDF still says white. Keep the order on hold and flag the stale attachment.",
  },
  {
    label: "3 · Fix verified",
    highlight: ["production-lead"],
    title: "Close the color issue",
    detail:
      "The written choice, crew draft, saved order and current PDF all match. Record the evidence. The coordinator still checks the remaining requirements before release.",
  },
];

export default function Handoff({
  bots,
}: {
  bots: Pick<Guide, "slug" | "name">[];
}) {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
  const names = new Map(bots.map((bot) => [bot.slug, bot.name]));
  if (!stages.flat().every((step) => names.has(step.slug))) return null;

  return (
    <section className="rounded-2xl border border-teal-800/70 bg-gradient-to-br from-teal-950/70 to-[#111923] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Workflow className="text-teal-300" /> Follow a sold job
      </h2>
      <p className="mt-1 text-sm text-slate-300">
        Try the trim color example. Select a stage to see who checks the work,
        or open any guide in a new tab.
      </p>
      <div
        className="mt-4 flex flex-wrap gap-2"
        role="group"
        aria-label="Practice stages"
      >
        {examples.map((item, index) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
            className="rounded-lg border border-teal-700 px-3 py-2 text-sm text-teal-100 aria-pressed:bg-teal-200 aria-pressed:text-teal-950"
          >
            {item.label}
          </button>
        ))}
      </div>
      <ol className="my-4 flex flex-col items-stretch gap-1 xl:flex-row">
        {stages.map((stage, index) => (
          <li
            key={stage[0].slug}
            className="flex flex-1 flex-col items-center gap-1 xl:flex-row"
          >
            <div className="grid w-full gap-2">
              {stage.map(({ slug, label }) => (
                <a
                  key={slug}
                  href={`/shared-bots/${slug}`}
                  target="_blank"
                  rel="noopener"
                  className={`rounded-xl border p-3 text-sm hover:border-white ${example.highlight.includes(slug) ? "border-teal-300 bg-teal-900/70" : "border-teal-800 bg-[#0e2026]"}`}
                >
                  <div className="flex items-center justify-between gap-1 font-medium text-teal-200">
                    {label}
                    <ArrowUpRight size={15} />
                  </div>
                  <p className="mt-1">{names.get(slug)}</p>
                </a>
              ))}
            </div>
            {index < stages.length - 1 && (
              <>
                <ArrowRight
                  aria-hidden
                  size={16}
                  className="hidden shrink-0 text-teal-400 xl:block"
                />
                <ArrowDown
                  aria-hidden
                  size={16}
                  className="text-teal-400 xl:hidden"
                />
              </>
            )}
          </li>
        ))}
      </ol>
      <div
        aria-live="polite"
        className="rounded-lg bg-black/20 p-4 text-sm leading-relaxed text-slate-200"
      >
        <strong className="block text-teal-200">{example.title}</strong>
        {example.detail}
      </div>
    </section>
  );
}
