// Help Cards (CONTEXT: Ports): checked-in bilingual markdown in help/{en,bn}/<HelpTopicId>.md,
// looked up by a closed HelpTopicId and never searched (ADR-0002). The first line is "# <title>".
import { readFileSync } from "node:fs";
import type { ChatLang, HelpTopicId } from "../../contract/schemas";

export interface HelpCard {
  title: string;
  body: string;
}

export function readHelpCard(topic: HelpTopicId, lang: ChatLang): HelpCard {
  const text = readFileSync(new URL(`./${lang}/${topic}.md`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [heading, ...rest] = text.split("\n");
  return { title: heading.replace(/^#\s*/, "").trim(), body: rest.join("\n").trim() };
}
