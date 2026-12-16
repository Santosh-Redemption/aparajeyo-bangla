// The district food community (contract v0.7 §2.7), mounted at /api/v1/food/community.
import { createHash } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import {
  CommunityPostDetailSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema, REVIEWER_TOKEN,
} from "../contract/schemas";
import type {
  CommunityItemState, CommunityPost, CommunityPostsResponse, CommunityRepliesResponse, CommunityReply,
} from "../types";
import type { Clock } from "./clock";
import {
  type CommunityPostRow, type CommunityReplyRow, type CommunityRepository, PAGE_SIZE, type ReplyPage, type ReplyPosition,
} from "./community_repository";
import type { Config } from "./config";
import { communityErrorBody, errorBody } from "./errors";
import { parseJson } from "./json";
import { authorTag, reviewerHash } from "./reviewer";
import { plainLimit } from "./validation";

interface CommunityDeps {
  config: Pick<Config, "districtIds" | "community" | "reviews">;
  community: CommunityRepository;
  clock: Clock;
}

/** While the community is off, the list still answers, so that a client can tell "off" from an outage. */
const OFF: CommunityPostsResponse = { mode: "off", district_post_count: 0, items: [], next_cursor: null };

const PAGE_SIZE_MAX = 50;
const INVALID_QUERY = communityErrorBody("INVALID_QUERY");

/** Strict: an unknown key is an error, so a misspelled filter never returns the unfiltered feed. */
const postsQueryValidator = (districtIds: ReadonlySet<string>) =>
  zValidator(
    "query",
    z.strictObject({ district_id: z.string().refine((id) => districtIds.has(id), "unknown district") }),
    (result, c) => {
      if (result.success) return;
      if (result.error.issues.some((issue) => issue.path[0] === "district_id")) {
        return c.json(errorBody("INVALID_DISTRICT"), 400);
      }
      return c.json(INVALID_QUERY, 400);
    },
  );

const idParamValidator = zValidator("param", z.object({ id: z.uuidv4() }), (result, c) => {
  if (!result.success) return c.json(communityErrorBody("INVALID_ID"), 400);
});

// Opaque to clients. It names its list, so that the cursor of another one is refused.
const ReplyCursorSchema = z.tuple([
  z.literal("replies"), z.iso.datetime({ precision: 6 }).startsWith("20"), z.uuidv4(),
]);

const encodeReplyCursor = ({ at, id }: ReplyPosition): string =>
  Buffer.from(JSON.stringify(["replies", at, id])).toString("base64url");

const replyCursor = z.string().transform((text, ctx): ReplyPosition => {
  const cursor = parseJson(Buffer.from(text, "base64url").toString("utf8"), ReplyCursorSchema);
  if (cursor.ok) return { at: cursor.value[1], id: cursor.value[2] };
  ctx.addIssue("not a cursor of this list");
  return z.NEVER;
});

const repliesQueryValidator = zValidator(
  "query",
  z.strictObject({ cursor: replyCursor.optional(), limit: plainLimit(1, PAGE_SIZE_MAX).optional() }),
  (result, c) => {
    if (!result.success) return c.json(INVALID_QUERY, 400);
  },
);

/** Who reads, and when. `hash` is null without a token. */
interface Viewer {
  hash: string | null;
  now: number;
  /** The key of author_tag. */
  secretHex: string;
}

/** The text of a removed or deleted item is never sent, even if its row still holds it. */
const hasText = ({ state }: { state: CommunityItemState }) => state === "published" || state === "pending";

/** What depends on the item's state and on who reads it. */
function seenBy(viewer: Viewer, postId: string, row: CommunityPostRow | CommunityReplyRow) {
  const isWhole = hasText(row);
  const isMine = row.author_token_hash === viewer.hash;
  const isEditable = isMine && isWhole && viewer.now < Date.parse(row.edit_window_end);
  return {
    body: isWhole ? row.body : null,
    author_name: isWhole ? row.author_name : null,
    author_tag: isWhole ? authorTag(viewer.secretHex, postId, row.author_token_hash) : null,
    place: null, // C-12
    has_voted: false, // C-07
    is_mine: isMine,
    editable_until: isEditable ? row.edit_window_end : null,
  };
}

function toCommunityPost(row: CommunityPostRow, viewer: Viewer): CommunityPost {
  return {
    id: row.id,
    district_id: row.district_id,
    type: row.type,
    state: row.state,
    title: hasText(row) ? row.title : null,
    ...seenBy(viewer, row.id, row),
    is_resolved: row.is_resolved,
    vote_count: row.vote_count,
    reply_count: row.reply_count,
    edited_at: row.edited_at,
    created_at: row.created_at,
    last_activity_at: row.last_activity_at,
    expires_at: row.expires_at,
  };
}

function toCommunityReply(row: CommunityReplyRow, postAuthorHash: string, viewer: Viewer): CommunityReply {
  return {
    id: row.id,
    post_id: row.post_id,
    state: row.state,
    ...seenBy(viewer, row.post_id, row),
    is_op: row.author_token_hash === postAuthorHash,
    vote_count: row.vote_count,
    edited_at: row.edited_at,
    created_at: row.created_at,
    expires_at: row.expires_at,
  };
}

export function createCommunityRoutes({ config, community, clock }: CommunityDeps) {
  const { mode } = config.community;

  const viewerOf = (hash: string | null): Viewer =>
    ({ hash, now: clock.now(), secretHex: config.reviews.hashSecretHex });

  /** First of all, so that a community that is off says nothing else. */
  const unlessOff = createMiddleware(async (c, next) => {
    if (mode === "off") return c.json(communityErrorBody("COMMUNITY_UNAVAILABLE"), 503);
    await next();
  });

  /** Reads X-Author-Token. Without one the request has no author; a malformed one is an error (ADR-F11). */
  const author = createMiddleware<{ Variables: { authorHash: string | null } }>(async (c, next) => {
    const token = c.req.header("x-author-token");
    if (token !== undefined && !REVIEWER_TOKEN.test(token)) {
      return c.json(communityErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
    }
    // ip: null, because an author is never recognized by an IP address.
    c.set("authorHash", token === undefined ? null : reviewerHash(config.reviews.hashSecretHex, { token, ip: null }));
    await next();
  });

  /**
   * What one reader gets is not for another (ADR-F14), not even a 404. The ETag covers the author as well
   * as the body, so a browser that changes its token never revalidates the old token's answer.
   */
  const privateRead = createMiddleware<{ Variables: { authorHash: string | null } }>(async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-cache");
    c.header("Vary", "Origin, X-Author-Token");
    if (c.res.status !== 200) return;
    const hash = createHash("sha256").update(`${c.get("authorHash") ?? ""}\n`).update(await c.res.clone().text());
    c.header("ETag", `W/"${hash.digest("base64url")}"`);
  });

  async function findThread(id: string, viewerHash: string | null, page: ReplyPage) {
    const viewer = viewerOf(viewerHash);
    const post = await community.findPost(id, viewerHash);
    if (post === null) return null;
    const { rows, hasMore } = await community.findReplies(id, viewerHash, page);
    const last = rows.at(-1);
    const replies: CommunityRepliesResponse = {
      items: rows.map((row) => toCommunityReply(row, post.author_token_hash, viewer)),
      next_cursor: hasMore && last !== undefined ? encodeReplyCursor({ at: last.position, id: last.id }) : null,
    };
    return { post: toCommunityPost(post, viewer), replies };
  }

  return new Hono()
    .get("/posts", privateRead, postsQueryValidator(config.districtIds), author, async (c) => {
      if (mode === "off") return c.json(OFF, 200);
      const viewer = viewerOf(c.get("authorHash"));
      const { district_id: districtId } = c.req.valid("query");
      const [rows, count] = await Promise.all([community.findPosts(districtId), community.countPosts(districtId)]);
      const body = CommunityPostsResponseSchema.parse({
        mode,
        district_post_count: count,
        items: rows.map((row) => toCommunityPost(row, viewer)),
        next_cursor: null, // C-08
      });
      return c.json(body, 200);
    })
    .get("/posts/:id", privateRead, unlessOff, idParamValidator, author, async (c) => {
      const thread = await findThread(c.req.valid("param").id, c.get("authorHash"), { limit: PAGE_SIZE, after: null });
      if (thread === null) return c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404);
      return c.json(CommunityPostDetailSchema.parse({ mode, ...thread }), 200);
    })
    .get("/posts/:id/replies", privateRead, unlessOff, idParamValidator, repliesQueryValidator, author, async (c) => {
      const { limit = PAGE_SIZE, cursor = null } = c.req.valid("query");
      const thread = await findThread(c.req.valid("param").id, c.get("authorHash"), { limit, after: cursor });
      if (thread === null) return c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404);
      return c.json(CommunityRepliesResponseSchema.parse(thread.replies), 200);
    });
}
