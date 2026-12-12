import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchCategorySynonyms } from "../../category_synonyms";
import { normalizeSearchQuery, wordSimilarity } from "../../search_text";

describe("search_text normalization and trigram similarity", () => {
  it("normalizes trimming, internal whitespace, case, zero-width chars, and NFC Bangla", () => {
    assert.equal(normalizeSearchQuery("  Lalbagh \t Fort \n "), "lalbagh fort");
    assert.equal(normalizeSearchQuery(""), null);
    assert.equal(normalizeSearchQuery("   \t\n  "), null);
    assert.equal(normalizeSearchQuery("\u200B\u200C\uFEFF"), null);
    assert.equal(normalizeSearchQuery("কক্স\u200Cবাজার"), "কক্সবাজার");

    // Decomposed ঢ় / ড় / য় should compose identically to NFC forms.
    const decomposedPahar = "\u09AA\u09BE\u09B9\u09BE\u09A1\u09BC";
    const composedPahar = "পাহাড়";
    assert.equal(normalizeSearchQuery(decomposedPahar), composedPahar);
  });

  it("computes wordSimilarity cleanly in [0, 1]", () => {
    assert.equal(wordSimilarity("", "ratargul"), 0);
    assert.equal(wordSimilarity("ratargul", ""), 0);
    assert.equal(wordSimilarity("ratargul", "Ratargul Swamp Forest"), 1);
    assert.equal(
      wordSimilarity("রাতারগুল", "রাতারগুল সোয়াম্প ফরেস্ট"),
      1,
    );

    const partial = wordSimilarity("lalbag", "Lalbagh Fort");
    assert.ok(partial >= 0.3 && partial < 1, `unexpected score ${partial}`);
    assert.equal(wordSimilarity("glacier", "Nilgiri Hills"), 0);
  });
});

describe("category_synonyms bilingual matching", () => {
  it("matches English, Bangla (composed/decomposed), and Banglish terms to TravelCategory", () => {
    assert.deepEqual(matchCategorySynonyms("forest"), ["forest_wildlife"]);
    assert.deepEqual(matchCategorySynonyms("Sea Beach"), ["beach_coast"]);
    assert.deepEqual(matchCategorySynonyms("সৈকত"), ["beach_coast"]);
    assert.deepEqual(matchCategorySynonyms("সমুদ্র সৈকত"), ["beach_coast"]);
    assert.deepEqual(matchCategorySynonyms("মসজিদ"), ["religious_cultural"]);
    assert.deepEqual(matchCategorySynonyms("\u09AA\u09BE\u09B9\u09BE\u09A1\u09BC"), [
      "hill_nature",
    ]);
    assert.deepEqual(matchCategorySynonyms("jhorna"), ["hill_nature"]);
    assert.deepEqual(matchCategorySynonyms("dwip"), ["island"]);
    assert.deepEqual(matchCategorySynonyms("জমিদার বাড়ি"), [
      "heritage_historical",
    ]);
  });

  it("matches tokens deterministically and ignores unrelated or 'other' terms", () => {
    assert.deepEqual(matchCategorySynonyms("sylhet forest"), ["forest_wildlife"]);
    assert.deepEqual(matchCategorySynonyms("river island"), [
      "island",
      "river_haor",
    ]);
    assert.deepEqual(matchCategorySynonyms("beach_coast"), ["beach_coast"]);
    assert.deepEqual(matchCategorySynonyms("beach coast"), ["beach_coast"]);
    assert.deepEqual(matchCategorySynonyms("other"), []);
    assert.deepEqual(matchCategorySynonyms("Lalbagh"), []);
    assert.deepEqual(matchCategorySynonyms("glacier"), []);
  });
});
