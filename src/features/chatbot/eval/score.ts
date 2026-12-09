// Rule-based scoring of one golden item, and the gates over a run (ADR-0010):
// 100% citation validity, ≥90% routing accuracy, 100% correct refusals on no-data items.
// P-code exact match, Answer Language and outcome are reported per item but not gated.
import type { GoldenItem } from "./golden";

const MARKER = /\[(\d+)\]/g;

/** Every [n] names a Source; when `mustCite`, at least one does. */
export function citationsValid(text: string, sourceCount: number, mustCite: boolean): boolean {
  const markers = [...text.matchAll(MARKER)].map(([, n]) => Number(n));
  if (markers.some((n) => n < 1 || n > sourceCount)) return false;
  return !mustCite || markers.length > 0;
}

/** Sorted and unique; a district alongside one of its own upazilas ("Agrabad, Chattogram") counts once, as the upazila. */
export function collapsePcodes(pcodes: readonly string[]): string[] {
  const set = new Set(pcodes);
  return [...set].filter((p) => !(p.length === 6 && [...set].some((q) => q.length === 10 && q.startsWith(p)))).sort();
}

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const x = [...new Set(a)].sort();
  const y = [...new Set(b)].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/** What the run saw for one item. */
export interface Observation {
  intents: string[] | null;
  pcodes: string[];
  outcome: "answered" | "clarified" | "refused" | "error";
  refusal_reason: string | null;
  clarify: string | null;
  answer_lang: string | null;
  source_types: string[];
  sourceCount: number;
  /** The text the user ends up with: the replace text if any, else the joined deltas. */
  text: string;
  error: string | null;
}

export interface ItemResult {
  id: string;
  routing: boolean;
  pcodes: boolean;
  answer_lang: boolean;
  outcome: boolean;
  source_types: boolean;
  citations: boolean;
  /** Set only for items expected to be refused. */
  refusal: boolean | null;
  error: string | null;
}

const NON_FACTUAL = new Set(["smalltalk", "platform_help"]);

export function scoreItem(item: GoldenItem, seen: Observation): ItemResult {
  const e = item.expect;
  const outcome =
    seen.outcome === e.outcome && seen.refusal_reason === e.refusal_reason && (e.clarify === null || seen.clarify === e.clarify);
  const factual = e.intents.some((i) => !NON_FACTUAL.has(i));
  // A stream that failed, or an Answer CitationGuard had to replace, is a citation failure.
  const citations =
    seen.outcome !== "error" &&
    seen.refusal_reason !== "no_valid_citations" &&
    citationsValid(seen.text, seen.sourceCount, seen.outcome === "answered" && factual);
  return {
    id: item.id,
    routing: seen.intents !== null && sameSet(seen.intents, e.intents),
    pcodes: sameSet(collapsePcodes(seen.pcodes), collapsePcodes(e.pcodes)),
    answer_lang: seen.answer_lang === e.answer_lang,
    outcome,
    source_types: seen.source_types.every((t) => (e.source_types as string[]).includes(t)),
    citations,
    refusal: e.outcome === "refused" ? outcome : null,
    error: seen.error,
  };
}

export interface Gate {
  name: "citation_validity" | "routing_accuracy" | "no_data_refusals";
  value: number;
  threshold: number;
  passed: boolean;
  failing: string[];
}

function gate(name: Gate["name"], threshold: number, results: ItemResult[], ok: (r: ItemResult) => boolean): Gate {
  const value = results.length === 0 ? 1 : results.filter(ok).length / results.length;
  return { name, value, threshold, passed: value >= threshold, failing: results.filter((r) => !ok(r)).map((r) => r.id) };
}

export function gates(results: ItemResult[]): Gate[] {
  return [
    gate("citation_validity", 1, results, (r) => r.citations),
    gate("routing_accuracy", 0.9, results, (r) => r.routing),
    gate("no_data_refusals", 1, results.filter((r) => r.refusal !== null), (r) => r.refusal === true),
  ];
}
