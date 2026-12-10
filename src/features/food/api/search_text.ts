// Query text for GET /api/v1/food/search (contract v0.5). Deliberately light: NFC, trim, collapsed
// whitespace, lower case. name_norm and name_roman come from the importer's own normalizer
// (workers/food_shared/bangla_norm.py); pg_trgm word similarity absorbs the small differences.

const WHITESPACE = /\s+/g;

export function normalizeQueryText(text: string): string {
  return text.normalize("NFC").replace(WHITESPACE, " ").trim().toLowerCase();
}
