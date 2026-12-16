// The district food community (contract v0.7 §2.7), mounted at /api/v1/food/community.
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { CommunityPost, CommunityPostsResponse } from "../types";
import type { CommunityPostRow, CommunityRepository } from "./community_repository";
import type { Config } from "./config";
import { errorBody } from "./errors";

interface CommunityDeps {
  config: Pick<Config, "districtIds" | "community">;
  community: CommunityRepository;
}

/** While the community is off, the list still answers, so that a client can tell "off" from an outage. */
const OFF: CommunityPostsResponse = { mode: "off", district_post_count: 0, items: [], next_cursor: null };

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
      return c.json(errorBody("INVALID_QUERY", "Invalid community query: a parameter is unknown or out of range."), 400);
    },
  );

/** A published post as a reader without a token sees it. */
function toCommunityPost(row: CommunityPostRow): CommunityPost {
  return {
    id: row.id,
    district_id: row.district_id,
    type: row.type,
    state: "published",
    title: row.title,
    body: row.body,
    author_name: row.author_name,
    author_tag: null, // C-02
    place: null, // C-12
    is_resolved: row.is_resolved,
    vote_count: row.vote_count,
    reply_count: row.reply_count,
    has_voted: false, // C-07
    is_mine: false, // C-02: the list does not read X-Author-Token yet
    editable_until: null,
    edited_at: row.edited_at,
    created_at: row.created_at,
    last_activity_at: row.last_activity_at,
    expires_at: row.expires_at,
  };
}

export function createCommunityRoutes({ config, community }: CommunityDeps) {
  return new Hono().get("/posts", postsQueryValidator(config.districtIds), async (c) => {
    const { mode } = config.community;
    if (mode === "off") return c.json(OFF, 200);
    const { district_id: districtId } = c.req.valid("query");
    const [rows, count] = await Promise.all([community.findPosts(districtId), community.countPosts(districtId)]);
    const body: CommunityPostsResponse = {
      mode,
      district_post_count: count,
      items: rows.map(toCommunityPost),
      next_cursor: null, // C-08
    };
    return c.json(body, 200);
  });
}
