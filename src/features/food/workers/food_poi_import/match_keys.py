"""Conflation's own name keys (ADR-F04). Search keeps `name_norm` and `name_roman`; these keys are
computed again on every run and never stored."""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import phonenumbers
import yaml

from food_shared.bangla_norm import _RAW_SUFFIXES, BN_TRANSLIT, normalize_text

AREA_ALIASES_PATH = Path(__file__).resolve().parents[1] / "food_shared" / "area_aliases.yaml"

# Words that say what kind of place it is, not which one: ADR-F04 adds these to the search suffixes.
_MATCH_GENERIC_WORDS = (
    *_RAW_SUFFIXES,
    "and",
    "&",
    "the",
    "ltd",
    "food",
    "foods",
    "sweets",
    "bakery",
    "restaurent",
    "resturant",
    "restora",
    "এন্ড",
    "ও",
)

_HASANTA = "্"
_NUKTA = "়"
# A consonant followed by one of these has no inherent vowel.
_VOWEL_SIGNS = frozenset("ািীুূৃেৈোৌ")
# The inherent vowel is spoken before these marks: রং is "rong".
_NASALS = frozenset("ংঃঁ")
_CONSONANTS = frozenset(chr(c) for c in range(0x0995, 0x09BA)) | {"ৎ"}  # ক..হ, ৎ
# A consonant with a nukta (ড়, ঢ়, য়), which the normalizer leaves as two code points.
_NUKTA_FORMS = {k[0]: v for k, v in BN_TRANSLIT.items() if len(k) == 2 and k[1] == _NUKTA}


@dataclass(frozen=True)
class NameKeys:
    key_en: str | None
    key_bn: str | None
    roman_en: str | None
    roman_bn: str | None


@cache
def _generic_words() -> frozenset[str]:
    return frozenset(filter(None, map(normalize_text, _MATCH_GENERIC_WORDS)))


@cache
def _area_names() -> tuple[tuple[str, ...], ...]:
    """Each area alias as its words, longest first, so "old dhaka" goes before "dhaka"."""
    entries = yaml.safe_load(AREA_ALIASES_PATH.read_text(encoding="utf-8"))
    names = {tuple(normalize_text(n).split()) for e in entries for n in e["names"]}
    return tuple(sorted(filter(None, names), key=len, reverse=True))


def _key(name: str | None) -> str | None:
    """The name's words without generic words and area names, or None when nothing is left."""
    words = [w for w in normalize_text(name).split() if w not in _generic_words()]
    for area in _area_names():
        n = len(area)
        i = 0
        while i + n <= len(words):
            if tuple(words[i : i + n]) == area:
                del words[i : i + n]
            else:
                i += 1
    return " ".join(words) or None


def romanize_for_matching(text: str) -> str:
    """Like the search romanisation, but a consonant with no vowel sign or hasanta is followed by
    the inherent vowel "o", except at the end of a word: বনফুল is "bonoful"."""
    out: list[str] = []
    i = 0
    while i < len(text):
        ch = text[i]
        nxt = text[i + 1] if i + 1 < len(text) else ""
        if ch in _CONSONANTS:
            if nxt == _NUKTA and ch in _NUKTA_FORMS:
                out.append(_NUKTA_FORMS[ch])
                i += 1
                nxt = text[i + 1] if i + 1 < len(text) else ""
            else:
                out.append(BN_TRANSLIT.get(ch, ""))
            ends_word = not nxt or not ("ঀ" <= nxt <= "৿")
            if ch != "ৎ" and nxt not in _VOWEL_SIGNS and nxt != _HASANTA and not ends_word:
                out.append("o")
        elif ch in BN_TRANSLIT:
            out.append(BN_TRANSLIT[ch])
        elif ch == _NUKTA:
            pass
        elif ch.isalnum() or ch.isspace():
            out.append(ch)
        else:
            out.append(" ")
        i += 1
    return " ".join("".join(out).split())


def name_keys(name_en: str | None, name_bn: str | None) -> NameKeys:
    key_en, key_bn = _key(name_en), _key(name_bn)
    return NameKeys(
        key_en=key_en,
        key_bn=key_bn,
        roman_en=romanize_for_matching(key_en) if key_en else None,
        roman_bn=romanize_for_matching(key_bn) if key_bn else None,
    )


# Several numbers in one tag are separated like this; the first one that parses is used.
_PHONE_SEPARATORS = re.compile(r"[;,/]")
# A Bangladeshi number that starts 09 is a shared, nationwide hotline (+8809...).
_HOTLINE_PREFIX = "+8809"
# 16xxx and the like: a short code, which a chain shares across its branches.
_SHORT_CODE_DIGITS = 5


@dataclass(frozen=True)
class Phone:
    e164: str
    # False for a hotline or short code, which branches of one chain share.
    can_be_unique: bool


def phone_e164(*raw_values: str | None) -> Phone | None:
    """The first number in these tag values that parses as a Bangladeshi or international number."""
    for raw in raw_values:
        for part in _PHONE_SEPARATORS.split(raw or ""):
            try:
                number = phonenumbers.parse(part, "BD")
            except phonenumbers.NumberParseException:
                continue
            national = phonenumbers.national_significant_number(number)
            if not national:
                continue
            e164 = phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)
            short = len(national) <= _SHORT_CODE_DIGITS
            return Phone(e164, can_be_unique=not short and not e164.startswith(_HOTLINE_PREFIX))
    return None
