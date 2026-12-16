// All SQL of the district community (contract v0.7 §2.7). Rows are mapped to DTOs in community.ts.
import type { CommunityItemState, CommunityPostType, CommunityReply } from "../types";
import type { PgPool } from "./db";
import type { ModerationAudit } from "./moderation";

/** A row of ugc.community_posts as the API sends it. The CHECK constraints of 0026 enforce the types. */
export interface CommunityPostRow {
  id: string;
  district_id: string;
  type: CommunityPostType;
  state: CommunityItemState;
  /** Never sent: it tells whose post this is. */
  author_token_hash: string;
  title: string | null;
  body: string | null;
  author_name: string | null;
  is_resolved: boolean;
  vote_count: number;
  reply_count: number;
  edited_at: string | null;
  created_at: string;
  /** The end of the author's 15 minutes, whoever asks and whether or not it has passed. */
  edit_window_end: string;
  last_activity_at: string;
  expires_at: string | null;
}

/** A row of ugc.community_replies as the API sends it. */
export interface CommunityReplyRow {
  id: string;
  post_id: string;
  state: CommunityReply["state"];
  /** Never sent: it tells whose reply this is. */
  author_token_hash: string;
  /** Whether the post's author wrote it. */
  is_op: boolean;
  body: string | null;
  author_name: string | null;
  vote_count: number;
  edited_at: string | null;
  created_at: string;
  edit_window_end: string;
  expires_at: string | null;
  /** created_at in UTC to the microsecond: where the next page starts. Never sent as it is. */
  position: string;
}

/** A reply as its author stored it. Unlike the replies of a thread, it can be a deleted one. */
export type OwnCommunityReplyRow = Omit<CommunityReplyRow, "state"> & { state: CommunityItemState };

/** A post that passed every check, ready to be stored. */
export interface NewCommunityPost {
  clientId: string;
  authorHash: string;
  districtId: string;
  type: CommunityPostType;
  title: string;
  body: string | null;
  authorName: string | null;
  status: "approved" | "pending";
  moderation: ModerationAudit;
}

/** A reply that passed every check, ready to be stored. */
export interface NewCommunityReply {
  clientId: string;
  authorHash: string;
  postId: string;
  body: string;
  authorName: string | null;
  /** Decides when the reply expires (ADR-F12). */
  hasContactDetails: boolean;
  status: "approved" | "pending";
  moderation: ModerationAudit;
}

/** The last reply of a page. The next page starts after it. */
export interface ReplyPosition {
  at: string;
  id: string;
}

export interface ReplyPage {
  limit: number;
  after: ReplyPosition | null;
}

/** The contract's default page size. Cursors, filters and the other orders of the feed come with C-08. */
export const PAGE_SIZE = 20;

export function createCommunityRepository(sql: PgPool) {
  /** A timestamptz expression as the contract writes it: ISO 8601 in Asia/Dhaka. */
  const dhaka = (expression: string) =>
    sql.unsafe(`to_char((${expression}) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"')`);

  /** Items that everyone can see. Expiry is added in C-11. */
  const isPublished = () => sql`moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL`;

  /** The moderation status and the deletion as the one state that clients see. */
  const stateColumn = () => sql`
    CASE WHEN deleted_at IS NOT NULL THEN 'deleted'
         WHEN moderation_status = 'approved' THEN 'published'
         WHEN moderation_status = 'pending' THEN 'pending'
         ELSE 'removed' END AS state`;

  const postColumns = () => sql`
    id, district_id, type, ${stateColumn()}, author_token_hash, title, body, author_name,
    resolved_at IS NOT NULL AS is_resolved, vote_count, reply_count,
    ${dhaka("edited_at")} AS edited_at,
    ${dhaka("created_at")} AS created_at,
    ${dhaka("created_at + interval '15 minutes'")} AS edit_window_end,
    ${dhaka("last_activity_at")} AS last_activity_at,
    CASE WHEN type = 'request' THEN ${dhaka("last_activity_at + interval '60 days'")} END AS expires_at`;

  const replyColumns = () => sql`
    id, post_id, ${stateColumn()}, author_token_hash, body, author_name, vote_count,
    author_token_hash = (SELECT p.author_token_hash FROM ugc.community_posts p WHERE p.id = community_replies.post_id) AS is_op,
    ${dhaka("edited_at")} AS edited_at,
    ${dhaka("created_at")} AS created_at,
    ${dhaka("created_at + interval '15 minutes'")} AS edit_window_end,
    CASE WHEN has_contact_details THEN ${dhaka("created_at + interval '60 days'")} END AS expires_at,
    to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position`;

  return {
    /** The published posts of a district, latest activity first. */
    async findPosts(districtId: string): Promise<CommunityPostRow[]> {
      return sql<CommunityPostRow[]>`
        SELECT ${postColumns()}
        FROM ugc.community_posts
        WHERE district_id = ${districtId} AND ${isPublished()}
        ORDER BY community_posts.last_activity_at DESC, community_posts.created_at DESC, id
        LIMIT ${PAGE_SIZE}`;
    },

    /** How many published posts a district has, whatever the page or the filters show. */
    async countPosts(districtId: string): Promise<number> {
      const [row] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ugc.community_posts WHERE district_id = ${districtId} AND ${isPublished()}`;
      return row!.n;
    },

    /**
     * A post by ID, when `viewer` (an author_token_hash, or null) may see it: a published one, the viewer's
     * own pending or rejected one, or the shell of a deleted one that still has replies.
     */
    async findPost(id: string, viewer: string | null): Promise<CommunityPostRow | null> {
      const [row] = await sql<CommunityPostRow[]>`
        SELECT ${postColumns()} FROM ugc.community_posts
        WHERE id = ${id} AND (
          ${isPublished()}
          OR (author_token_hash = ${viewer} AND deleted_at IS NULL AND purged_at IS NULL)
          OR (moderation_status = 'approved' AND deleted_at IS NOT NULL AND purged_at IS NULL AND reply_count > 0)
        )`;
      return row ?? null;
    },

    /** Whether a moderator's ban on this author holds now. */
    async isBanned(authorHash: string): Promise<boolean> {
      const rows = await sql`
        SELECT 1 FROM ugc.community_bans
        WHERE author_token_hash = ${authorHash} AND (expires_at IS NULL OR expires_at > now()) LIMIT 1`;
      return rows.length > 0;
    },

    /** The post this author stored with a client_id, whatever its moderation status. Null also when it was purged. */
    async findOwnPost(authorHash: string, clientId: string): Promise<CommunityPostRow | null> {
      const [row] = await sql<CommunityPostRow[]>`
        SELECT ${postColumns()} FROM ugc.community_posts
        WHERE author_token_hash = ${authorHash} AND client_id = ${clientId} AND purged_at IS NULL`;
      return row ?? null;
    },

    /** Stores a post. Null when this author has already used the client_id, also in a request still running. */
    async createPost(post: NewCommunityPost): Promise<CommunityPostRow | null> {
      const { moderation } = post;
      const [row] = await sql<CommunityPostRow[]>`
        INSERT INTO ugc.community_posts (
          client_id, author_token_hash, district_id, type, title, body, author_name, moderation_status,
          moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
          moderation_degraded
        ) VALUES (
          ${post.clientId}, ${post.authorHash}, ${post.districtId}, ${post.type}, ${post.title}, ${post.body},
          ${post.authorName}, ${post.status}, ${moderation.source}, ${moderation.category}, ${moderation.confidence},
          ${moderation.reason}, ${moderation.judge}, ${moderation.degraded}
        )
        ON CONFLICT (author_token_hash, client_id) DO NOTHING
        RETURNING ${postColumns()}`;
      return row ?? null;
    },

    /**
     * One page of a thread, oldest first, and whether another page follows it: the published replies, and
     * the viewer's own pending and rejected ones.
     */
    async findReplies(
      postId: string,
      viewer: string | null,
      page: ReplyPage,
    ): Promise<{ rows: CommunityReplyRow[]; hasMore: boolean }> {
      // ::text first: as a timestamptz parameter, the driver would round the position to a millisecond.
      const after = page.after === null
        ? sql``
        : sql`AND (community_replies.created_at, id) > (${page.after.at}::text::timestamptz, ${page.after.id}::uuid)`;
      const rows = await sql<CommunityReplyRow[]>`
        SELECT ${replyColumns()}
        FROM ugc.community_replies
        WHERE post_id = ${postId} AND deleted_at IS NULL AND purged_at IS NULL
          AND (moderation_status = 'approved' OR author_token_hash = ${viewer}) ${after}
        ORDER BY community_replies.created_at, id
        LIMIT ${page.limit + 1}`;
      return { rows: rows.slice(0, page.limit), hasMore: rows.length > page.limit };
    },

    /** The reply this author stored with a client_id, on any post. Null also when it was purged. */
    async findOwnReply(authorHash: string, clientId: string): Promise<OwnCommunityReplyRow | null> {
      const [row] = await sql<OwnCommunityReplyRow[]>`
        SELECT ${replyColumns()} FROM ugc.community_replies
        WHERE author_token_hash = ${authorHash} AND client_id = ${clientId} AND purged_at IS NULL`;
      return row ?? null;
    },

    /**
     * Stores a reply, if its post takes one at this moment: a published post that is not a resolved request.
     * Null when it does not, or when this author has already used the client_id.
     */
    async createReply(reply: NewCommunityReply): Promise<CommunityReplyRow | null> {
      const { moderation } = reply;
      const [row] = await sql<CommunityReplyRow[]>`
        INSERT INTO ugc.community_replies (
          client_id, author_token_hash, post_id, body, author_name, has_contact_details, moderation_status,
          moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
          moderation_degraded
        )
        SELECT ${reply.clientId}::uuid, ${reply.authorHash}, id, ${reply.body}, ${reply.authorName},
               ${reply.hasContactDetails}::boolean, ${reply.status}, ${moderation.source}, ${moderation.category},
               ${moderation.confidence}::double precision, ${moderation.reason}, ${moderation.judge}, ${moderation.degraded}
        FROM ugc.community_posts
        WHERE id = ${reply.postId} AND ${isPublished()} AND NOT (type = 'request' AND resolved_at IS NOT NULL)
        ON CONFLICT (author_token_hash, client_id) DO NOTHING
        RETURNING ${replyColumns()}`;
      return row ?? null;
    },
  };
}

export type CommunityRepository = ReturnType<typeof createCommunityRepository>;
