"""Deterministic Bangla, English, and Banglish text normalization for Travel workers."""

from __future__ import annotations

import re
import unicodedata

ZERO_WIDTH_RE = re.compile(r"[\u200B-\u200D\uFEFF]")
WHITESPACE_RE = re.compile(r"\s+")
PUNCT_RE = re.compile(r"[^\w\u0980-\u09FF\s]", re.UNICODE)
WORD_TOKEN_RE = re.compile(r"[\w\u0980-\u09FF]+", re.UNICODE)
BENGALI_BLOCK_RE = re.compile(r"[\u0980-\u09FF]")
LATIN_LETTER_RE = re.compile(r"[A-Za-z]")

BN_TRANSLIT: dict[str, str] = {
    "অ": "o",
    "আ": "a",
    "ই": "i",
    "ঈ": "i",
    "উ": "u",
    "ঊ": "u",
    "ঋ": "ri",
    "এ": "e",
    "ঐ": "oi",
    "ও": "o",
    "ঔ": "ou",
    "া": "a",
    "ি": "i",
    "ী": "i",
    "ু": "u",
    "ূ": "u",
    "ৃ": "ri",
    "ে": "e",
    "ৈ": "oi",
    "ো": "o",
    "ৌ": "ou",
    "ং": "ng",
    "ঃ": "h",
    "ঁ": "",
    "ক": "k",
    "খ": "kh",
    "গ": "g",
    "ঘ": "gh",
    "ঙ": "ng",
    "চ": "ch",
    "ছ": "chh",
    "জ": "j",
    "ঝ": "jh",
    "ঞ": "n",
    "ট": "t",
    "ঠ": "th",
    "ড": "d",
    "ঢ": "dh",
    "ণ": "n",
    "ত": "t",
    "থ": "th",
    "দ": "d",
    "ধ": "dh",
    "ন": "n",
    "প": "p",
    "ফ": "f",
    "ব": "b",
    "ভ": "bh",
    "ম": "m",
    "য": "j",
    "র": "r",
    "ল": "l",
    "শ": "sh",
    "ষ": "sh",
    "স": "s",
    "হ": "h",
    "ড়": "r",
    "ঢ়": "rh",
    "য়": "y",
    "ৎ": "t",
    "্": "",
    "\u09e6": "0",
    "১": "1",
    "২": "2",
    "৩": "3",
    "\u09ea": "4",
    "৫": "5",
    "৬": "6",
    "\u09ed": "7",
    "৮": "8",
    "৯": "9",
}


def has_match(pattern: re.Pattern[str], text: str) -> bool:
    """Return True if `pattern` occurs anywhere in `text` without using disallowed regex APIs."""
    return next(pattern.finditer(text), None) is not None


def contains_bengali(text: str | None) -> bool:
    """Return True when `text` contains at least one Bengali Unicode character."""
    return text is not None and has_match(BENGALI_BLOCK_RE, text)


def contains_latin(text: str | None) -> bool:
    """Return True when `text` contains at least one ASCII Latin letter."""
    return text is not None and has_match(LATIN_LETTER_RE, text)


def normalize_bangla(text: str | None) -> str:
    """Normalize text with NFC, zero-width removal, and collapsed whitespace (preserving case)."""
    if not text:
        return ""
    nfc = unicodedata.normalize("NFC", text)
    cleaned = ZERO_WIDTH_RE.sub("", nfc)
    return WHITESPACE_RE.sub(" ", cleaned).strip()


def normalize_search_text(raw: str) -> str:
    """Normalize search text identically to `src/features/travel/api/search_text.ts`."""
    return normalize_bangla(raw).lower()


def normalize_name_key(text: str | None) -> str:
    """Normalize place names to lowercase space-separated alphanumeric/Bangla tokens."""
    if not text:
        return ""
    lowered = normalize_search_text(text)
    stripped = PUNCT_RE.sub(" ", lowered).replace("_", " ")
    return WHITESPACE_RE.sub(" ", stripped).strip()


def transliterate_bn_to_roman(text: str | None) -> str:
    """Deterministically transliterate Bengali characters into ASCII romanized text."""
    if not text:
        return ""
    norm = normalize_search_text(text)
    out: list[str] = []
    for ch in norm:
        mapped = BN_TRANSLIT.get(ch)
        if mapped is not None:
            out.append(mapped)
        elif ch.isascii() and (ch.isalnum() or ch == " "):
            out.append(ch)
        else:
            out.append(" ")
    return WHITESPACE_RE.sub(" ", "".join(out)).strip()


def resolve_bilingual_names(
    name: str | None,
    name_en: str | None,
    name_bn: str | None,
) -> tuple[str | None, str | None]:
    """Assign `(name_en, name_bn)` from primary/language tags without machine translation."""
    en = normalize_bangla(name_en) if name_en else ""
    bn = normalize_bangla(name_bn) if name_bn else ""
    raw = normalize_bangla(name) if name else ""

    if raw:
        if contains_bengali(raw) and not bn:
            bn = raw
        elif (not contains_bengali(raw) and contains_latin(raw) and not en) or (not bn and not en):
            en = raw

    return (en or None), (bn or None)


def _trigrams(text: str) -> set[str]:
    padded = f"  {text} "
    if len(padded) < 3:
        return set()
    return {padded[i : i + 3] for i in range(len(padded) - 2)}


def name_similarity(a: str | None, b: str | None) -> float:
    """Compute trigram Jaccard similarity in `[0.0, 1.0]` on normalized name keys."""
    key_a = normalize_name_key(a)
    key_b = normalize_name_key(b)
    if not key_a or not key_b:
        return 0.0
    if key_a == key_b:
        return 1.0
    grams_a = _trigrams(key_a)
    grams_b = _trigrams(key_b)
    if not grams_a or not grams_b:
        return 0.0
    intersection = len(grams_a & grams_b)
    union = len(grams_a | grams_b)
    return round(intersection / union, 4) if union else 0.0
