// Lookup Normalization (ADR-0006): Unicode NFC, whitespace collapsing, case folding and
// Bangla→ASCII digits, used ONLY for Gazetteer lookup. Deliberately minimal: it is not a port of
// csebuetnlp/normalizer, and Food/News retrieval normalization belongs to those services.
// Never import this from src/features/food/. Spelling variants are Gazetteer aliases, not rules.
const BANGLA_DIGIT = /[০-৯]/g;

export function lookupKey(text: string): string {
  return text
    .normalize("NFC")
    .replace(BANGLA_DIGIT, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
