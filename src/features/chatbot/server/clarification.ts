// Clarification (CONTEXT: Grounding): a templated reply asking the user to pick between candidates.
// No Composer call. Each option's `reply` is the text the UI sends as the next Question (contract
// §3.6), written so the Gazetteer resolves it to exactly that candidate's P-code.
import type { ChatLang, Clarification } from "../contract/schemas";
import { placeByPcode, type GazetteerPlace } from "./gazetteer/resolve";
import type { PlanClarify } from "./llm/port";

/** The contract allows at most 5 options (§3.6). */
export const CLARIFICATION_MAX_OPTIONS = 5;

export interface ClarificationReply {
  text: string;
  clarification: Clarification;
}

export function placeClarification(candidates: GazetteerPlace[], lang: ChatLang): ClarificationReply {
  const options = candidates.slice(0, CLARIFICATION_MAX_OPTIONS).map((place) => {
    const { label_en, label_bn } = placeLabels(place);
    return { label_en, label_bn, reply: lang === "bn" ? label_bn : label_en, pcode: place.pcode };
  });
  return { text: whichPlaceText(candidates, lang), clarification: { kind: "place", options } };
}

/** The Planner's readings of an ambiguous Question; each reply is the reading in the Answer Language. */
export function intentClarification(clarify: PlanClarify, lang: ChatLang): ClarificationReply {
  const options = clarify.options.slice(0, CLARIFICATION_MAX_OPTIONS).map(({ label_en, label_bn }) => ({
    label_en,
    label_bn,
    reply: lang === "bn" ? label_bn : label_en,
    pcode: null,
  }));
  const text = lang === "bn" ? "আপনি কোনটি জানতে চান?" : "What would you like to know?";
  return { text, clarification: { kind: "intent", options } };
}

/** "Name district" for a district, "Name, District" for an upazila: the reply forms the Gazetteer resolves. */
function placeLabels(place: GazetteerPlace): { label_en: string; label_bn: string } {
  if (place.level === "district") return { label_en: `${place.name_en} district`, label_bn: `${place.name_bn} জেলা` };
  const district = placeByPcode(place.district_pcode)!;
  return { label_en: `${place.name_en}, ${district.name_en}`, label_bn: `${place.name_bn}, ${district.name_bn}` };
}

function whichPlaceText(candidates: GazetteerPlace[], lang: ChatLang): string {
  const names = new Set(candidates.map((c) => (lang === "bn" ? c.name_bn : c.name_en)));
  const name = names.size === 1 ? [...names][0] : null;
  if (lang === "bn") return name ? `কোন ${name} বোঝাচ্ছেন?` : "কোন জায়গা বোঝাচ্ছেন?";
  return name ? `Which ${name} do you mean?` : "Which place do you mean?";
}
