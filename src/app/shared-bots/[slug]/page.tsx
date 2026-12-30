import Editing from "../editing";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Play,
  ScanSearch,
  Hand,
  ListChecks,
  RotateCcw,
  GraduationCap,
} from "lucide-react";
import { guides, editing } from "../guides";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return {
    title:
      (guides.find((b) => b.slug === slug)?.name ?? "Guide") + " · Shared Bots",
  };
}

export default async function BotGuide({ params }: Props) {
  const { slug } = await params;
  const bot = guides.find((b) => b.slug === slug);
  if (!bot) notFound();
  const steps = [
    { title: "Start", icon: Play, text: bot.trigger },
    {
      title: "What the bot can check with access",
      icon: ScanSearch,
      text: bot.check,
    },
    { title: "Human review and limits", icon: Hand, text: bot.hold },
    { title: "Verify the result", icon: ListChecks, text: bot.proof },
  ];
  return (
    <article className="mx-auto max-w-5xl space-y-7 pb-12">
      <Link
        href="/shared-bots"
        className="inline-flex items-center gap-2 text-sm text-teal-300"
      >
        <ArrowLeft size={16} /> Shared bots
      </Link>
      <header>
        <p className="text-sm text-teal-300">{bot.team} · Training guide</p>
        <h1 className="my-2 text-3xl font-semibold tracking-tight">
          {bot.name}
        </h1>
        <p className="text-lg text-slate-300">{bot.goal}</p>
      </header>
      <dl className="grid gap-5 rounded-xl border border-slate-700 bg-[#161b22] p-5 text-sm md:grid-cols-3">
        {[
          ["Systems & evidence", bot.systems],
          ["SOP topic", bot.sop],
          ["Reporting & review", bot.reports],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="mb-1 text-slate-400">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section>
        <h2 className="font-semibold">Procedures to review</h2>
        <ul className="mt-2 flex flex-wrap gap-2">
          {bot.procedures.map((item) => (
            <li
              className="rounded-md bg-slate-800 px-3 py-1 text-sm"
              key={item}
            >
              {item}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-slate-400">
          Training summaries only. Check the team process register for the
          approved version and owner. Find this role in the team wiki at{" "}
          <code className="break-all text-sky-200">{bot.reference}</code>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">How the loop works</h2>
        <p className="mt-1 text-sm text-slate-400">
          Use these steps for training. Check current permissions and approved
          procedures before live action.
        </p>
        <ol className="mt-5">
          {steps.map(({ title, text, icon: Icon }, i) => (
            <li key={title} className="relative flex gap-4 pb-6 last:pb-3">
              {i < 3 && (
                <span className="absolute bottom-0 left-5 top-10 border-l border-slate-600" />
              )}
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-full ${i === 2 ? "bg-amber-950 text-amber-300" : "bg-teal-950 text-teal-300"}`}
              >
                <Icon size={19} />
              </span>
              <div>
                <h3 className="font-semibold">
                  {i + 1}. {title}
                </h3>
                <p className="mt-1 leading-relaxed text-slate-300">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex items-start gap-3 rounded-lg bg-teal-950/50 p-4 text-sm text-teal-100">
          <RotateCcw size={18} className="shrink-0" />
          If proof is missing, keep the item open. Record who owns it, what’s
          missing and when to check again. Repeat the check after correction.
        </div>
      </section>
      <section className="rounded-xl border border-sky-800/70 bg-sky-950/30 p-5">
        <h2 className="flex items-center gap-2 font-semibold text-sky-200">
          <GraduationCap /> Practice case
        </h2>
        <p className="my-3">{bot.question}</p>
        <details>
          <summary className="cursor-pointer text-sm font-medium text-sky-300">
            Check your answer
          </summary>
          <p className="mt-3 text-slate-200">{bot.answer}</p>
        </details>
      </section>
      <section>
        <h2 className="font-semibold">Access & updates · {bot.date}</h2>
        <p className="mt-1 text-slate-300">
          <strong>{bot.access}</strong> · {bot.update}
        </p>
        <p className="mt-2 text-sm text-slate-400">
          Source · Maverick team wiki and December access audit. Confirm your
          own access in Grok.
        </p>
      </section>
      <Editing notes={editing} />
      <nav
        aria-label="Related guides"
        className="flex flex-wrap gap-4 border-t border-slate-700 pt-4 text-sm"
      >
        <strong>More in {bot.team}</strong>
        {guides
          .filter((b) => b.team === bot.team && b !== bot)
          .map((b) => (
            <Link
              key={b.slug}
              className="text-teal-300 hover:underline"
              href={`/shared-bots/${b.slug}`}
            >
              {b.name}
            </Link>
          ))}
        <Link href="/shared-bots" className="text-teal-300 hover:underline">
          All guides
        </Link>
      </nav>
    </article>
  );
}
