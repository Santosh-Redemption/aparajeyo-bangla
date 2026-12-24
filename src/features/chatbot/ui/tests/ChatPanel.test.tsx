import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { act, StrictMode } from "react";
import { ChatPanel, type ChatPanelProps } from "../ChatPanel";
import { resetConversation } from "../conversation";
import { __resetWarmupForTests, prewarmOnClientLoad } from "../warmup";
import type { Source } from "../../contract/schemas";
import { controllableStream, flush, render, sse, sseResponse, type Mounted } from "./helpers";

const BASE = "http://chat.test";
const FOOD = "http://food.test";
const HEALTH_OK = () => Response.json({ status: "ok", service: "rag_chatbot", version: "t", time: "2026-12-09T10:00:00+06:00" });

const food: Source = {
  n: 1, type: "food", id: "f00d5001-0000-4000-8000-000000000001",
  title_en: "Example Zindabazar Kacchi Ghor", title_bn: "উদাহরণ জিন্দাবাজার কাচ্চি ঘর",
  timestamp: null, district_id: "BD6091", deep_link: "/?lens=food&place=f00d5001-0000-4000-8000-000000000001",
  attribution: "© OpenStreetMap contributors (ODbL), Overture Maps",
  category: "restaurant", rating: 4.5, dataset_version: "2026-11-30",
};

const alert: Source = {
  n: 1, type: "alert", id: "a1e7c0de-0000-4000-8000-000000000007",
  title_en: "Flash flood warning", title_bn: "আকস্মিক বন্যার সতর্কতা",
  timestamp: "2026-12-10T06:00:00+06:00", district_id: "BD6091", deep_link: "/?alert=a1e7c0de-0000-4000-8000-000000000007",
  attribution: "Flood Forecasting Centre",
  severity: "severe", pinned: true, expires_at: "2026-12-11T06:00:00+06:00",
};

const done = (extra: Record<string, unknown> = {}) => ({
  outcome: "answered", refusal_reason: null, clarification: null, answer_lang: "en",
  provider: "gemini", model: "m", fallback_used: false, usage: { llm_calls: 2, input_tokens: 1, output_tokens: 1 },
  ...extra,
});

/** Routes fetch: /health resolves per `health`, Food health per `food`, chat POSTs take queued responses. */
function installFetch(opts: { health?: () => Promise<Response>; food?: () => Promise<Response> } = {}) {
  const chatBodies: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const queue: Array<() => Response | Promise<Response>> = [];
  const calls = { health: 0, food: 0, foodInit: undefined as RequestInit | undefined };
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url === `${BASE}/health`) {
      calls.health++;
      return opts.health ? opts.health() : HEALTH_OK();
    }
    if (url === `${FOOD}/api/v1/food/health`) {
      calls.food++;
      calls.foodInit = init;
      return opts.food ? opts.food() : new Response(null, { status: 200 });
    }
    if (url === `${BASE}/api/v1/chat`) {
      chatBodies.push(JSON.parse(String(init?.body)));
      const next = queue.shift();
      if (!next) throw new Error("no queued chat response");
      return next();
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  return { chatBodies, queue, calls, restore: () => { globalThis.fetch = original; } };
}

let mounted: Mounted | undefined;
let net: ReturnType<typeof installFetch>;

async function mount(props: Partial<ChatPanelProps> = {}) {
  mounted = await render(
    <ChatPanel lang="en" selectedDistrictPcode="BD6091" lens="food" navigate={() => {}} apiBaseUrl={BASE} foodApiBaseUrl={FOOD} {...props} />,
  );
  await flush();
  return mounted.container;
}

const q = (c: HTMLElement, sel: string) => c.querySelector(sel) as HTMLElement | null;

const CHIP = '[data-testid="source-chip"]';
const BUBBLE = '[data-testid="assistant-bubble"]';

/** Asserts that each part appears in the element's text, in this order. */
function assertInOrder(el: HTMLElement, ...parts: string[]) {
  const text = el.textContent ?? "";
  const at = parts.map((p) => text.indexOf(p));
  assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `expected ${JSON.stringify(parts)} in order in: ${text}`);
}

async function ask(c: HTMLElement, text: string) {
  const input = q(c, "textarea")! as HTMLTextAreaElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { q(c, "form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
}

beforeEach(() => { localStorage.clear(); __resetWarmupForTests(); resetConversation(); net = installFetch(); });
afterEach(async () => { await mounted?.unmount(); mounted = undefined; net.restore(); });

describe("ChatPanel streaming", () => {
  it("hides source chips while streaming, keeps inline [n] clickable, then shows chips between the text and the attribution", async () => {
    const urls: string[] = [];
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount({ navigate: (u) => urls.push(u) });
    await ask(c, "kacchi in sylhet?");

    s.push(sse("status", { state: "searching:food" }) + sse("sources", { sources: [food] }));
    await flush();
    assert.equal(q(c, CHIP), null, "no chips before the text");

    s.push(sse("delta", { text: "Kacchi Ghor [1] " }));
    await flush();
    assert.ok(q(c, BUBBLE)?.textContent?.includes("Kacchi Ghor"));
    assert.equal(q(c, CHIP), null, "no chips while text streams");
    await act(async () => q(c, '[data-testid="citation"]')!.click());
    assert.deepEqual(urls, [food.deep_link], "inline [n] works mid-stream");

    s.push(sse("delta", { text: "is popular." }) + sse("done", done()));
    s.close();
    await flush();
    assert.ok(q(c, CHIP)?.textContent?.includes("Example Zindabazar Kacchi Ghor"));
    assertInOrder(q(c, BUBBLE)!, "is popular.", "Example Zindabazar Kacchi Ghor", "OpenStreetMap contributors");
  });

  it("shows a refusal's Pinned Alert chips below its text once done, not while streaming", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    await ask(c, "kacchi in sylhet?");

    s.push(sse("sources", { sources: [alert] }) + sse("delta", { text: "I couldn't find anything. Active alert [1]." }));
    await flush();
    assert.equal(q(c, CHIP), null);

    s.push(sse("done", done({ outcome: "refused", refusal_reason: "no_results" })));
    s.close();
    await flush();
    assertInOrder(q(c, BUBBLE)!, "I couldn't find anything.", "Flash flood warning", "Flood Forecasting Centre");
  });

  it("shows chips below the replacement text after `replace`", async () => {
    net.queue.push(() => sseResponse(
      sse("sources", { sources: [food] }) + sse("delta", { text: "uncited claim" }) +
      sse("replace", { text: "No reliable source.", reason: "no_valid_citations" }) +
      sse("done", done({ outcome: "refused", refusal_reason: "no_valid_citations" })),
    ));
    const c = await mount();
    await ask(c, "q");
    assertInOrder(q(c, BUBBLE)!, "No reliable source.", "Example Zindabazar Kacchi Ghor");
  });

  it("shows chips below the partial text when the stream drops", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    await ask(c, "q");
    s.push(sse("sources", { sources: [food] }) + sse("delta", { text: "Partial ans" }));
    await flush();
    assert.equal(q(c, CHIP), null);
    s.fail();
    await flush();
    assertInOrder(q(c, BUBBLE)!, "Partial ans", "Example Zindabazar Kacchi Ghor", "OpenStreetMap contributors");
  });

  it("sends the question with Map Context and a contract-valid visitor id", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Hi!" }) + sse("done", done())));
    const c = await mount({ lang: "bn", lens: "news", selectedDistrictPcode: null });
    await ask(c, "hello");
    const body = net.chatBodies[0];
    assert.equal(body.question, "hello");
    assert.deepEqual(body.history, []);
    assert.deepEqual(body.context, { lang: "bn", selected_district_pcode: null, lens: "news" });
    assert.equal(body.visitor_id, localStorage.getItem("chat_visitor_id"));
  });

  it("navigates with the server-built deep link when a chip or an inline [n] is clicked", async () => {
    const urls: string[] = [];
    net.queue.push(() => sseResponse(sse("sources", { sources: [food] }) + sse("delta", { text: "Try [1] or [9]." }) + sse("done", done())));
    const c = await mount({ navigate: (u) => urls.push(u) });
    await ask(c, "kacchi?");
    await act(async () => q(c, '[data-testid="source-chip"]')!.click());
    await act(async () => q(c, '[data-testid="citation"]')!.click());
    assert.deepEqual(urls, [food.deep_link, food.deep_link]);
    assert.equal(c.querySelectorAll('[data-testid="citation"]').length, 1, "[9] has no Source, so it stays plain text");
  });

  it("replaces the bubble text on `replace`", async () => {
    net.queue.push(() => sseResponse(
      sse("sources", { sources: [] }) + sse("delta", { text: "uncited claim" }) +
      sse("replace", { text: "I couldn't find a reliable source for that.", reason: "no_valid_citations" }) +
      sse("done", done({ outcome: "refused", refusal_reason: "no_valid_citations" })),
    ));
    const c = await mount();
    await ask(c, "q");
    const bubble = q(c, '[data-testid="assistant-bubble"]')!;
    assert.ok(bubble.textContent?.includes("I couldn't find a reliable source for that."));
    assert.ok(!bubble.textContent?.includes("uncited claim"));
  });

  it("shows the ODbL attribution footer when a Food Source is present", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [food] }) + sse("delta", { text: "See [1]." }) + sse("done", done())));
    const c = await mount();
    await ask(c, "q");
    assert.ok(q(c, '[data-testid="attribution"]')?.textContent?.includes("OpenStreetMap contributors (ODbL)"));
  });

  it("sends the last turns as History, using the text the user saw", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "draft" }) + sse("replace", { text: "Shown text", reason: "out_of_scope" }) + sse("done", done({ outcome: "refused", refusal_reason: "out_of_scope" }))));
    for (let i = 0; i < 4; i++) net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    for (const text of ["one", "two", "three", "four", "five"]) await ask(c, text);
    assert.deepEqual(net.chatBodies[1].history, [{ role: "user", text: "one" }, { role: "assistant", text: "Shown text" }]);
    assert.equal(net.chatBodies[4].history.length, 6);
    assert.deepEqual(net.chatBodies[4].history.at(-1), { role: "assistant", text: "ok" });
    assert.deepEqual(net.chatBodies[4].history[0], { role: "user", text: "two" });
  });

  it("sends a clarification option's reply as the next question", async () => {
    const clarification = { kind: "place", options: [
      { label_en: "Sylhet district", label_bn: "সিলেট জেলা", reply: "Sylhet district", pcode: "BD6091" },
      { label_en: "Sylhet Sadar", label_bn: "সিলেট সদর", reply: "Sylhet Sadar upazila", pcode: "BD60916200" },
    ] };
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Which Sylhet?" }) + sse("done", done({ outcome: "clarified", clarification }))));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    await ask(c, "sylhet");
    const option = Array.from(c.querySelectorAll("button")).find((b) => b.textContent === "Sylhet Sadar")!;
    await act(async () => option.click());
    await flush();
    assert.equal(net.chatBodies[1].question, "Sylhet Sadar upazila");
  });
});

describe("ChatPanel source chips", () => {
  const other: Source = { ...food, n: 2, id: "f00d5001-0000-4000-8000-000000000002", title_en: "Uncited Dosa Corner", attribution: "Uncited credit" };
  const pinned: Source = { ...alert, n: 3 };
  const titles = (c: HTMLElement) => Array.from(c.querySelectorAll(CHIP), (chip) => chip.lastElementChild!.textContent);
  const footer = (c: HTMLElement) => q(c, '[data-testid="attribution"]')?.textContent ?? "";

  async function answered(sources: Source[], text: string) {
    net.queue.push(() => sseResponse(sse("sources", { sources }) + sse("delta", { text }) + sse("done", done())));
    const c = await mount();
    await ask(c, "kacchi?");
    return c;
  }

  it("shows only the cited chips once settled, and credits only those", async () => {
    const c = await answered([food, other], "Try the Ghor [1].");
    assert.deepEqual(titles(c), [food.title_en]);
    assert.ok(footer(c).includes("OpenStreetMap contributors"));
    assert.ok(!footer(c).includes("Uncited credit"), footer(c));
  });

  it("never hides a Pinned Alert chip, cited or not", async () => {
    const c = await answered([food, other, pinned], "Try the Ghor [1].");
    assert.deepEqual(titles(c), [food.title_en, pinned.title_en]);
  });

  it("shows every chip when the text cites none, crediting each Food one", async () => {
    const c = await answered([food, other], "Nothing cited here.");
    assert.deepEqual(titles(c), [food.title_en, other.title_en]);
    assert.ok(footer(c).includes("Uncited credit"), footer(c));
  });

  it("credits only what is already cited while the text streams", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    await ask(c, "kacchi?");
    s.push(sse("sources", { sources: [food, other] }) + sse("delta", { text: "Thinking" }));
    await flush();
    assert.equal(footer(c), "");
    s.push(sse("delta", { text: " of the Ghor [1]." }));
    await flush();
    assert.ok(footer(c).includes("OpenStreetMap contributors"));
    assert.ok(!footer(c).includes("Uncited credit"), footer(c));
    s.push(sse("done", done()));
    s.close();
    await flush();
    assert.deepEqual(titles(c), [food.title_en]);
  });
});

const button = (c: HTMLElement, label: string) => Array.from(c.querySelectorAll("button")).find((b) => b.textContent === label);

describe("ChatPanel stop and retry", () => {
  it("swaps Send for Stop while answering, keeps the partial text, and Retry sends the same request", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Full answer." }) + sse("done", done())));
    const c = await mount();
    assert.equal(q(c, '[data-testid="chat-stop"]'), null, "no Stop before a question");
    await ask(c, "q");
    s.push(sse("sources", { sources: [] }) + sse("delta", { text: "Partial ans" }));
    await flush();

    const stop = q(c, '[data-testid="chat-stop"]')!;
    assert.equal(stop.getAttribute("type"), "button");
    assert.ok(stop.classList.contains("min-h-[44px]"), stop.className);
    const send = q(c, 'button[type="submit"]') as HTMLButtonElement;
    assert.ok(send && send.disabled && send.classList.contains("hidden"), "Send stays mounted for the companion");

    await act(async () => stop.click());
    await flush();
    assert.equal(q(c, BUBBLE)!.getAttribute("data-phase"), "stopped");
    assertInOrder(q(c, BUBBLE)!, "Partial ans", "Stopped.", "Retry");
    assert.equal(q(c, '[data-testid="chat-stop"]'), null);
    assert.ok(!q(c, 'button[type="submit"]')!.classList.contains("hidden"));

    await act(async () => button(c, "Retry")!.click());
    await flush();
    assert.deepEqual(net.chatBodies[1], net.chatBodies[0]);
    assert.ok(q(c, BUBBLE)!.textContent?.includes("Full answer."));
    assert.equal(c.querySelectorAll(BUBBLE).length, 1);
  });

  it("stops a question queued behind a cold start: it is never posted, and Retry sends it once awake", async () => {
    const { ctl, health } = pendingHealth();
    net.restore();
    net = installFetch({ health });
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Awake now" }) + sse("done", done())));
    const c = await mount({ lang: "bn", wakeBannerDelayMs: 5 });
    await ask(c, "কাচ্চি?");
    assert.equal(q(c, BUBBLE)!.getAttribute("data-queued"), "true");
    await act(async () => q(c, '[data-testid="chat-stop"]')!.click());
    await flush();
    assert.equal(q(c, BUBBLE)!.getAttribute("data-phase"), "stopped");
    assert.equal(q(c, BUBBLE)!.getAttribute("data-queued"), null);

    await act(async () => ctl.wake());
    await flush();
    assert.equal(net.chatBodies.length, 0, "stopped means not sent");
    assert.equal(net.calls.health, 1, "the shared warm-up went on");

    await act(async () => button(c, "আবার চেষ্টা করুন")!.click());
    await flush();
    assert.equal(net.chatBodies.length, 1);
    assert.equal(net.chatBodies[0].question, "কাচ্চি?");
    assert.ok(q(c, BUBBLE)!.textContent?.includes("Awake now"));
  });

  it("requeues when Retry comes while the API is still waking", async () => {
    const { ctl, health } = pendingHealth();
    net.restore();
    net = installFetch({ health });
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Awake now" }) + sse("done", done())));
    const c = await mount();
    await ask(c, "kacchi?");
    await act(async () => q(c, '[data-testid="chat-stop"]')!.click());
    await act(async () => button(c, "Retry")!.click());
    await flush();
    assert.equal(q(c, BUBBLE)!.getAttribute("data-queued"), "true");
    await act(async () => ctl.wake());
    await flush();
    assert.equal(net.chatBodies.length, 1, "posted once, not twice");
  });

  it("ignores the second click of a double-click on Send", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    await ask(c, "q");
    await act(async () => { q(c, '[data-testid="chat-stop"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })); });
    assert.equal(q(c, BUBBLE)!.getAttribute("data-phase"), "streaming");
  });

  it("hands focus from Send to Stop and back to the text box, but leaves a typing user alone", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    (q(c, 'button[type="submit"]') as HTMLElement).focus();
    // Send is disabled while the draft is empty, so focus it again once there is one
    const input = q(c, "textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "q");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const send = q(c, 'button[type="submit"]') as HTMLButtonElement;
    await act(async () => { send.focus(); send.click(); });
    await flush();
    const stop = q(c, '[data-testid="chat-stop"]')!;
    assert.equal(document.activeElement, stop);
    await act(async () => stop.click());
    await flush();
    assert.equal(document.activeElement, input);
    await ask(c, "typed with the keyboard");
    assert.equal(document.activeElement, input);
  });
});

describe("ChatPanel starter questions", () => {
  for (const [lang, pcode, first] of [
    ["en", "BD6091", "Are there any alerts in this district?"],
    ["en", null, "Are there any alerts today?"],
    ["bn", "BD6091", "এই জেলায় কি কোনো সতর্কতা আছে?"],
    ["bn", null, "আজ কি কোনো সতর্কতা আছে?"],
  ] as const) {
    it(`offers three in ${lang} ${pcode ? "for the selected district" : "for the country"}, sent as written`, async () => {
      net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
      const c = await mount({ lang, selectedDistrictPcode: pcode });
      const starters = Array.from(c.querySelectorAll<HTMLElement>('[data-testid="starter-question"]'));
      assert.equal(starters.length, 3);
      assert.equal(starters[0].textContent, first);
      assert.ok(starters.every((b) => b.classList.contains("min-h-[44px]")));
      await act(async () => starters[0].click());
      await flush();
      assert.equal(net.chatBodies[0].question, first);
      assert.equal(net.chatBodies[0].context.selected_district_pcode, pcode);
      assert.equal(c.querySelectorAll('[data-testid="starter-question"]').length, 0);
    });
  }
});

describe("ChatPanel reading", () => {
  it("puts Bangla source numbers after the দাঁড়ি", async () => {
    net.queue.push(() => sseResponse(sse("sources", { sources: [food] }) + sse("delta", { text: "যেতে পারেন [1]। সকালে খোলে।" }) + sse("done", done())));
    const c = await mount({ lang: "bn" });
    await ask(c, "q");
    assertInOrder(q(c, BUBBLE)!, "পারেন।", "১", "সকালে খোলে।");
    assert.equal(q(c, '[data-testid="citation"]')!.getAttribute("aria-label"), "১: উদাহরণ জিন্দাবাজার কাচ্চি ঘর");
    assert.ok(q(c, CHIP)!.textContent?.startsWith("১"));
  });

  it("follows a new answer to its question and no further, until the reader scrolls up", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    const list = q(c, "ol")!;
    // happy-dom has no layout, so give the list one: a 300px view with the question at 500px.
    let height = 700;
    const size = (el: HTMLElement, props: Record<string, () => number>) => {
      for (const [k, get] of Object.entries(props)) Object.defineProperty(el, k, { configurable: true, get });
    };
    size(list, { clientHeight: () => 300, scrollHeight: () => height });
    await ask(c, "q");
    size(q(c, "[data-last-question]")!, { offsetTop: () => 500, offsetHeight: () => 40 });
    const grow = async (to: number, text: string) => {
      height = to;
      s.push(sse("delta", { text }));
      await flush();
    };
    await grow(760, "a ");
    assert.equal(list.scrollTop, 460, "the end is in view while the answer is short");
    await grow(2000, "b ");
    assert.equal(list.scrollTop, 488, "then it stops with the question at the top");
    list.scrollTop = 100;
    list.dispatchEvent(new Event("scroll"));
    await grow(2400, "c ");
    assert.equal(list.scrollTop, 100, "and never pulls the reader back");
  });
});

describe("ChatPanel failures", () => {
  it("keeps partial text when the stream drops and retries the same request", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Full answer." }) + sse("done", done())));
    const c = await mount();
    await ask(c, "q");
    s.push(sse("sources", { sources: [] }) + sse("delta", { text: "Partial ans" }));
    await flush();
    s.fail();
    await flush();

    const bubble = q(c, '[data-testid="assistant-bubble"]')!;
    assert.ok(bubble.textContent?.includes("Partial ans"));
    const retry = Array.from(c.querySelectorAll("button")).find((b) => b.textContent === "Retry")!;
    assert.ok(retry, "Retry button shown");
    await act(async () => retry.click());
    await flush();

    assert.deepEqual(net.chatBodies[1], net.chatBodies[0]);
    assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Full answer."));
    assert.equal(c.querySelectorAll('[data-testid="assistant-bubble"]').length, 1);
  });

  for (const [lang, code, expected] of [
    ["en", "rate_limited", "You're asking a bit fast"],
    ["bn", "rate_limited", "একটু দ্রুত প্রশ্ন"],
    ["en", "busy", "today's limit"],
    ["bn", "busy", "আজকের সীমা"],
  ] as const) {
    it(`shows a friendly ${lang} message for ${code}`, async () => {
      net.queue.push(() => Response.json(
        { error: { code, message: "server text", retry_after_s: 42 } },
        { status: code === "busy" ? 503 : 429, headers: { "Retry-After": "42" } },
      ));
      const c = await mount({ lang });
      await ask(c, "q");
      const bubble = q(c, '[data-testid="assistant-bubble"]')!;
      assert.ok(bubble.textContent?.includes(expected), bubble.textContent ?? "");
      assert.ok(!bubble.textContent?.includes("server text"));
    });
  }
});

describe("ChatPanel chrome", () => {
  it("follows the host's lang for its labels and omits the privacy notice", async () => {
    const c = await mount({ lang: "bn" });
    assert.equal(q(c, "h2")?.textContent, "অরা");
    assert.equal(q(c, '[data-testid="privacy-notice"]'), null);
    await mounted!.unmount();
    const c2 = await mount({ lang: "en" });
    assert.equal(q(c2, "h2")?.textContent, "Ora");
    assert.equal(q(c2, '[data-testid="privacy-notice"]'), null);
  });

  it("shows the waking-up banner on a cold start, keeps the draft and Send enabled, and clears it once warm", async () => {
    let wake!: () => void;
    net.restore();
    net = installFetch({
      health: () => new Promise((resolve) => {
        wake = () => resolve(Response.json({ status: "ok", service: "rag_chatbot", version: "t", time: "2026-12-09T10:00:00+06:00" }));
      }),
    });
    const c = await mount({ wakeBannerDelayMs: 5 });
    const input = q(c, "textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "my draft");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    assert.ok(q(c, '[data-testid="warmup-banner"]')?.textContent?.includes("Connecting to Ora. The first question can take up to a minute."));
    assert.equal((q(c, "textarea") as HTMLTextAreaElement).disabled, false, "typing stays open while waking");
    assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, false, "Send queues instead of disabling");

    await act(async () => wake());
    await flush();
    assert.equal(q(c, '[data-testid="warmup-banner"]'), null);
    assert.equal((q(c, "textarea") as HTMLTextAreaElement).value, "my draft");
    assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, false);
  });
});

/** A /health that stays pending until the test calls `wake()` (or `fail()`). */
function pendingHealth() {
  const ctl = { wake: () => {}, fail: () => {} };
  const health = () => new Promise<Response>((resolve) => {
    ctl.wake = () => resolve(HEALTH_OK());
    ctl.fail = () => resolve(new Response("boot", { status: 503 }));
  });
  return { ctl, health };
}

const panel = (props: Partial<ChatPanelProps> = {}) => (
  <ChatPanel lang="en" selectedDistrictPcode="BD6091" lens="food" navigate={() => {}} apiBaseUrl={BASE} foodApiBaseUrl={FOOD} {...props} />
);

describe("ChatPanel pre-warm", () => {
  it("pre-warms Chatbot /health and Food health once, across StrictMode and close/reopen", async () => {
    const { health } = pendingHealth();
    net.restore();
    net = installFetch({ health });
    mounted = await render(<StrictMode>{panel()}</StrictMode>);
    await flush();
    await mounted.unmount();
    mounted = await render(panel());
    await flush();
    assert.equal(net.calls.health, 1, "one shared in-flight /health");
    assert.equal(net.calls.food, 1, "one Food pre-warm");
    assert.equal(net.calls.foodInit?.mode, "no-cors");
  });

  it("opens with no banner and sends at once when a previous mount already warmed /health", async () => {
    mounted = await render(panel({ wakeBannerDelayMs: 0 }));
    await flush();
    await mounted.unmount();
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Warm hi" }) + sse("done", done())));
    const c = await mount({ wakeBannerDelayMs: 0 });
    assert.equal(q(c, '[data-testid="warmup-banner"]'), null);
    await ask(c, "hello");
    assert.equal(net.calls.health, 1);
    assert.equal(net.chatBodies.length, 1);
    assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Warm hi"));
  });

  for (const [lang, indicator] of [["en", "Connecting to Ora"], ["bn", "অরার সঙ্গে সংযোগ হচ্ছে"]] as const) {
    it(`queues a ${lang} Send during a cold start and posts it the moment /health is up`, async () => {
      const { ctl, health } = pendingHealth();
      net.restore();
      net = installFetch({ health });
      net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Queued answer" }) + sse("done", done())));
      const c = await mount({ lang, wakeBannerDelayMs: 5 });
      await ask(c, "kacchi?");

      assert.equal((q(c, "textarea") as HTMLTextAreaElement).value, "", "input cleared");
      assert.ok(c.textContent?.includes("kacchi?"), "user bubble shown");
      const bubble = q(c, '[data-testid="assistant-bubble"]')!;
      assert.equal(bubble.getAttribute("data-queued"), "true");
      assert.ok(bubble.textContent?.includes(indicator), bubble.textContent ?? "");
      assert.equal(net.chatBodies.length, 0, "no POST before /health");
      assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, true, "one queued turn at a time");

      await act(async () => ctl.wake());
      await flush();
      assert.equal(net.chatBodies.length, 1);
      assert.equal(net.chatBodies[0].question, "kacchi?");
      assert.equal(net.chatBodies[0].context.lang, lang);
      assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Queued answer"));
      assert.equal(net.calls.health, 1);
    });
  }

  it("submits a queued message with Enter too", async () => {
    const { ctl, health } = pendingHealth();
    net.restore();
    net = installFetch({ health });
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "ok" }) + sse("done", done())));
    const c = await mount();
    const input = q(c, "textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "via enter");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    await flush();
    assert.equal(input.value, "");
    await act(async () => ctl.wake());
    await flush();
    assert.equal(net.chatBodies[0]?.question, "via enter");
  });

  for (const [label, food] of [
    ["rejects", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["never answers", () => new Promise<Response>(() => {})],
  ] as const) {
    it(`stays ready and sends when the Food pre-warm ${label}`, async () => {
      net.restore();
      net = installFetch({ food });
      net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Fine" }) + sse("done", done())));
      const c = await mount({ wakeBannerDelayMs: 0 });
      assert.equal(net.calls.food, 1);
      assert.equal(q(c, '[data-testid="warmup-banner"]'), null);
      await ask(c, "q");
      assert.equal(net.chatBodies.length, 1);
      assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Fine"));
    });
  }

  it("keeps a queued prompt when the wake-up gives up, and Retry re-warms then sends it", async () => {
    let healthy = false;
    net.restore();
    net = installFetch({ health: async () => (healthy ? HEALTH_OK() : new Response("boot", { status: 503 })) });
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Back up" }) + sse("done", done())));
    const c = await mount({ lang: "bn", wakeBannerDelayMs: 0, wakeRetryMs: 5, wakeTimeoutMs: 30 });
    await ask(c, "আমার প্রশ্ন");
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    await flush();

    const bubble = q(c, '[data-testid="assistant-bubble"]')!;
    assert.equal(bubble.getAttribute("data-phase"), "failed");
    assert.ok(bubble.textContent?.includes("সংযোগ হয়নি। আপনার প্রশ্ন রাখা আছে, আবার চেষ্টা করুন।"), bubble.textContent ?? "");
    assert.ok(c.textContent?.includes("আমার প্রশ্ন"), "prompt still shown");
    assert.equal(net.chatBodies.length, 0);
    assert.equal((q(c, 'button[type="submit"]') as HTMLButtonElement).disabled, true, "empty draft");

    healthy = true;
    const retry = Array.from(c.querySelectorAll("button")).find((b) => b.textContent === "আবার চেষ্টা করুন")!;
    assert.ok(retry, "Retry shown");
    await act(async () => retry.click());
    await flush(10);
    assert.equal(net.chatBodies.length, 1);
    assert.equal(net.chatBodies[0].question, "আমার প্রশ্ন");
    assert.ok(q(c, '[data-testid="assistant-bubble"]')?.textContent?.includes("Back up"));
  });

  it("closing the panel mid-queue neither posts nor aborts the shared warm-up", async () => {
    const { ctl, health } = pendingHealth();
    net.restore();
    net = installFetch({ health });
    net.queue.push(() => sseResponse(sse("sources", { sources: [] }) + sse("delta", { text: "Reopened" }) + sse("done", done())));
    const c = await mount();
    await ask(c, "first");
    await mounted!.unmount();
    mounted = undefined;
    await act(async () => ctl.wake());
    await flush();
    assert.equal(net.chatBodies.length, 0, "the closed panel's queued turn is dropped, not posted");

    const c2 = await mount({ wakeBannerDelayMs: 0 });
    assert.equal(q(c2, '[data-testid="warmup-banner"]'), null, "warm-up finished while closed");
    await ask(c2, "second");
    assert.equal(net.calls.health, 1);
    assert.equal(net.chatBodies[0]?.question, "second");
  });

  it("pre-warms both APIs on client load while the panel is closed, and the later open reuses it", async () => {
    prewarmOnClientLoad(BASE, FOOD);
    prewarmOnClientLoad(BASE, FOOD);
    await flush();
    assert.equal(net.calls.health, 1);
    assert.equal(net.calls.food, 1);
    const c = await mount({ wakeBannerDelayMs: 0 });
    assert.equal(q(c, '[data-testid="warmup-banner"]'), null);
    assert.equal(net.calls.health, 1);
    assert.equal(net.calls.food, 1);
  });

  it("skips the client-load pre-warm without a Chatbot base URL", async () => {
    prewarmOnClientLoad(undefined, FOOD);
    prewarmOnClientLoad("", undefined);
    await flush();
    assert.equal(net.calls.health, 0);
    assert.equal(net.calls.food, 1, "Food still warms on its own");
  });
});

describe("ChatPanel header", () => {
  // happy-dom has no layout, so the touch target is pinned through its classes.
  it("gives the close button a 44px touch target", async () => {
    let closed = 0;
    const c = await mount({ onClose: () => { closed++; } });
    const close = q(c, 'header button[aria-label]')!;
    assert.ok(close.classList.contains("min-h-[44px]") && close.classList.contains("min-w-[44px]"), close.className);
    await act(async () => close.click());
    assert.equal(closed, 1);
  });
});

describe("ChatPanel surface and contrast", () => {
  // happy-dom has no layout or computed styles, so these are pinned through classes.
  it("gives the Send button a 44px touch target", async () => {
    const c = await mount();
    const send = q(c, 'button[type="submit"]')!;
    assert.ok(send.classList.contains("min-h-[44px]"), send.className);
  });

  it("uses a >=4.5:1 empty-state colour, not the failing amber-950/60", async () => {
    const c = await mount();
    const empty = q(c, "ol > li")!;
    assert.ok(empty.classList.contains("text-[#6B5744]"), empty.className); // 6.73:1 on #FFFDF9
    assert.ok(!empty.classList.contains("text-amber-950/60"), empty.className);
    assert.ok(empty.classList.contains("dark:text-amber-200/65"), empty.className); // 6.91:1 on #120D09
  });

  it("is a crisp opaque panel: no backdrop blur, no translucent surface", async () => {
    const c = await mount();
    const root = q(c, "section")!;
    assert.ok(!/backdrop-blur/.test(root.className), root.className);
    assert.ok(root.classList.contains("bg-[#FFFDF9]") && root.classList.contains("dark:bg-[#120D09]"), root.className);
  });
});

const reply = (text: string, sources: Source[] = [], extra: Record<string, unknown> = {}) => () =>
  sseResponse(sse("sources", { sources }) + sse("delta", { text }) + sse("done", done(extra)));
const NEW_CHAT = '[data-testid="new-chat"]';

/** Closes the panel as the host does, then opens a fresh one. */
async function reopen(props: Partial<ChatPanelProps> = {}) {
  await mounted!.unmount();
  return mount(props);
}

describe("ChatPanel conversation memory", () => {
  it("keeps the conversation when a source chip closes the panel, and sends it as History after reopening", async () => {
    net.queue.push(reply("Try Kacchi Ghor [1].", [food]), reply("ok"));
    const c = await mount();
    await ask(c, "kacchi?");
    await act(async () => q(c, CHIP)!.click());

    const c2 = await reopen();
    assertInOrder(c2, "kacchi?", "Try Kacchi Ghor");
    assert.equal(q(c2, CHIP)!.textContent, "1Example Zindabazar Kacchi Ghor");
    assert.equal(q(c2, '[data-testid="starter-question"]'), null);

    await ask(c2, "and biryani?");
    assert.deepEqual(net.chatBodies[1].history, [{ role: "user", text: "kacchi?" }, { role: "assistant", text: "Try Kacchi Ghor [1]." }]);
  });

  it("never writes the conversation to localStorage or sessionStorage", async () => {
    net.queue.push(reply("Secret answer"));
    const c = await mount();
    await ask(c, "secret question");
    for (const store of [localStorage, sessionStorage]) {
      const all = Array.from({ length: store.length }, (_, i) => store.getItem(store.key(i)!)).join(" ");
      assert.ok(!/secret/i.test(all), all);
    }
  });

  it("closing mid-answer aborts the stream, keeps finished turns and the partial one, and Retry resends it", async () => {
    const s = controllableStream();
    net.queue.push(reply("First answer"), () => sseResponse(s.body), reply("Second answer"));
    const c = await mount();
    await ask(c, "one");
    await ask(c, "two");
    s.push(sse("sources", { sources: [] }) + sse("delta", { text: "Half an ans" }));
    await flush();

    const c2 = await reopen();
    const bubbles = Array.from(c2.querySelectorAll(BUBBLE)) as HTMLElement[];
    assert.deepEqual(bubbles.map((b) => b.getAttribute("data-phase")), ["done", "stopped"]);
    assertInOrder(bubbles[1], "Half an ans", "Stopped.", "Retry");
    assert.equal(q(c2, '[data-testid="chat-stop"]'), null);

    await act(async () => Array.from(c2.querySelectorAll("button")).find((b) => b.textContent === "Retry")!.click());
    await flush();
    assert.deepEqual(net.chatBodies[2], net.chatBodies[1]);
    assert.ok(c2.textContent?.includes("Second answer"));
  });

  it("works the same under StrictMode", async () => {
    net.queue.push(reply("Strict answer"));
    mounted = await render(<StrictMode>{panel()}</StrictMode>);
    await flush();
    await ask(mounted.container, "strict?");
    await mounted.unmount();
    mounted = await render(<StrictMode>{panel()}</StrictMode>);
    await flush();
    assertInOrder(mounted.container, "strict?", "Strict answer");
  });

  it("offers New chat only when there is something to clear and nothing is streaming", async () => {
    const s = controllableStream();
    net.queue.push(() => sseResponse(s.body));
    const c = await mount();
    assert.equal(q(c, NEW_CHAT), null, "nothing to clear");
    await ask(c, "q");
    assert.equal(q(c, NEW_CHAT), null, "mid-stream");
    s.push(sse("sources", { sources: [] }) + sse("delta", { text: "a" }) + sse("done", done()));
    await flush();
    assert.equal(q(c, NEW_CHAT)!.textContent, "New chat");
    assert.equal(q(c, NEW_CHAT)!.getAttribute("type"), "button");
    assert.ok(q(c, NEW_CHAT)!.classList.contains("min-h-[44px]"), q(c, NEW_CHAT)!.className);
  });

  it("New chat clears the conversation for good and hands focus to the text box", async () => {
    net.queue.push(reply("Old answer"), reply("Fresh answer"));
    const c = await mount();
    await ask(c, "old question");
    q(c, NEW_CHAT)!.focus();
    await act(async () => q(c, NEW_CHAT)!.click());
    assert.equal(c.querySelectorAll(BUBBLE).length, 0);
    assert.equal(c.querySelectorAll('[data-testid="starter-question"]').length, 3);
    assert.equal(document.activeElement, q(c, "textarea"));

    const c2 = await reopen();
    assert.equal(c2.querySelectorAll(BUBBLE).length, 0);
    await ask(c2, "new question");
    assert.deepEqual(net.chatBodies[1].history, []);
  });

  it("labels New chat in Bangla", async () => {
    net.queue.push(reply("উত্তর"));
    const c = await mount({ lang: "bn" });
    await ask(c, "প্রশ্ন");
    assert.equal(q(c, NEW_CHAT)!.textContent, "নতুন চ্যাট");
  });
});

describe("ChatPanel map link from a Weather or Travel refusal", () => {
  const mapLink: Source = {
    n: 1, type: "help", id: "about_assistant",
    title_en: "Open the weather map", title_bn: "আবহাওয়ার মানচিত্র খুলুন",
    timestamp: null, district_id: null, deep_link: "/?overlay=weather&d=BD3026", attribution: "Aparajeyo",
  };

  it("shows it as a map button, not a numbered source, and opens the map with it", async () => {
    const urls: string[] = [];
    net.queue.push(reply("I can't answer weather questions yet, but the map can.", [mapLink], { outcome: "refused", refusal_reason: "unsupported_domain" }));
    const c = await mount({ navigate: (u) => urls.push(u) });
    await ask(c, "rain?");
    const chip = q(c, CHIP)!;
    assert.equal(chip.textContent, "Open the weather map");
    assert.equal(chip.closest("ul")!.getAttribute("aria-label"), null, "not announced as Sources");
    assert.equal(q(c, '[data-testid="attribution"]'), null);
    await act(async () => chip.click());
    assert.deepEqual(urls, ["/?overlay=weather&d=BD3026"]);
  });
});

describe("ChatPanel on phones", () => {
  // happy-dom has no layout, safe areas or media queries, so these are pinned through classes.
  const has = (el: Element, ...names: string[]) => {
    for (const name of names) assert.ok(el.classList.contains(name), `${name} missing: ${el.getAttribute("class")}`);
  };

  it("keeps the header, the input row and both edges clear of the notch and home bar", async () => {
    const c = await mount({ onClose: () => {} });
    has(q(c, "section")!, "max-md:pl-[env(safe-area-inset-left)]", "max-md:pr-[env(safe-area-inset-right)]");
    has(q(c, "header")!, "max-md:pt-[max(0.75rem,env(safe-area-inset-top))]");
    has(q(c, "form")!, "max-md:pb-[max(12px,env(safe-area-inset-bottom))]");
  });

  it("uses 16px text on phones so iOS doesn't zoom, a visible focus ring and a Send key", async () => {
    const c = await mount();
    const input = q(c, "textarea")!;
    has(input, "text-base", "md:text-sm", "focus-visible:outline-2", "focus-visible:outline-offset-1", "focus-visible:outline-[var(--map-brand)]");
    assert.ok(!input.classList.contains("text-sm") && !input.classList.contains("outline-none"), input.className);
    assert.equal(input.getAttribute("enterkeyhint"), "send");
  });

  it("lets a long source name shrink inside the bubble", async () => {
    net.queue.push(reply("See [1].", [{ ...food, title_en: "A very long restaurant name that would not fit on a small phone screen" }]));
    const c = await mount();
    await ask(c, "q");
    const chip = q(c, CHIP)!;
    has(chip, "max-w-full", "min-w-0");
    has(chip.closest("li")!, "max-w-full", "min-w-0");
    has(chip.lastElementChild!, "min-w-0", "truncate");
    assert.ok(!chip.className.includes("max-w-[16rem]"), chip.className);
  });

  it("draws the close button as an 18px icon", async () => {
    const c = await mount({ onClose: () => {} });
    const close = q(c, 'button[aria-label="Close assistant"]')!;
    const icon = close.querySelector("svg")!;
    assert.equal(icon.getAttribute("width"), "18");
    assert.equal(icon.getAttribute("aria-hidden"), "true");
    assert.equal(close.textContent, "");
  });
});
