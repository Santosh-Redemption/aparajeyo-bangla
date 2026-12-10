// CitationGuard (ADR-0004), streaming part: removes every Citation Marker [n] that names no
// Source, with the whitespace before it. A short tail is held back while it could still be
// the start of a marker, so a [n] never splits across two deltas (contract §3.4).
// Models answering in Bangla sometimes write Bengali digits ([১], U+09E6-U+09EF): those markers
// are matched too, and a valid one is rewritten with ASCII digits ([1]).
// Groq's openai/gpt-oss-120b writes lenticular brackets (【1】, U+3010/U+3011), and fullwidth
// brackets (［1］, U+FF3B/U+FF3D) are close kin: both are matched, and a valid one becomes [1].
const MARKER = /\s*[\[\u3010\uFF3B]([0-9\u09E6-\u09EF]+)[\]\u3011\uFF3D]/g;
const PENDING_TAIL = /\s*([\[\u3010\uFF3B][0-9\u09E6-\u09EF]{0,3})?$/;

const toAscii = (digits: string) => digits.replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
const isValid = (digits: string, sourceCount: number) => {
  const n = Number(toAscii(digits));
  return n >= 1 && n <= sourceCount;
};

export async function* guardCitations(chunks: AsyncIterable<string>, sourceCount: number): AsyncGenerator<string> {
  const clean = (text: string) =>
    text.replace(MARKER, (match, n: string) => (isValid(n, sourceCount) ? `${/^\s*/.exec(match)![0]}[${toAscii(n)}]` : ""));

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
  for (const [, n] of answer.matchAll(MARKER)) if (isValid(n, sourceCount)) return true;
  return false;
}

/** The text with every Citation Marker removed: History as the Planner reads it (contract §2.1). */
export function stripCitationMarkers(text: string): string {
  return text.replace(MARKER, "");
}
