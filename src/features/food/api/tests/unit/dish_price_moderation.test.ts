// S10: who decides about the text of a community dish price (spec v0.9 §6.1).
import { customJudge, JudgeError, type JudgeRequest, type JudgeResult } from "thamen-bhai/ai";
import { expect, test } from "vitest";
import { createDishPriceModerator } from "../../dish_price_moderation";

function fakeJudge(answer: JudgeResult | Error) {
  const requests: JudgeRequest[] = [];
  const judge = customJudge("fake:judge", (request) => {
    requests.push(request);
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { requests, moderator: createDishPriceModerator({ judges: [judge] }) };
}

const ALLOW: JudgeResult = { violation: false, confidence: 0.9, reason: "a dish" };
const dish = { name: "Kacchi Biryani", option: "Half" };

test("c3 the Judge reads the name and the option in one call, with the context and the policy of a menu", async () => {
  const { moderator, requests } = fakeJudge(ALLOW);

  await moderator.moderateDish(dish);

  expect(requests).toHaveLength(1);
  const asked = JSON.stringify(requests[0]);
  expect(asked).toContain(String.raw`Dish: Kacchi Biryani\nOption: Half`);
  for (const ours of [
    "the name and portion of one menu item at a restaurant or food stall in Bangladesh, in Bangla, English or Banglish",
    "dish and drink names", "portion sizes", "brand names of drinks", "numbers that are part of a dish name",
    "anything that is not a food or drink item", "advertising", "abuse", "personal names or details",
  ]) expect(asked).toContain(ours);
});

test("c3 a dish without an option is one line", async () => {
  const { moderator, requests } = fakeJudge(ALLOW);

  await moderator.moderateDish({ name: "Borhani", option: null });

  expect(JSON.stringify(requests[0])).toContain("Dish: Borhani");
  expect(JSON.stringify(requests[0])).not.toContain("Option:");
});

test.each([
  ["allow", { violation: false, confidence: 0.9, reason: "a dish" }],
  ["review", { violation: true, confidence: 0.6, reason: "maybe an ad" }],
  ["block", { violation: true, confidence: 0.95, reason: "an ad" }],
] as const)("c3 %s, with the Judge's audit", async (action, answer) => {
  const { moderator } = fakeJudge(answer);

  expect(await moderator.moderateDish(dish)).toMatchObject({
    action, audit: { source: "ai", judge: "fake:judge", confidence: answer.confidence, degraded: null },
  });
});

test("c3 without an answer the dish is allowed, and the audit says why; the rules still hold", async () => {
  const { moderator } = fakeJudge(new JudgeError("timeout", "down"));

  expect(await moderator.moderateDish(dish)).toMatchObject({ action: "allow", audit: { degraded: expect.any(String) } });
  expect((await moderator.moderateDish({ name: "motherfucker biryani", option: null })).action).toBe("block");
});

test("c3 without Judges the rules decide, in the name and in the option, in Bangla, Banglish and English", async () => {
  const moderator = createDishPriceModerator({ judges: [] });

  for (const text of ["motherfucker", "খানকির পোলা", "khankir pola", "m o t h e r f u c k e r"]) {
    expect((await moderator.moderateDish({ name: text, option: null })).action, text).toBe("block");
    expect((await moderator.moderateDish({ name: "Kacchi", option: text })).action, text).toBe("block");
  }
});

test("c3 the rules take no ordinary dish for abuse", async () => {
  const moderator = createDishPriceModerator({ judges: [] });
  const dishes = [
    "Chicken 65", "7 Up", "Coke 250ml", "1.5L", "Set Menu 2", "Burger 2pc", "Kacchi Biryani", "Tehari", "Morog Polao",
    "Shutki Bhorta", "Begun Bhorta", "Beef Bhuna", "Chicken Breast", "Duck Bhuna", "Magur Mach", "Pabda Mach",
    "Chingri Malai Curry", "Rupchanda Fry", "Shik Kabab", "Chap", "Luchi", "Dal Puri", "Fuchka", "Chotpoti", "Jhalmuri",
    "Piyaju", "Momo", "Shawarma", "Pasta", "Wonton", "Dosa", "Idli", "Chomchom", "Kalojam", "Payesh", "Doodh Cha",
    "Lassi", "Borhani", "Spicy Wings", "Hot Dog", "Crispy Thigh", "Mojo", "Paya", "Nihari", "Boti Kabab",
    "কাচ্চি বিরিয়ানি", "শুঁটকি ভর্তা", "চিংড়ি মালাইকারি", "মাগুর মাছ", "হাঁসের মাংস", "চটপটি", "ফুচকা", "দুধ চা",
    "মুরগির রান", "গরুর ভুড়ি", "রসগোল্লা", "১/২ প্লেট", "পুঁটি মাছ", "বোয়াল মাছ", "মগজ ভুনা", "শিক কাবাব",
  ];
  const refused = [];
  for (const name of dishes) if ((await moderator.moderateDish({ name, option: "Half" })).action !== "allow") refused.push(name);
  expect(refused).toEqual([]);
});
