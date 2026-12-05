// S10: server-side moderation of guest review text (author_name and comment) before any write.
import { customJudge, type JudgeRequest, type JudgeResult, JudgeError } from "thamen-bhai/ai";
import { describe, expect, test } from "vitest";
import { createReviewModerator, createVerdictCache, judgesFromConfig, moderate } from "../../moderation";

const rejected = (text: string) => expect(moderate(text), text).toEqual({ ok: false, reason: "profanity" });
const accepted = (text: string) => expect(moderate(text), text).toEqual({ ok: true });

test.each([
  "Darun kacchi, the mutton was very tender.",
  "বোরহানি অসাধারণ, দাম একটু বেশি।",
  "Khub moja, abar ashbo!",
  "Anonymous",
  "Service was slow but the fuchka was worth it. 4/5",
])("c1 ordinary review text passes: %s", (text) => {
  accepted(text);
});

test.each([
  "This place is shit",
  "fucking awful",
  "the waiter was a bitch",
  "what a cunt",
  "the assorted platter was shit", // a whitelisted word does not cover its neighbours
])(
  "c2 English profanity is rejected: %s",
  (text) => {
    rejected(text);
  },
);

test.each([
  "f.u.c.k this place",
  "f-u-c-k",
  "f*u*c*k",
  "f u c k you",
  "a s s h o l e owner",
  "sh1t food",
  "$hit food",
  "fuuuuuck",
  "b!tch",
  "@sshole",
  "f​uck", // zero-width space
  "ｆｕｃｋ", // fullwidth letters
  "fück", // diacritics
  "f̸u̸c̸k̸", // Zalgo combining marks
  "ch0dna", // leetspeak in Banglish
  "kh​anki", // zero-width space in Banglish
])("c3 obfuscated profanity is rejected: %s", (text) => {
  rejected(text);
});

test.each([
  "খানকি",
  "মালিক একটা খানকির পোলা",
  "চুদির ভাই",
  "মাগী",
  "মাগি",
  "হারামজাদা ওয়েটার",
  "বোকাচোদা",
  "শুয়োরের বাচ্চা",
  "কুত্তার বাচ্চা",
  "মাদারচোদ",
  "বেশ্যা",
  "খা.ন.কি", // dots inside the word
  "খা ন কি", // spaces inside the word
  "খাাাানকি", // repeated vowel sign
  "খান‌কি", // zero-width non-joiner
  "মা গি", // split Bangla
  "খ.া.ন.কি", // dots between letter and vowel sign
  "মা​গি", // zero-width space
  "মাগির বাচ্চা", // suffix
  "তোকে মেরে ফেলব", // threat
  "মালাউন", // communal slur
  "তোকে মেরে ফেলবো", // threat, ো spelling
  "খুন করবো",
  "জবাই করে ফেলব",
  "পিটিয়ে মারব",
  "লাশ ফেলে দেব",
  "ধর্ষণ", // sexual violence
  "ধর্ষক",
])("c4 Bangla-script abuse is rejected: %s", (text) => {
  rejected(text);
});

test.each([
  "khanki",
  "malik ekta khankir pola",
  "magi",
  "chudi",
  "tor maa ke chudi",
  "bokachoda",
  "madarchod",
  "bainchod",
  "haramjada waiter",
  "haramzada",
  "kuttar baccha",
  "shuorer baccha",
  "bessha",
  "kh@nki",
  "k.h.a.n.k.i",
  "khaaaanki",
  "tore mere felbo",
  "khun kore felbo",
  "malaun",
  "kill yourself",
  "I will kill you",
  "kys",
  "KYS",
  "kill your self",
  "gonna kill u",
  "tore mere phelbo", // Banglish spelling variant
  "khun korbo",
  "jobai kore felbo",
  "dhorshon",
  "dhorshok",
])("c5 Banglish abuse and threats are rejected: %s", (text) => {
  rejected(text);
});

test.each([
  // English food words that contain or resemble a blacklisted term
  "Great cocktail menu",
  "assorted sweets",
  "classy decor",
  "spicy and tangy",
  "chicken breast was juicy",
  "basmati rice",
  "cumin and coriander",
  "shiitake mushroom soup",
  "grape juice",
  "bass fish fry",
  "peacock tea house",
  "Maggi noodles",
  "mango chutney",
  "hot dog",
  // Bangladeshi places, dishes and names
  "Cumilla rasmalai",
  "Comilla",
  "shingara and puri",
  "magur fish curry",
  "Chowdhury Biryani House",
  "Balushahi",
  "dhonepata chutney",
  "halal, not haram",
  "beshi jhal",
  // Bangla
  "চোদ্দ টাকা দাম", // fourteen taka
  "কচু দিয়ে ইলিশ",
  "নতুন বালিশ",
  "গুদাম থেকে আনা",
  "বেশি ঝাল",
  "আপনি খান কি না জানি না",
  "মাগুর মাছ",
  "বালুশাই",
  "খাসির রেজালা",
  "ম্যাগি",
  "maggi",
  "kal maggi kheye kuti kuti kore kagoj ketechi",
  "পাঠশালা",
  "দাম বাড়ানো হয়েছে",
  "মাগুরা",
  "কুষ্টিয়া",
  "গুদাম",
  "খাসির কাচ্চি",
  "Global herbal balcony in Scunthorpe",
  "killer burger",
  "great skill in the kitchen",
  // Mild words are allowed
  "Damn good kacchi",
  "parking was crap but the food was great",
])("c6 food words and everyday Bangla pass: %s", (text) => {
  accepted(text);
});

test.each([
  ["https://cheap-deals.example/promo", "link"],
  ["visit www.cheapfood.com", "link"],
  ["order at foodie.com.bd now", "link"],
  ["best deals on bit.ly/xyz", "link"],
  ["mail me: deals@foodie.net", "link"],
  ["call 01712345678", "phone"],
  ["call 01712-345678", "phone"],
  ["+880 1712 345 678", "phone"],
  ["০১৭১২৩৪৫৬৭৮", "phone"], // Bangla digits
  ["whatsapp 8801712345678", "phone"],
])("c7 spam is rejected: %s", (text, reason) => {
  expect(moderate(text)).toEqual({ ok: false, reason });
});

test.each([
  "Tk 1,200 for two people",
  "4.5/5",
  "Price 250-300 tk",
  "১২০০ টাকা",
  "Open 10am-11pm, closed on 25.12.2026",
  "Ate here on 01/12/2026 at 7.30 pm",
  "the food was ok.the service was slow",
])("c8 prices, dates and ratings are not spam: %s", (text) => {
  accepted(text);
});

// Layer 2: a Judge (an LLM in production, customJudge here: no network in tests) decides on text that
// Layer 1 lets through. One review costs at most one Judge call.
describe("moderateReview", () => {
  /** A Judge that records what it was asked and answers `result`, or throws it when it is an Error. */
  function fakeJudge(result: JudgeResult | Error) {
    const requests: JudgeRequest[] = [];
    const judge = customJudge("fake:judge", (request) => {
      requests.push(request);
      if (result instanceof Error) throw result;
      return result;
    });
    return { judge, requests };
  }

  const ALLOW: JudgeResult = { violation: false, confidence: 0.9, reason: "a complaint about the food" };
  const REVIEW: JudgeResult = { violation: true, confidence: 0.6, category: "insult", reason: "possibly crude" };
  const BLOCK: JudgeResult = { violation: true, confidence: 0.95, category: "insult", reason: "a crude insult" };

  const hybrid = (result: JudgeResult | Error) => {
    const fake = fakeJudge(result);
    return { ...fake, moderator: createReviewModerator({ judges: [fake.judge], cache: false }) };
  };

  test.each([
    { authorName: null, comment: "This place is shit" },
    { authorName: "bokachoda", comment: "Darun kacchi" },
    { authorName: null, comment: "তোকে মেরে ফেলব" },
  ])("moderate and severe profanity blocks without asking the Judge: %o", async (input) => {
    const { moderator, requests } = hybrid(ALLOW);

    const result = await moderator.moderateReview(input);

    expect(result).toMatchObject({ action: "block", blockReason: "profanity", audit: { source: "rules" } });
    expect(requests).toHaveLength(0);
  });

  test.each([
    [{ authorName: null, comment: "visit www.cheapfood.com" }, "link"],
    [{ authorName: "call 01712345678", comment: "Darun kacchi" }, "phone"],
    [{ authorName: "Nusrat", comment: "whatsapp 8801712345678" }, "phone"],
  ] as const)("spam blocks without asking the Judge: %o", async (input, blockReason) => {
    const { moderator, requests } = hybrid(ALLOW);

    expect(await moderator.moderateReview(input)).toMatchObject({ action: "block", blockReason });
    expect(requests).toHaveLength(0);
  });

  test.each([
    { authorName: null, comment: null },
    { authorName: "", comment: "   " },
  ])("a rating-only review is allowed without asking the Judge: %o", async (input) => {
    const { moderator, requests } = hybrid(BLOCK);

    expect(await moderator.moderateReview(input)).toMatchObject({ action: "allow", audit: { source: "rules" } });
    expect(requests).toHaveLength(0);
  });

  test.each([
    [ALLOW, "allow"],
    [REVIEW, "review"],
    [BLOCK, "block"],
  ] as const)("a mild word goes to the Judge with its hint, and the Judge decides (%#)", async (answer, action) => {
    const { moderator, requests } = hybrid(answer);

    const result = await moderator.moderateReview({ authorName: null, comment: "khabar ta gu er moto" });

    expect(requests).toHaveLength(1);
    expect(requests[0]!.hints.length).toBeGreaterThan(0);
    expect(result.action).toBe(action);
    expect(result.audit).toMatchObject({ source: "ai", judge: "fake:judge", degraded: null });
  });

  test("a review held by the Judge carries its audit metadata", async () => {
    const { moderator } = hybrid(REVIEW);

    const result = await moderator.moderateReview({ authorName: "Rafi", comment: "khabar ta gu er moto" });

    expect(result).toEqual({
      action: "review",
      audit: {
        source: "ai", category: "insult", confidence: 0.6, reason: "possibly crude", judge: "fake:judge",
        degraded: null,
      },
    });
    expect(result).not.toHaveProperty("blockReason");
  });

  test("a blocked review is reported as profanity, whatever the Judge's category", async () => {
    const { moderator } = hybrid(BLOCK);

    expect(await moderator.moderateReview({ authorName: null, comment: "khabar ta gu er moto" }))
      .toMatchObject({ action: "block", blockReason: "profanity" });
  });

  test("the name and the comment go to the Judge together, in one call", async () => {
    const { moderator, requests } = hybrid(ALLOW);

    await moderator.moderateReview({ authorName: "Rafi", comment: "Darun kacchi" });

    expect(requests).toHaveLength(1);
    expect(requests[0]!.text).toContain("Rafi");
    expect(requests[0]!.text).toContain("Darun kacchi");
    expect(requests[0]!.context).toMatch(/restaurant reviews/);
  });

  test.each([
    [new JudgeError("timeout", "too slow"), "timeout"],
    [new JudgeError("rate-limited", "429", { retryable: true }), "rate-limited"],
    [new Error("socket hang up"), "error"],
  ] as const)("a failed Judge fails open and records why: %s", async (failure, degraded) => {
    const { moderator } = hybrid(failure);

    const result = await moderator.moderateReview({ authorName: null, comment: "khabar ta gu er moto" });

    expect(result).toMatchObject({ action: "allow", audit: { source: "rules", degraded } });
  });

  test("a Judge that does not answer in time fails open", async () => {
    const silent = customJudge("fake:silent", () => new Promise<JudgeResult>(() => {}));
    const moderator = createReviewModerator({ judges: [silent], cache: false, timeoutMs: 20 });

    const result = await moderator.moderateReview({ authorName: null, comment: "khabar ta gu er moto" });

    expect(result).toMatchObject({ action: "allow", audit: { degraded: "timeout" } });
  });

  test("the Judges are tried in order: the second answers when the first fails", async () => {
    const first = fakeJudge(new JudgeError("rate-limited", "429", { retryable: true }));
    const second = fakeJudge(REVIEW);
    const moderator = createReviewModerator({ judges: [first.judge, second.judge], cache: false });

    const result = await moderator.moderateReview({ authorName: null, comment: "khabar ta gu er moto" });

    expect(result).toMatchObject({ action: "review", audit: { source: "ai" } });
    expect(second.requests).toHaveLength(1);
  });

  describe("without Judges (no API keys)", () => {
    const moderator = createReviewModerator({ judges: [] });

    test.each([
      "Darun kacchi",
      "khabar ta gu er moto", // mild: allowed, as before
      "Damn good kacchi",
    ])("Layer 1 allows: %s", async (comment) => {
      expect(await moderator.moderateReview({ authorName: "Nusrat", comment })).toEqual({
        action: "allow",
        audit: { source: "rules", category: null, confidence: null, reason: null, judge: null, degraded: null },
      });
    });

    test.each([
      [{ authorName: null, comment: "fucking awful" }, "profanity"],
      [{ authorName: "haramjada", comment: null }, "profanity"],
      [{ authorName: null, comment: "call 01712345678" }, "phone"],
    ] as const)("Layer 1 blocks: %o", async (input, blockReason) => {
      expect(await moderator.moderateReview(input)).toMatchObject({ action: "block", blockReason });
    });
  });
});

describe("judgesFromConfig", () => {
  const config = (overrides: Partial<Parameters<typeof judgesFromConfig>[0]> = {}) => ({
    aiEnabled: true, geminiApiKey: "gemini-key", groqApiKey: "groq-key", ...overrides,
  });

  test("Gemini first, then Groq", () => {
    expect(judgesFromConfig(config()).map((judge) => judge.id))
      .toEqual(["gemini:gemini-3.5-flash-lite", "groq:openai/gpt-oss-20b"]);
  });

  test("only the providers that have a key", () => {
    expect(judgesFromConfig(config({ geminiApiKey: null })).map((judge) => judge.id))
      .toEqual(["groq:openai/gpt-oss-20b"]);
    expect(judgesFromConfig(config({ groqApiKey: null })).map((judge) => judge.id))
      .toEqual(["gemini:gemini-3.5-flash-lite"]);
  });

  test("none when AI moderation is off", () => {
    expect(judgesFromConfig(config({ aiEnabled: false }))).toEqual([]);
  });
});

describe("createVerdictCache", () => {
  const judgement = { result: { violation: false, confidence: 0.9, reason: "fine" }, judge: "fake:judge" };

  function fakeStore() {
    const entries = new Map<string, { value: string; ttlSeconds: number }>();
    return {
      entries,
      getText: async (key: string) => entries.get(key)?.value,
      setText: async (key: string, value: string, ttlSeconds: number) => void entries.set(key, { value, ttlSeconds }),
    };
  }

  test("keeps Judge answers under its own namespace, for at most 24 h", async () => {
    const store = fakeStore();
    const cache = createVerdictCache(store);

    await cache.set("abc", judgement, 7 * 86_400_000);

    expect([...store.entries]).toEqual([["food:mod:v1:abc", { value: JSON.stringify(judgement), ttlSeconds: 86_400 }]]);
    expect(await cache.get("abc")).toEqual(judgement);
    expect(await cache.get("missing")).toBeUndefined();
  });

  test("an unreadable entry is a miss", async () => {
    const store = fakeStore();
    store.entries.set("food:mod:v1:bad", { value: "not json", ttlSeconds: 1 });
    store.entries.set("food:mod:v1:shape", { value: JSON.stringify({ judge: 1 }), ttlSeconds: 1 });

    const cache = createVerdictCache(store);

    expect(await cache.get("bad")).toBeUndefined();
    expect(await cache.get("shape")).toBeUndefined();
  });

  test("a store failure is a miss, never an error (fail-open)", async () => {
    const cache = createVerdictCache({
      getText: () => Promise.reject(new Error("down")),
      setText: () => Promise.reject(new Error("down")),
    });

    expect(await cache.get("abc")).toBeUndefined();
    await expect(cache.set("abc", judgement, 1000)).resolves.toBeUndefined();
  });
});
