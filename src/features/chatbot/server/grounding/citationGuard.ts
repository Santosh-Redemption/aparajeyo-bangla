// CitationGuard (ADR-0004), streaming part: removes every Citation Marker [n] that names no
// Source, with the whitespace before it. A short tail is held back while it could still be
// the start of a marker, so a [n] never splits across two deltas (contract §3.4).
const MARKER = /\s*\[(\d+)\]/g;
const PENDING_TAIL = /\s*(\[\d{0,3})?$/;

export async function* guardCitations(chunks: AsyncIterable<string>, sourceCount: number): AsyncGenerator<string> {
  const clean = (text: string) =>
    text.replace(MARKER, (match, n: string) => (Number(n) >= 1 && Number(n) <= sourceCount ? match : ""));

  let held = "";
  for await (const chunk of chunks) {
    held += chunk;
    const tail = PENDING_TAIL.exec(held)![0];
    const ready = clean(held.slice(0, held.length - tail.length));
    held = tail;
    if (ready) yield ready;
  }
  const rest = clean(held);
  if (rest) yield rest;
}

// CitationGuard, end-of-Answer part: a factual Answer with no valid [n] is swapped for the
// no_valid_citations Refusal via the replace event (app.ts).
export function hasValidCitation(answer: string, sourceCount: number): boolean {
  for (const [, n] of answer.matchAll(MARKER)) if (Number(n) >= 1 && Number(n) <= sourceCount) return true;
  return false;
}

/** The text with every Citation Marker removed: History as the Planner reads it (contract §2.1). */
export function stripCitationMarkers(text: string): string {
  return text.replace(MARKER, "");
}
