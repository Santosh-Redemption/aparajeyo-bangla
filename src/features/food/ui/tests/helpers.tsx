// Seam S11: <DistrictFoodCommunity> in happy-dom with the real client. Only the network and the storage are fake.
import assert from "node:assert/strict";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createFoodService } from "../../foodService";
import type { CommunityPost, CommunityPostsResponse, CommunityReply } from "../../types";
import { DistrictFoodCommunity, type DistrictFoodCommunityProps, PlaceMenu, type PlaceMenuProps } from "../index";

export const DISTRICT = "BD3026";
export const TOKEN = "token-0123456789abcdef";
export const POSTS = "/api/v1/food/community/posts";
export const REPLIES = "/api/v1/food/community/replies";

/** A valid ID that ends in `n`. */
export const id = (n: number) => `c0de7001-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const post = (n: number, fields: Partial<CommunityPost> = {}): CommunityPost => ({
  id: id(n), district_id: DISTRICT, type: "question", state: "published", title: `Post number ${n}`, body: null,
  author_name: "Nadia", author_tag: "4F2A", place: null, is_resolved: false, vote_count: 0, reply_count: 0,
  has_voted: false, is_mine: false, editable_until: null, edited_at: null,
  created_at: "2026-12-15T10:05:00+06:00", last_activity_at: "2026-12-15T10:05:00+06:00", expires_at: null,
  ...fields,
});

/** What the API sends of a post whose text is gone. */
export const erased = (n: number, state: "removed" | "deleted", fields: Partial<CommunityPost> = {}) =>
  post(n, { state, title: null, author_name: null, author_tag: null, ...fields });

export const reply = (n: number, fields: Partial<CommunityReply> = {}): CommunityReply => ({
  id: id(1000 + n), post_id: id(1), state: "published", body: `Reply number ${n}`, author_name: "Rahim", author_tag: "C3E8",
  is_op: false, place: null, vote_count: 0, has_voted: false, is_mine: false, editable_until: null, edited_at: null,
  created_at: `2026-12-15T11:${String(n).padStart(2, "0")}:00+06:00`, expires_at: null,
  ...fields,
});

export const feed = (items: CommunityPost[], fields: Partial<CommunityPostsResponse> = {}): CommunityPostsResponse => ({
  mode: "on", district_post_count: items.length, items, next_cursor: null, ...fields,
});

/** A post with its replies, as GET /posts/:id sends them. */
export const thread = (shown: CommunityPost, replies: CommunityReply[] = [], fields: { mode?: "on" | "read_only"; next_cursor?: string } = {}) => ({
  mode: fields.mode ?? "on", post: shown, replies: { items: replies, next_cursor: fields.next_cursor ?? null },
});

export const failure = (status: number, code: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { code, message: "English text of the API, never shown" } }, { status, headers });

export interface Sent {
  method: string;
  path: string;
  query: Record<string, string>;
  token: string | null;
  body: unknown;
}
type Answer = object | Response | ((sent: Sent) => object | Response | Promise<object | Response>);

/** The network: answers by "METHOD /path", and keeps what was sent. An answer can be replaced at any time. */
export function fakeApi(answers: Record<string, Answer>) {
  const sent: Sent[] = [];
  const service = createFoodService({
    baseUrl: "http://food.test",
    fetch: async (request) => {
      pending++;
      try {
        return await respond(request);
      } finally {
        pending--;
      }
    },
  });
  async function respond(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const text = await request.text();
    const entry: Sent = {
      method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
      token: request.headers.get("X-Author-Token"), body: text ? JSON.parse(text) : undefined,
    };
    sent.push(entry);
    const answer = answers[`${entry.method} ${entry.path}`];
    if (answer === undefined) throw new TypeError(`no answer for ${entry.method} ${entry.path}`);
    const result = typeof answer === "function" ? await answer(entry) : answer;
    return result instanceof Response ? result.clone() : Response.json(result);
  }
  return { answers, sent, service, calls: (key: string) => sent.filter((s) => `${s.method} ${s.path}` === key) };
}

const unmounts: Array<() => Promise<void>> = [];

/** Call after each test. */
export async function cleanUp() {
  for (const unmount of unmounts.splice(0)) await unmount();
  localStorage.clear();
  sessionStorage.clear();
}

const tick = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Requests without an answer yet. */
let pending = 0;

export async function settle(ms = 0) {
  await tick(ms);
  for (let i = 0; pending > 0 && i < 100; i++) await tick(10);
  for (let i = 0; i < 5; i++) await tick();
}

/** Waits until `check` passes: the client waits up to 0.4 s before it repeats a failed read. */
export async function eventually(check: () => void) {
  for (let i = 0; i < 60; i++) {
    try {
      check();
      return;
    } catch {
      await tick(25);
    }
  }
  check();
}

export async function mount(api: ReturnType<typeof fakeApi>, props: Partial<DistrictFoodCommunityProps> = {}, host: Element = document.body) {
  const container = document.createElement("div");
  host.appendChild(container);
  const root = createRoot(container);
  let current: DistrictFoodCommunityProps = {
    districtId: DISTRICT, districtName: "Dhaka", language: "en", service: api.service, authorToken: TOKEN,
    onOpenPlace: () => {}, children: <p>412 places</p>, ...props,
  };
  const show = () => act(async () => root.render(<DistrictFoodCommunity {...current} />));
  await show();
  await settle();
  let isMounted = true;
  const unmount = async () => {
    if (!isMounted) return;
    isMounted = false;
    await act(async () => root.unmount());
    container.remove();
  };
  unmounts.push(unmount);
  return {
    container,
    unmount,
    rerender: async (next: Partial<DistrictFoodCommunityProps>) => {
      current = { ...current, ...next };
      await show();
      await settle();
    },
  };
}

/** The name that assistive technology reads, near enough for these tests. */
function nameOf(el: Element): string {
  const visible = el.cloneNode(true) as Element;
  for (const hidden of visible.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return (el.getAttribute("aria-label") ?? visible.textContent ?? "").replace(/\s+/g, " ").trim();
}

export const buttons = (root: Element) => [...root.querySelectorAll("button")].map(nameOf);

export function findButton(root: Element, name: string | RegExp): HTMLButtonElement | undefined {
  return [...root.querySelectorAll("button")].find((b) => (typeof name === "string" ? nameOf(b) === name : name.test(nameOf(b))));
}

export function button(root: Element, name: string | RegExp): HTMLButtonElement {
  return findButton(root, name) ?? assert.fail(`no button ${name} among: ${buttons(root).join(" | ")}`);
}

export async function press(root: Element, name: string | RegExp) {
  const target = button(root, name);
  await act(async () => target.click());
  await settle();
}

/** From Places to the thread of the first post. */
export async function openThread(root: Element) {
  await press(root, /^Community/);
  const card = root.querySelector("li button") as HTMLButtonElement | null;
  await act(async () => card!.click());
  await settle();
}

/** <PlaceMenu> for `placeId`, unmounted by cleanUp. */
export async function mountMenu(api: ReturnType<typeof fakeApi>, props: Pick<PlaceMenuProps, "placeId"> & Partial<PlaceMenuProps>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<PlaceMenu language="en" service={api.service} {...props} />));
  await settle();
  let isMounted = true;
  const unmount = async () => {
    if (!isMounted) return;
    isMounted = false;
    await act(async () => root.unmount());
    container.remove();
  };
  unmounts.push(unmount);
  return { container, unmount };
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** The form field with this label. */
export function field(root: Element, label: string | RegExp): Field {
  const matches = (text: string) => (typeof label === "string" ? text === label : label.test(text));
  const found = [...root.querySelectorAll<Field>("input, textarea, select")]
    .find((el) => matches((el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? "").trim()));
  return found ?? assert.fail(`no field ${label}`);
}

export async function fill(root: Element, label: string | RegExp, value: string) {
  const el = field(root, label);
  await act(async () => {
    // React listens to the native setter, not to the property of the instance.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

/** Ticks the checkbox with this label. */
export async function check(root: Element, label: string | RegExp) {
  const box = field(root, label);
  await act(async () => box.click());
  await settle();
}

export const has = (root: Element, text: string) =>
  assert.ok(root.textContent?.includes(text), `expected "${text}" in: ${root.textContent}`);
export const lacks = (root: Element, text: string) =>
  assert.ok(!root.textContent?.includes(text), `expected no "${text}" in: ${root.textContent}`);

/** What aria-describedby says about a field that is marked invalid; "" for a field that is not. */
export function errorOf(el: Element): string {
  if (el.getAttribute("aria-invalid") !== "true") return "";
  const ids = (el.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((each) => document.getElementById(each)?.textContent ?? "").join(" ").trim();
}
