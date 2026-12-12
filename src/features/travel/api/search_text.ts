const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const WHITESPACE_RE = /\s+/g;
const WORD_TOKEN_RE = /[\p{L}\p{N}\p{M}]+/gu;

/**
 * Applies Unicode NFC normalization (composing decomposed Bangla forms such as য়/ড়/ঢ়),
 * removes zero-width characters, collapses whitespace, trims, and lowercases text.
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(ZERO_WIDTH_RE, "")
    .replace(WHITESPACE_RE, " ")
    .trim()
    .toLowerCase();
}

/**
 * Normalizes a search `q` parameter per Contract §2.4.
 * Returns `null` when the string is blank after trimming.
 */
export function normalizeSearchQuery(raw: string): string | null {
  const normalized = normalizeSearchText(raw);
  return normalized === "" ? null : normalized;
}

function tokenizeWords(normalized: string): string[] {
  return normalized.match(WORD_TOKEN_RE) ?? [];
}

function buildWordTrigrams(words: readonly string[]): Set<string> {
  const trigrams = new Set<string>();
  for (const word of words) {
    if (word.length === 0) continue;
    const padded = `  ${word} `;
    for (let i = 0; i <= padded.length - 3; i += 1) {
      trigrams.add(padded.slice(i, i + 3));
    }
  }
  return trigrams;
}

function jaccardSimilarity(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const gram of a) {
    if (b.has(gram)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Pure trigram word similarity in `[0, 1]` used for Phase 1 in-memory search and unit tests.
 * Approximates Postgres `pg_trgm` `word_similarity(query, target)` by evaluating the best
 * contiguous word span inside `target` against the normalized query words.
 */
export function wordSimilarity(queryRaw: string, targetRaw: string): number {
  const queryNorm = normalizeSearchText(queryRaw);
  const targetNorm = normalizeSearchText(targetRaw);
  if (queryNorm === "" || targetNorm === "") return 0;
  if (queryNorm === targetNorm) return 1;

  const queryWords = tokenizeWords(queryNorm);
  const targetWords = tokenizeWords(targetNorm);
  if (queryWords.length === 0 || targetWords.length === 0) return 0;

  const queryGrams = buildWordTrigrams(queryWords);
  let best = 0;

  for (let start = 0; start < targetWords.length; start += 1) {
    for (let end = start; end < targetWords.length; end += 1) {
      const spanGrams = buildWordTrigrams(targetWords.slice(start, end + 1));
      const sim = jaccardSimilarity(queryGrams, spanGrams);
      if (sim > best) best = sim;
    }
  }

  const clamped = Math.min(1, Math.max(0, best));
  return Math.round(clamped * 10000) / 10000;
}
