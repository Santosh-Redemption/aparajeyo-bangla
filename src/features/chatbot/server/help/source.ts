// Turns a Help Card into a numbered help Source (contract §5.1) plus the content the Composer
// sees. Help Sources carry no timestamp or district, and v1 cards have no Map target, so
// deep_link is null.
import type { ChatLang, HelpTopicId, Source } from "../../contract/schemas";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { readHelpCard } from "./cards";

export function retrieveHelp(n: number, topic: HelpTopicId, lang: ChatLang): RetrievedSource {
  const card = readHelpCard(topic, lang);
  const source: Source = {
    n,
    type: "help",
    id: topic,
    title_en: readHelpCard(topic, "en").title,
    title_bn: readHelpCard(topic, "bn").title,
    timestamp: null,
    district_id: null,
    deep_link: null,
    attribution: "Aparajeyo",
  };
  return { source, content: { title: card.title, text: card.body } };
}
