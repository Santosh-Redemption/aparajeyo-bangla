// What the community keeps in the browser (spec §6). Every access is in a `try`: storage can be blocked or full.
import { z } from "zod";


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
