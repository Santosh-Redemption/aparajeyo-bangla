// The district food community (contract v0.7 §2.7), mounted at /api/v1/food/community.
import { createHash } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { COMMUNITY_POST_SORTS, COMMUNITY_POST_TYPES } from "../contract/enums";
import {
  CommunityPostDetailSchema, CommunityPostResponseSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema,
  CommunityReplyResponseSchema, CommunityVoteResponseSchema, CreateCommunityPostInputSchema, CreateCommunityReplyInputSchema,
  ReportCommunityItemInputSchema, REVIEWER_TOKEN,
  UpdateCommunityPostInputSchema, UpdateCommunityReplyInputSchema,
} from "../contract/schemas";
import type {
  CommunityItemState, CommunityPost, CommunityPostSort, CommunityPostsResponse, CommunityRepliesResponse, CommunityReply,
  CommunityReportReason,
} from "../types";
import type { Clock } from "./clock";
import { checkContact, type ItemModerator } from "./community_moderation";
import {
  type CommunityPostEdit, type CommunityPostRow, type CommunityReplyRow, type CommunityRepository,
  type OwnCommunityReplyRow, PAGE_SIZE, type PostPosition, type ReplyPage,
} from "./community_repository";
import type { Config } from "./config";
import { communityErrorBody, errorBody } from "./errors";
import type { ImgproxySigner } from "./imgproxy";
import { parseJson } from "./json";
import { toPlaceCard } from "./mappers";
import type { RateDecision, RateLimiter } from "./ratelimit";
import { rateLimited, requestIp } from "./request";
import { authorTag, reviewerHash } from "./reviewer";
import { jsonGuard, plainLimit } from "./validation";

interface CommunityDeps {
  config: Pick<Config, "districtIds" | "community" | "reviews">;
  community: CommunityRepository;
  rateLimiter: RateLimiter;
  clock: Clock;
  signer: ImgproxySigner;
  itemModerator: ItemModerator;
}

/** While the community is off, the list still answers, so that a client can tell "off" from an outage. */
const OFF: CommunityPostsResponse = { mode: "off", district_post_count: 0, items: [], next_cursor: null };

const PAGE_SIZE_MAX = 50;
const INVALID_QUERY = communityErrorBody("INVALID_QUERY");

/** A cursor is a position in one order of one list, as JSON. It is opaque to clients. */
const encodeCursor = (position: unknown): string => Buffer.from(JSON.stringify(position)).toString("base64url");

/** Reads what encodeCursor wrote. `schema` names the list, so that the cursor of another one is refused. */
const cursorOf = <T extends z.ZodType>(schema: T) =>
  z.string().transform((text, ctx): z.output<T> => {
    const cursor = parseJson(Buffer.from(text, "base64url").toString("utf8"), schema);
    if (cursor.ok) return cursor.value;
    ctx.addIssue("not a cursor of this list");
    return z.NEVER;
  });

const positionTime = z.iso.datetime({ precision: 6 }).startsWith("20");
const VOTES_MAX = 2_147_483_647; // PostgreSQL's integer

const postCursor = cursorOf(z.discriminatedUnion("sort", [
  z.strictObject({ sort: z.literal("activity"), activity: positionTime, created: positionTime, id: z.uuidv4() }),
  z.strictObject({ sort: z.literal("newest"), created: positionTime, id: z.uuidv4() }),
  z.strictObject({ sort: z.literal("top"), votes: z.int().min(0).max(VOTES_MAX), created: positionTime, id: z.uuidv4() }),
]));

function postPosition(sort: CommunityPostSort, row: CommunityPostRow): PostPosition {
  const last = { created: row.created_position, id: row.id };
  if (sort === "newest") return { sort, ...last };
  return sort === "top" ? { sort, votes: row.vote_count, ...last } : { sort, activity: row.activity_position, ...last };
}

const [DEFAULT_SORT] = COMMUNITY_POST_SORTS;

/** Strict: an unknown key is an error, so a misspelled filter never returns the unfiltered feed. */
const postsQueryValidator = (districtIds: ReadonlySet<string>) =>
  zValidator(
    "query",
    z.strictObject({
      district_id: z.string().refine((id) => districtIds.has(id), "unknown district"),
      type: z.enum(COMMUNITY_POST_TYPES).optional(),
      open: z.literal("true").optional(),
      mine: z.literal("true").optional(),
      sort: z.enum(COMMUNITY_POST_SORTS).optional(),
      cursor: postCursor.optional(),
      limit: plainLimit(1, PAGE_SIZE_MAX).optional(),
    }).refine(({ cursor, sort = DEFAULT_SORT }) => cursor === undefined || cursor.sort === sort, "cursor of another sort"),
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

const replyCursor = cursorOf(z.tuple([z.literal("replies"), positionTime, z.uuidv4()]));

const repliesQueryValidator = zValidator(
  "query",
  z.strictObject({ cursor: replyCursor.optional(), limit: plainLimit(1, PAGE_SIZE_MAX).optional() }),
  (result, c) => {
    if (!result.success) return c.json(INVALID_QUERY, 400);
  },
);

const INVALID_INPUT = communityErrorBody("INVALID_COMMUNITY_INPUT");
const PLACE_INVALID = communityErrorBody("COMMUNITY_PLACE_INVALID");

const createPostValidator = (districtIds: ReadonlySet<string>) =>
  zValidator(
    "json",
    CreateCommunityPostInputSchema.refine((input) => districtIds.has(input.district_id), "unknown district"),
    (result, c) => {
      if (!result.success) return c.json(INVALID_INPUT, 400);
    },
  );

const createReplyValidator = zValidator("json", CreateCommunityReplyInputSchema, (result, c) => {
  if (!result.success) return c.json(INVALID_INPUT, 400);
});

const updatePostValidator = zValidator("json", UpdateCommunityPostInputSchema, (result, c) => {
  if (!result.success) return c.json(INVALID_INPUT, 400);
});

const updateReplyValidator = zValidator("json", UpdateCommunityReplyInputSchema, (result, c) => {
  if (!result.success) return c.json(INVALID_INPUT, 400);
});

const reportValidator = zValidator("json", ReportCommunityItemInputSchema, (result, c) => {
  if (!result.success) return c.json(INVALID_INPUT, 400);
});

interface Window {
  name: string;
  seconds: number;
  perToken: number;
  perIp: number;
}

const TEN_MINUTES = { name: "10m", seconds: 600 };
const ONE_DAY = { name: "1d", seconds: 86_400 };
/**
 * Contract §2.7. The limits per IP are looser, because many phones share one carrier address. Creating and
 * editing share one allowance, and so do voting, resolving, reopening and deleting ("vote").
 */
const RATE_LIMITS: Readonly<Record<"post" | "reply" | "vote" | "report", readonly Window[]>> = {
  post: [{ ...TEN_MINUTES, perToken: 3, perIp: 15 }, { ...ONE_DAY, perToken: 10, perIp: 60 }],
  reply: [{ ...TEN_MINUTES, perToken: 10, perIp: 50 }, { ...ONE_DAY, perToken: 50, perIp: 250 }],
  vote: [{ ...TEN_MINUTES, perToken: 60, perIp: 300 }],
  report: [{ ...ONE_DAY, perToken: 10, perIp: 50 }],
};

/** Who reads, and when. `hash` is null without a token. */
interface Viewer {
  hash: string | null;
  now: number;
  /** The key of author_tag. */
  secretHex: string;
  signer: ImgproxySigner;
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
    place: isWhole && row.place !== null ? toPlaceCard(row.place, viewer.signer) : null,
    has_voted: row.has_voted,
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

function toCommunityReply(row: CommunityReplyRow, viewer: Viewer): CommunityReply {
  return {
    id: row.id,
    post_id: row.post_id,
    state: row.state,
    ...seenBy(viewer, row.post_id, row),
    is_op: row.is_op,
    vote_count: row.vote_count,
    edited_at: row.edited_at,
    created_at: row.created_at,
    expires_at: row.expires_at,
  };
}

/** Why a post takes no reply from someone to whom findPost gave `post`. Null: it takes one. */
function replyProblem(post: CommunityPostRow | null): "COMMUNITY_ITEM_NOT_FOUND" | "THREAD_CLOSED" | null {
  if (post === null) return "COMMUNITY_ITEM_NOT_FOUND";
  // Also closed: a deleted post, and the caller's own pending or removed one, which no one else can see.
  const isOpen = post.state === "published" && !(post.type === "request" && post.is_resolved);
  return isOpen ? null : "THREAD_CLOSED";
}

const ITEM_PROBLEMS = { COMMUNITY_ITEM_NOT_FOUND: 404, NOT_ITEM_AUTHOR: 403, OWN_ITEM_NOT_ALLOWED: 403, EDIT_WINDOW_CLOSED: 409 } as const;

type ItemKind = "post" | "reply";
type ItemProblem = keyof typeof ITEM_PROBLEMS;

/** Why `viewer` cannot change an item that the repository found for them. Null: they can. Only text has a time limit. */
function changeProblem(
  row: CommunityPostRow | CommunityReplyRow | null, viewer: Viewer, changesText: boolean,
): ItemProblem | null {
  if (row === null || !hasText(row)) return "COMMUNITY_ITEM_NOT_FOUND";
  if (row.author_token_hash !== viewer.hash) return "NOT_ITEM_AUTHOR";
  return changesText && viewer.now >= Date.parse(row.edit_window_end) ? "EDIT_WINDOW_CLOSED" : null;
}

/** Why an item that the repository found for `personHash` takes no vote or report from them. Null: it takes one. */
function outsiderProblem(row: CommunityPostRow | CommunityReplyRow | null, personHash: string): ItemProblem | null {
  if (row === null || !hasText(row)) return "COMMUNITY_ITEM_NOT_FOUND";
  return row.author_token_hash === personHash ? "OWN_ITEM_NOT_ALLOWED" : null;
}

/** A field after an edit: an absent key keeps it, and null or a blank text removes it. */
const edited = (value: string | null | undefined, current: string | null) => (value === undefined ? current : value || null);

export function createCommunityRoutes({ config, community, rateLimiter, clock, signer, itemModerator }: CommunityDeps) {
  const { mode } = config.community;
  const createPost = createPostValidator(config.districtIds);

  const viewerOf = (hash: string | null): Viewer =>
    ({ hash, now: clock.now(), secretHex: config.reviews.hashSecretHex, signer });

  /** ip: null, because an author is never recognized by an IP address. */
  const hashOf = (token: string) => reviewerHash(config.reviews.hashSecretHex, { token, ip: null });

  /** First of all, so that a community that is off says nothing else. */
  const unlessOff = createMiddleware(async (c, next) => {
    if (mode === "off") return c.json(communityErrorBody("COMMUNITY_UNAVAILABLE"), 503);
    await next();
  });

  const whenOn = createMiddleware(async (c, next) => {
    if (mode !== "on") return c.json(communityErrorBody("COMMUNITY_UNAVAILABLE"), 503);
    await next();
  });

  /** Reads X-Author-Token. Without one the request has no author; a malformed one is an error (ADR-F11). */
  const author = createMiddleware<{ Variables: { authorHash: string | null } }>(async (c, next) => {
    const token = c.req.header("x-author-token");
    if (token !== undefined && !REVIEWER_TOKEN.test(token)) {
      return c.json(communityErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
    }
    c.set("authorHash", token === undefined ? null : hashOf(token));
    await next();
  });

  /** For every write: the token is the only proof of authorship, so there is no write without one. */
  const requireAuthor = createMiddleware<{ Variables: { authorHash: string } }>(async (c, next) => {
    const token = c.req.header("x-author-token");
    if (token === undefined || !REVIEWER_TOKEN.test(token)) {
      return c.json(communityErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
    }
    c.set("authorHash", hashOf(token));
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
      items: rows.map((row) => toCommunityReply(row, viewer)),
      next_cursor: hasMore && last !== undefined ? encodeCursor(["replies", last.position, last.id]) : null,
    };
    return { post: toCommunityPost(post, viewer), replies };
  }

  /**
   * Counts one attempt, window by window, and stops at the first that is full: what the 10 minutes refuse
   * does not use up the day, and what the token's limit refuses does not use up its network's.
   */
  async function takeAttempt(c: Context, action: keyof typeof RATE_LIMITS, authorHash: string): Promise<RateDecision> {
    const { hashSecretHex, clientIpHeader } = config.reviews;
    const ipHash = reviewerHash(hashSecretHex, { ip: requestIp(c, clientIpHeader) });
    for (const { name, seconds: windowSeconds, perToken, perIp } of RATE_LIMITS[action]) {
      const key = `community-${action}:${name}`;
      for (const rule of [
        { key: `${key}:token:${authorHash}`, limit: perToken, windowSeconds },
        { key: `${key}:ip:${ipHash}`, limit: perIp, windowSeconds },
      ]) {
        const decision = await rateLimiter.hit([rule]);
        if (!decision.allowed) return decision;
      }
    }
    return { allowed: true };
  }

  const postBody = (row: CommunityPostRow, authorHash: string) =>
    CommunityPostResponseSchema.parse({ post: toCommunityPost(row, viewerOf(authorHash)) });

  /** A repeated client_id returns the first result, unless its author has deleted it, or it was purged or has expired. */
  const answerRepeat = (c: Context, row: CommunityPostRow | null, authorHash: string) =>
    row === null || row.state === "deleted"
      ? c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404)
      : c.json(postBody(row, authorHash), 200);

  const replyBody = (row: CommunityReplyRow, authorHash: string) =>
    CommunityReplyResponseSchema.parse({ reply: toCommunityReply(row, viewerOf(authorHash)) });

  /** As answerRepeat. A client_id belongs to one draft, so using it on another post is a mistake of the client. */
  function answerRepeatedReply(c: Context, row: OwnCommunityReplyRow, postId: string, authorHash: string) {
    const { state } = row;
    if (row.post_id !== postId) return c.json(INVALID_INPUT, 400);
    if (state === "deleted") return c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404);
    return c.json(replyBody({ ...row, state }, authorHash), 200);
  }

  /** Without a problem, the item went away while the request ran. */
  const refuseItem = (c: Context, problem: ItemProblem | null = null) => {
    const code = problem ?? "COMMUNITY_ITEM_NOT_FOUND";
    return c.json(communityErrorBody(code), ITEM_PROBLEMS[code]);
  };

  const findLiveItem = (kind: ItemKind, id: string, viewerHash: string) =>
    kind === "post" ? community.findPost(id, viewerHash) : community.findReply(id, viewerHash);

  async function deleteItem(c: Context, kind: ItemKind, id: string, authorHash: string) {
    const decision = await takeAttempt(c, "vote", authorHash);
    if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);
    const isDeleted = await (kind === "post" ? community.deletePost(id, authorHash) : community.deleteReply(id, authorHash));
    if (isDeleted) return c.body(null, 204);
    const others = await findLiveItem(kind, id, authorHash);
    return refuseItem(c, others === null ? "COMMUNITY_ITEM_NOT_FOUND" : "NOT_ITEM_AUTHOR");
  }

  /** PUT and DELETE of a vote. Both can be repeated, and both answer with what is stored afterwards. */
  async function voteOnItem(c: Context, kind: ItemKind, id: string, voterHash: string) {
    const decision = await takeAttempt(c, "vote", voterHash);
    if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

    if (await community.isBanned(voterHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

    const problem = outsiderProblem(await findLiveItem(kind, id, voterHash), voterHash);
    if (problem !== null) return refuseItem(c, problem);

    await community.setVote(kind, id, voterHash, c.req.method === "PUT");
    const item = await findLiveItem(kind, id, voterHash);
    if (item === null || !hasText(item)) return refuseItem(c);
    return c.json(CommunityVoteResponseSchema.parse({ vote_count: item.vote_count, has_voted: item.has_voted }), 200);
  }

  async function reportItem(c: Context, kind: ItemKind, id: string, reporterHash: string, reason: CommunityReportReason) {
    const decision = await takeAttempt(c, "report", reporterHash);
    if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

    if (await community.isBanned(reporterHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

    const problem = outsiderProblem(await findLiveItem(kind, id, reporterHash), reporterHash);
    if (problem !== null) return refuseItem(c, problem);

    const ip = requestIp(c, config.reviews.clientIpHeader);
    const isStored = await community.createReport(kind, id, {
      reporterHash, reason, ipHash: ip === null ? null : reviewerHash(config.reviews.hashSecretHex, { ip }),
    });
    return isStored ? c.body(null, 204) : refuseItem(c);
  }

  return new Hono()
    .get("/posts", privateRead, postsQueryValidator(config.districtIds), author, async (c) => {
      const viewer = viewerOf(c.get("authorHash"));
      const { district_id: districtId, type = null, open, mine, sort = DEFAULT_SORT, cursor = null, limit = PAGE_SIZE } = c.req.valid("query");
      const isMine = mine === "true";
      if (isMine && viewer.hash === null) return c.json(communityErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
      if (mode === "off") return c.json(OFF, 200);
      const [{ rows, hasMore }, count] = await Promise.all([
        community.findPosts({
          districtId, viewer: viewer.hash, type, isOpen: open === "true", isMine, sort, limit, after: cursor,
        }),
        community.countPosts(districtId),
      ]);
      const last = rows.at(-1);
      const body = CommunityPostsResponseSchema.parse({
        mode,
        district_post_count: count,
        items: rows.map((row) => toCommunityPost(row, viewer)),
        next_cursor: hasMore && last !== undefined ? encodeCursor(postPosition(sort, last)) : null,
      });
      return c.json(body, 200);
    })
    .post("/posts", whenOn, requireAuthor, jsonGuard(INVALID_INPUT), createPost, async (c) => {
      const authorHash = c.get("authorHash");
      const input = c.req.valid("json");
      const texts = { title: input.title, body: input.body || null, authorName: input.author_name || null };
      // The order of the checks is that of spec §3: the first failure answers.
      const contact = checkContact(input.type, texts, input.contact_ack === true);
      if (contact.problem !== null) return c.json(communityErrorBody(contact.problem), 400);

      const decision = await takeAttempt(c, "post", authorHash);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

      if (await community.isBanned(authorHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

      const repeated = await community.findOwnPost(authorHash, input.client_id);
      if (repeated !== null) return answerRepeat(c, repeated, authorHash);

      const placeId = input.place_id === undefined ? null : await community.findTaggablePlace(input.place_id, input.district_id);
      if (input.place_id !== undefined && placeId === null) return c.json(PLACE_INVALID, 400);

      const moderation = await itemModerator.moderateItem(texts);
      if (moderation.action === "block") return c.json(communityErrorBody("COMMUNITY_CONTENT_REJECTED"), 400);

      const created = await community.createPost({
        clientId: input.client_id,
        authorHash,
        districtId: input.district_id,
        type: input.type,
        ...texts,
        placeId,
        status: moderation.action === "review" ? "pending" : "approved",
        moderation: moderation.audit,
      });
      if (created !== null) return c.json(postBody(created, authorHash), 201);
      // A simultaneous request with the same client_id was first.
      return answerRepeat(c, await community.findOwnPost(authorHash, input.client_id), authorHash);
    })
    .get("/posts/:id", privateRead, unlessOff, idParamValidator, author, async (c) => {
      const thread = await findThread(c.req.valid("param").id, c.get("authorHash"), { limit: PAGE_SIZE, after: null });
      if (thread === null) return c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404);
      return c.json(CommunityPostDetailSchema.parse({ mode, ...thread }), 200);
    })
    .get("/posts/:id/replies", privateRead, unlessOff, idParamValidator, repliesQueryValidator, author, async (c) => {
      const { limit = PAGE_SIZE, cursor } = c.req.valid("query");
      const after = cursor === undefined ? null : { at: cursor[1], id: cursor[2] };
      const thread = await findThread(c.req.valid("param").id, c.get("authorHash"), { limit, after });
      if (thread === null) return c.json(communityErrorBody("COMMUNITY_ITEM_NOT_FOUND"), 404);
      return c.json(CommunityRepliesResponseSchema.parse(thread.replies), 200);
    })
    // The order of the checks is that of POST /posts.
    .post("/posts/:id/replies", whenOn, requireAuthor, idParamValidator, jsonGuard(INVALID_INPUT), createReplyValidator, async (c) => {
      const authorHash = c.get("authorHash");
      const postId = c.req.valid("param").id.toLowerCase(); // as PostgreSQL writes it
      const input = c.req.valid("json");
      const texts = { body: input.body, authorName: input.author_name || null };
      const contact = checkContact("reply", { title: null, ...texts }, input.contact_ack === true);
      if (contact.problem !== null) return c.json(communityErrorBody(contact.problem), 400);

      const decision = await takeAttempt(c, "reply", authorHash);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

      if (await community.isBanned(authorHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

      const repeated = await community.findOwnReply(authorHash, input.client_id);
      if (repeated !== null) return answerRepeatedReply(c, repeated, postId, authorHash);

      const refuse = (problem: "COMMUNITY_ITEM_NOT_FOUND" | "THREAD_CLOSED") =>
        problem === "THREAD_CLOSED" ? c.json(communityErrorBody(problem), 409) : c.json(communityErrorBody(problem), 404);
      const post = await community.findPost(postId, authorHash);
      const problem = replyProblem(post);
      if (post === null || problem !== null) return refuse(problem ?? "COMMUNITY_ITEM_NOT_FOUND");

      const placeId = input.place_id === undefined ? null : await community.findTaggablePlace(input.place_id, post.district_id);
      if (input.place_id !== undefined && placeId === null) return c.json(PLACE_INVALID, 400);

      const moderation = await itemModerator.moderateItem({ title: null, ...texts });
      if (moderation.action === "block") return c.json(communityErrorBody("COMMUNITY_CONTENT_REJECTED"), 400);

      const created = await community.createReply({
        clientId: input.client_id,
        authorHash,
        postId,
        ...texts,
        placeId,
        hasContactDetails: contact.hasContactDetails,
        status: moderation.action === "review" ? "pending" : "approved",
        moderation: moderation.audit,
      });
      if (created !== null) return c.json(replyBody(created, authorHash), 201);
      // A simultaneous request with the same client_id was first, or the thread closed in the meantime. With
      // neither, the client_id belongs to a purged or expired reply.
      const first = await community.findOwnReply(authorHash, input.client_id);
      if (first !== null) return answerRepeatedReply(c, first, postId, authorHash);
      return refuse(replyProblem(await community.findPost(postId, authorHash)) ?? "COMMUNITY_ITEM_NOT_FOUND");
    })
    .patch("/posts/:id", whenOn, requireAuthor, idParamValidator, jsonGuard(INVALID_INPUT), updatePostValidator, async (c) => {
      const authorHash = c.get("authorHash");
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      const { is_resolved: isResolved = null, contact_ack: contactAck, ...changes } = input;
      const changesText = Object.keys(changes).length > 0;
      const decision = await takeAttempt(c, changesText ? "post" : "vote", authorHash);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

      if (await community.isBanned(authorHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

      const post = await community.findPost(id, authorHash);
      const problem = changeProblem(post, viewerOf(authorHash), changesText);
      if (post === null || problem !== null) return refuseItem(c, problem);
      if (isResolved !== null && post.type === "discussion") return c.json(INVALID_INPUT, 400);

      let edit: CommunityPostEdit | null = null;
      if (changesText) {
        const placeId = changes.place_id ? await community.findTaggablePlace(changes.place_id, post.district_id) : changes.place_id;
        if (changes.place_id && placeId === null) return c.json(PLACE_INVALID, 400);

        const texts = {
          title: edited(changes.title, post.title),
          body: edited(changes.body, post.body),
          authorName: edited(changes.author_name, post.author_name),
        };
        // The whole text, not only what changed. These rules come late, because they need the post's type.
        const contact = checkContact(post.type, texts, contactAck === true);
        if (contact.problem !== null) return c.json(communityErrorBody(contact.problem), 400);

        const moderation = await itemModerator.moderateItem(texts);
        if (moderation.action === "block") return c.json(communityErrorBody("COMMUNITY_CONTENT_REJECTED"), 400);

        edit = {
          ...texts,
          placeId,
          status: moderation.action === "review" ? "pending" : "approved",
          moderation: moderation.audit,
        };
      }
      const updated = await community.updatePost(id, authorHash, { edit, isResolved });
      if (updated === null) return refuseItem(c);
      return c.json(postBody(updated, authorHash), 200);
    })
    // In every mode, and for banned authors too: erasing one's own text is never refused (ADR-F12).
    .delete("/posts/:id", requireAuthor, idParamValidator, (c) => deleteItem(c, "post", c.req.valid("param").id, c.get("authorHash")))
    .patch("/replies/:id", whenOn, requireAuthor, idParamValidator, jsonGuard(INVALID_INPUT), updateReplyValidator, async (c) => {
      const authorHash = c.get("authorHash");
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      const decision = await takeAttempt(c, "reply", authorHash);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

      if (await community.isBanned(authorHash)) return c.json(communityErrorBody("AUTHOR_BANNED"), 403);

      const reply = await community.findReply(id, authorHash);
      const problem = changeProblem(reply, viewerOf(authorHash), true);
      if (reply === null || problem !== null) return refuseItem(c, problem);

      const placeId = input.place_id ? await community.findTaggablePlace(input.place_id, reply.district_id) : input.place_id;
      if (input.place_id && placeId === null) return c.json(PLACE_INVALID, 400);

      const texts = {
        title: null,
        body: edited(input.body, reply.body),
        authorName: edited(input.author_name, reply.author_name),
      };
      const contact = checkContact("reply", texts, input.contact_ack === true);
      if (contact.problem !== null) return c.json(communityErrorBody(contact.problem), 400);

      const moderation = await itemModerator.moderateItem(texts);
      if (moderation.action === "block") return c.json(communityErrorBody("COMMUNITY_CONTENT_REJECTED"), 400);

      const updated = await community.updateReply(id, authorHash, {
        ...texts,
        hasContactDetails: contact.hasContactDetails,
        placeId,
        status: moderation.action === "review" ? "pending" : "approved",
        moderation: moderation.audit,
      });
      if (updated === null) return refuseItem(c);
      return c.json(replyBody(updated, authorHash), 200);
    })
    .delete("/replies/:id", requireAuthor, idParamValidator, (c) => deleteItem(c, "reply", c.req.valid("param").id, c.get("authorHash")))
    .on(["PUT", "DELETE"], "/posts/:id/vote", whenOn, requireAuthor, idParamValidator, (c) => voteOnItem(c, "post", c.req.valid("param").id, c.get("authorHash")))
    .on(["PUT", "DELETE"], "/replies/:id/vote", whenOn, requireAuthor, idParamValidator, (c) => voteOnItem(c, "reply", c.req.valid("param").id, c.get("authorHash")))
    .post("/posts/:id/report", whenOn, requireAuthor, idParamValidator, jsonGuard(INVALID_INPUT), reportValidator, (c) =>
      reportItem(c, "post", c.req.valid("param").id, c.get("authorHash"), c.req.valid("json").reason))
    .post("/replies/:id/report", whenOn, requireAuthor, idParamValidator, jsonGuard(INVALID_INPUT), reportValidator, (c) =>
      reportItem(c, "reply", c.req.valid("param").id, c.get("authorHash"), c.req.valid("json").reason));
}
