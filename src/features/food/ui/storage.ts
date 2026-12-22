// What the community keeps in the browser (spec §6). Every access is in a `try`: storage can be blocked or full.
import { z } from "zod";
import { COMMUNITY_NAME_MAX, COMMUNITY_POST_SORTS, COMMUNITY_POST_TYPES, DISH_CATEGORIES } from "../contract/enums";


/** Whether this browser keeps things between visits. Without that nobody could prove their own posts later. */
export function canPersist(): boolean {
  try {
    const probe = "food.community.probe";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const SEEN_KEY = "food.community.seen";
const SEEN_MAX = 200;

/** By post ID, the last activity that its author has seen. */
export type Seen = Readonly<Record<string, string>>;

const SeenSchema = z.record(z.string(), z.iso.datetime({ offset: true }));

export function readSeen(): Seen {
  try {
    return SeenSchema.parse(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

/** Stores it as the newest entry, drops the oldest beyond 200, and returns all of them. */
export function markSeen(postId: string, lastActivityAt: string): Seen {
  const { [postId]: before, ...others } = readSeen();
  const latest = before !== undefined && Date.parse(before) > Date.parse(lastActivityAt) ? before : lastActivityAt;
  const seen = Object.fromEntries([...Object.entries(others), [postId, latest]].slice(-SEEN_MAX));
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    // The dot then comes back on the next visit.
  }
  return seen;
}

const NAME_KEY = "food.community.name";

/** The name that the guest used last, or "". */
export function readName(): string {
  try {
    return localStorage.getItem(NAME_KEY)?.slice(0, COMMUNITY_NAME_MAX) ?? "";
  } catch {
    return "";
  }
}

export function writeName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // The field starts empty next time.
  }
}

/** What sessionStorage did not take. It lasts until the page is reloaded. */
const memory = new Map<string, string>();

/** Keeps `value` for this tab; null forgets it. */
function writeSession(key: string, value: unknown): void {
  const text = value === null ? null : JSON.stringify(value);
  memory.delete(key);
  try {
    if (text === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, text);
  } catch {
    if (text !== null) memory.set(key, text);
  }
}

/** Reads what writeSession kept. Null when there is nothing, or when an older version wrote something else. */
function readSession<T extends z.ZodType>(key: string, schema: T): z.output<T> | null {
  let text = memory.get(key) ?? null;
  try {
    text ??= sessionStorage.getItem(key);
    return text === null ? null : schema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

const TaggedPlaceSchema = z.object({
  id: z.uuid(),
  name_en: z.string().nullable(),
  name_bn: z.string().nullable(),
  /** The credit, shown wherever the place is. */
  attribution_text: z.string(),
});

export type TaggedPlace = z.output<typeof TaggedPlaceSchema>;

const DraftSchema = z.object({
  clientId: z.uuid(),
  type: z.enum(COMMUNITY_POST_TYPES),
  title: z.string(),
  body: z.string(),
  name: z.string(),
  place: TaggedPlaceSchema.nullable(),
});

/** A post or a reply that is being written. A reply ignores `type` and `title`. */
export type Draft = z.output<typeof DraftSchema>;

/** The draft of a new post in a district, or of a reply to `postId`. */
const draftKey = (districtId: string, postId?: string) =>
  `food.community.draft.${districtId}${postId === undefined ? "" : `.${postId}`}`;

export const readDraft = (districtId: string, postId?: string): Draft | null => readSession(draftKey(districtId, postId), DraftSchema);

export const writeDraft = (draft: Draft | null, districtId: string, postId?: string): void =>
  writeSession(draftKey(districtId, postId), draft);

const DishDraftSchema = z.object({
  clientId: z.uuid(),
  category: z.union([z.enum(DISH_CATEGORIES), z.literal("")]),
  name: z.string(),
  option: z.string(),
  servings: z.string(),
  price: z.string(),
  observedOn: z.string(),
  /** Whether it was sent and may be stored: a change then needs another clientId. */
  isTried: z.boolean(),
});

/** A community dish price that is being written (v0.9). */
export type DishDraft = z.output<typeof DishDraftSchema>;

const dishDraftKey = (placeId: string) => `food.menu.draft.${placeId}`;
export const readDishDraft = (placeId: string): DishDraft | null => readSession(dishDraftKey(placeId), DishDraftSchema);
export const writeDishDraft = (placeId: string, draft: DishDraft | null): void => writeSession(dishDraftKey(placeId), draft);

const ViewSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("feed") }),
  z.object({ name: z.literal("composer") }),
  z.object({ name: z.literal("thread"), postId: z.uuid() }),
]);
const WhereaboutsSchema = z.object({
  isCommunityOpen: z.boolean(),
  view: ViewSchema,
  filters: z.object({
    type: z.enum(COMMUNITY_POST_TYPES).nullable(),
    isOpen: z.boolean(),
    isMine: z.boolean(),
    sort: z.enum(COMMUNITY_POST_SORTS),
  }),
  /** How many posts the feed showed. */
  shown: z.number().int().nonnegative(),
  /** Scroll positions of the host's panel: in the community, and in its feed. */
  scroll: z.number(),
  feedScroll: z.number(),
});

export type View = z.output<typeof ViewSchema>;
/** Where the guest was in a district's community. */
export type Whereabouts = z.output<typeof WhereaboutsSchema>;
export type Filters = Whereabouts["filters"];

const viewKey = (districtId: string) => `food.community.view.${districtId}`;
export const readWhereabouts = (districtId: string) => readSession(viewKey(districtId), WhereaboutsSchema);
export const writeWhereabouts = (districtId: string, value: Whereabouts) => writeSession(viewKey(districtId), value);
