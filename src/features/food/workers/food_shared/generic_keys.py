"""Match keys that name no one place: "biryani", "heaven", "dhaka" (Guide §9.2 rule 4)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import yaml

from food_shared.bangla_norm import normalize_text

GENERIC_KEYS_PATH = Path(__file__).resolve().parent / "generic_match_keys.yaml"


@dataclass(frozen=True)
class KeyFilter:
    """Which match keys are too common to be evidence, and what is left of a key once its common
    words are removed."""

    keys: frozenset[str] = frozenset()
    words: frozenset[str] = frozenset()

    def is_generic_word(self, word: str) -> bool:
        return word in self.words or word.isdigit()

    def distinctive(self, key: str) -> str:
        """The key without its common words, or "" when it is made of nothing else."""
        return _distinctive(self, key)

    def is_generic(self, key: str) -> bool:
        return not self.distinctive(key)

    def with_words(self, more: Iterable[str]) -> KeyFilter:
        """The same filter that also treats these normalized words, such as area names, as
        common."""
        return KeyFilter(self.keys, self.words | frozenset(more))


@cache  # every place is asked about once per piece of text
def _distinctive(keys: KeyFilter, key: str) -> str:
    if key in keys.keys:
        return ""
    return " ".join(word for word in key.split() if not keys.is_generic_word(word))


@cache
def load_key_filter() -> KeyFilter:
    """The filter of generic_match_keys.yaml."""
    content = yaml.safe_load(GENERIC_KEYS_PATH.read_text(encoding="utf-8"))
    return KeyFilter(
        keys=frozenset(filter(None, map(normalize_text, content["keys"]))),
        words=frozenset(filter(None, map(normalize_text, content["words"]))),
    )
