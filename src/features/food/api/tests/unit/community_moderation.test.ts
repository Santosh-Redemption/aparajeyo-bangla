// S10: what the text of a post or a reply may hold, and who decides about it (contract v0.7 §2.7, ADR-F12).
import { customJudge, JudgeError, type JudgeRequest, type JudgeResult } from "thamen-bhai/ai";
import { describe, expect, test } from "vitest";
import { checkContact, createItemModerator, type ItemKind, type ItemTexts } from "../../community_moderation";

const PHONE = "01700-000000";
const LINK = "https://www.facebook.com/cakesbyrima";
const item = (texts: Partial<ItemTexts> = {}): ItemTexts => ({ title: null, body: null, authorName: null, ...texts });

describe("checkContact", () => {
  const check = (kind: ItemKind, texts: Partial<ItemTexts>) => checkContact(kind, item(texts), true);
  const refused = (problem: string) => ({ problem });
  const ACCEPTED = { problem: null, hasContactDetails: true };
  const KINDS = ["question", "request", "discussion", "reply"] as const;

  test.each([
    ["question", refused("COMMUNITY_PHONE_NOT_ALLOWED")],
    ["discussion", refused("COMMUNITY_PHONE_NOT_ALLOWED")],
    ["request", ACCEPTED],
    ["reply", ACCEPTED],
  ] as const)("c3 a phone number in the body of a %s", (kind, answer) => {
    expect(check(kind, { body: `Call ${PHONE}` })).toEqual(answer);
  });

  test.each(KINDS)("c3 the body of a %s may have an allowed link, and no other", (kind) => {
    expect(check(kind, { body: `See ${LINK}` })).toEqual(ACCEPTED);
    expect(check(kind, { body: "See https://example.com" })).toEqual(refused("COMMUNITY_LINK_NOT_ALLOWED"));
  });

  test.each(KINDS)("c3 the title and the name of a %s may have neither", (kind) => {
    for (const field of ["title", "authorName"] as const) {
      expect(check(kind, { [field]: `Cakes ${PHONE}` })).toEqual(refused("COMMUNITY_PHONE_NOT_ALLOWED"));
      expect(check(kind, { [field]: `Cakes ${LINK}` })).toEqual(refused("COMMUNITY_LINK_NOT_ALLOWED"));
    }
  });

  test.each([
    ["request", `Call ${PHONE}`],
    ["reply", `Call ${PHONE}`],
    ["question", LINK],
    ["request", LINK],
    ["discussion", LINK],
    ["reply", LINK],
  ] as const)("c4 a %s with contact details needs the confirmation: %s", (kind, body) => {
    expect(checkContact(kind, item({ body }), false)).toEqual(refused("CONTACT_ACK_REQUIRED"));
  });

  test("c4 text without contact details needs no confirmation", () => {
    expect(checkContact("request", item({ title: "Cake for 1,200 taka", body: "2 pounds" }), false))
      .toEqual({ problem: null, hasContactDetails: false });
  });
});

describe("moderateItem", () => {
  function fakeJudge(answer: JudgeResult | Error) {
    const requests: JudgeRequest[] = [];
    const judge = customJudge("fake:judge", (request) => {
      requests.push(request);
      if (answer instanceof Error) throw answer;
      return answer;
    });
    return { requests, moderator: createItemModerator({ judges: [judge] }) };
  }

  const ALLOW: JudgeResult = { violation: false, confidence: 0.9, reason: "an order" };
  const REVIEW: JudgeResult = { violation: true, confidence: 0.6, reason: "asks for an advance" };
  const BLOCK: JudgeResult = { violation: true, confidence: 0.95, reason: "a scam" };

  test("c5 the Judge reads every field in one call, with [phone] and [link] instead of the contact details", async () => {
    const { moderator, requests } = fakeJudge(ALLOW);

    await moderator.moderateItem(item({
      title: "Looking for a home baker", body: `Call ০১৭০০-০০০০০০ or ${LINK}`, authorName: "Rahim",
    }));

    expect(requests).toHaveLength(1);
    const [request] = requests;
    for (const text of ["Looking for a home baker", "Call [phone] or [link]", "Rahim"]) expect(request!.text).toContain(text);
    expect(JSON.stringify(request)).not.toMatch(/০১৭|01700|cakesbyrima/);
  });

  test("c5 the Judge is told about home-cooked orders, the placeholders and scams", async () => {
    const { moderator, requests } = fakeJudge(ALLOW);

    await moderator.moderateItem(item({ body: "Who sells pitha?" }));

    const { system } = requests[0]!.messages;
    for (const text of ["home-cooked", "[phone]", "[link]", "advance payment"]) expect(system).toContain(text);
  });

  test.each([
    [ALLOW, "allow"],
    [REVIEW, "review"],
    [BLOCK, "block"],
  ] as const)("c6 the Judge decides (%#)", async (answer, action) => {
    const result = await fakeJudge(answer).moderator.moderateItem(item({ body: "Send the advance first" }));

    expect(result).toEqual({
      action,
      audit: { source: "ai", category: null, confidence: answer.confidence, reason: answer.reason, judge: "fake:judge", degraded: null },
    });
  });

  test("c6 without an answer the item is allowed, and the audit says why", async () => {
    const { moderator } = fakeJudge(new JudgeError("timeout", "too slow"));

    expect(await moderator.moderateItem(item({ body: "Who sells pitha?" })))
      .toMatchObject({ action: "allow", audit: { source: "rules", degraded: "timeout" } });
  });

  test.each(["title", "body", "authorName"] as const)("c6 profanity in the %s blocks, with a Judge or without", async (field) => {
    const { moderator, requests } = fakeJudge(ALLOW);
    for (const { moderateItem } of [moderator, createItemModerator({ judges: [] })]) {
      expect((await moderateItem(item({ [field]: "fucking awful" }))).action).toBe("block");
    }
    expect(requests).toEqual([]);
  });

  test("c6 without Judges ordinary text is allowed by the rules, contact details included", async () => {
    expect(await createItemModerator({ judges: [] }).moderateItem(item({ body: `Call ${PHONE} or ${LINK}` }))).toEqual({
      action: "allow",
      audit: { source: "rules", category: null, confidence: null, reason: null, judge: null, degraded: null },
    });
  });
});
