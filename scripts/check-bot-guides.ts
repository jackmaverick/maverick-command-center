// The private catalog is injected by the hosting environment. Check the rendered
// guides there without writing staff names, procedures or HTML into build logs.
import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SharedBots from "../src/app/shared-bots/page";
import BotGuide from "../src/app/shared-bots/[slug]/page";
import { editing, guides } from "../src/app/shared-bots/guides";

function contains(html: string, text: string) {
  const escaped = renderToStaticMarkup(createElement("span", null, text)).slice(
    6,
    -7,
  );
  return html.includes(escaped);
}

async function check() {
  if (!guides.length) {
    console.warn("Shared bot catalog unavailable for this build");
    return;
  }
  const directory = renderToStaticMarkup(SharedBots());
  let topics = 0;
  for (const bot of guides) {
    const guide = await BotGuide({
      params: Promise.resolve({ slug: bot.slug }),
    });
    const html = renderToStaticMarkup(guide);
    if (
      !directory.includes(`href="/shared-bots/${bot.slug}"`) ||
      !contains(directory, bot.name) ||
      ![
        bot.name,
        bot.goal,
        bot.reports,
        bot.access,
        bot.systems,
        bot.trigger,
        bot.check,
        bot.hold,
        bot.proof,
        bot.question,
        bot.answer,
        bot.update,
        bot.reference,
        ...bot.procedures,
        ...editing,
      ].every((text) => contains(html, text))
    ) {
      throw new Error("Incomplete guide render");
    }
    topics += bot.procedures.length;
  }
  const revision = createHash("sha256")
    .update(JSON.stringify({ guides, editing }))
    .digest("hex");
  console.log(
    `Shared bot render verified: ${guides.length} guides, ${topics} topics, revision ${revision}`,
  );
}

check().catch(() => {
  console.error(
    "Shared bot render check failed. Review the private catalog and guide templates.",
  );
  process.exitCode = 1;
});
