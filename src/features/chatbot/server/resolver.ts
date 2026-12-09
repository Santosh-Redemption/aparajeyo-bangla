// Resolver (CONTEXT: Pipeline): the Answer Language (answerLanguage) and the place part: the Plan's Place Mentions → one scope place.
// An ambiguous mention is first narrowed by the districts the other mentions resolve to
// ("Kaliganj" + "Gazipur"); one that stays ambiguous asks the user to pick (Clarification,
// ADR-0005: never guess a location). Otherwise the first mention that resolves wins. With no
// mention, or none that resolves, the Map's selected district is the Default Scope; with neither,
// the scope is national (null).
import type { ChatLang } from "../contract/schemas";
import { placeByPcode, resolvePlace, type GazetteerPlace, type Resolution } from "./gazetteer/resolve";
import type { Plan } from "./llm/port";

const BENGALI_SCRIPT = /[\u0980-\u09FF]/;

/**
 * Answer Language (ADR-0006), decided in code, never by the LLM: any Bengali-script character → bn;
 * else a Banglish Question (the Planner's is_banglish) → the Map UI lang, bn when unknown; else en.
 */
export function answerLanguage(question: string, plan: Plan, uiLang: ChatLang | null | undefined): ChatLang {
  if (BENGALI_SCRIPT.test(question)) return "bn";
  if (plan.is_banglish === true) return uiLang ?? "bn";
  return "en";
}

export type ScopeResolution =
  | { status: "scoped"; place: GazetteerPlace | null }
  | { status: "ambiguous"; candidates: GazetteerPlace[] };

export function resolveScope(plan: Plan, selectedDistrictPcode: string | null): ScopeResolution {
  const resolutions = (plan.places ?? []).map((mention) => resolvePlace(mention.text));
  const named = new Set(resolutions.flatMap((r) => (r.status === "resolved" && r.place.level === "district" ? [r.place.pcode] : [])));

  for (const resolution of resolutions) {
    if (resolution.status !== "ambiguous") continue;
    const narrowed = resolution.candidates.filter((c) => c.level === "adm3" && named.has(c.district_pcode));
    if (narrowed.length === 1) return { status: "scoped", place: narrowed[0] };
    return resolution;
  }
  const resolved = resolutions.find((r): r is Extract<Resolution, { status: "resolved" }> => r.status === "resolved");
  if (resolved) return { status: "scoped", place: resolved.place };
  return { status: "scoped", place: (selectedDistrictPcode && placeByPcode(selectedDistrictPcode)) || null };
}
