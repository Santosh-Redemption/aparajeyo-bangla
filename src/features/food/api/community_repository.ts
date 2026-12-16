// All SQL of the district community (contract v0.7 §2.7). Rows are mapped to DTOs in community.ts.
import type {
  CommunityItemState, CommunityPostSort, CommunityPostType, CommunityReply, CommunityReportReason, FoodCategory, PlaceSource,
} from "../types";
import type { PgPool } from "./db";
import type { ModerationAudit } from "./moderation";

/** A tagged place that everyone may see, with what a card shows of it. */
export interface PlaceCardRow {
  id: string;
  district_id: string;
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  thumb_s3_key: string | null;
  rating: number | null;
  lng: number;
  lat: number;
  /** As PinRow.credits. */
  credits: PlaceSource[];
}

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
  /** Null: no tag, or a place that is not visible now. */
  place: PlaceCardRow | null;
  is_resolved: boolean;
  vote_count: number;
  /** Whether the reader of the row upvoted it. */
  has_voted: boolean;
  reply_count: number;
  edited_at: string | null;
  created_at: string;
  /** The end of the author's 15 minutes, whoever asks and whether or not it has passed. */
  edit_window_end: string;
  last_activity_at: string;
  expires_at: string | null;
  /** created_at and last_activity_at in UTC to the microsecond: where the next page starts. Never sent as they are. */
  created_position: string;
  activity_position: string;
}

/** A row of ugc.community_replies as the API sends it. */
export interface CommunityReplyRow {
  id: string;
  post_id: string;
  /** The post's district. Never sent. */
  district_id: string;
  state: CommunityReply["state"];
  /** Never sent: it tells whose reply this is. */
  author_token_hash: string;
  /** Whether the post's author wrote it. */
  is_op: boolean;
  body: string | null;
  author_name: string | null;
  /** As on a post. */
  place: PlaceCardRow | null;
  vote_count: number;
  has_voted: boolean;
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
  placeId: string | null;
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
  placeId: string | null;
  /** Decides when the reply expires (ADR-F12). */
  hasContactDetails: boolean;
  status: "approved" | "pending";
  moderation: ModerationAudit;
}

/** The whole text of an item after its author's edit, so that what is stored is what was moderated. */
interface CommunityItemEdit {
  body: string | null;
  authorName: string | null;
  /** The new tag, from findTaggablePlace, or null for none. Undefined: the tag stays, also if its place is hidden now. */
  placeId: string | null | undefined;
  /** Where the moderation puts the item, unless it is pending: only a moderator takes it out of that. */
  status: "approved" | "pending";
  moderation: ModerationAudit;
}

export interface CommunityPostEdit extends CommunityItemEdit {
  title: string | null;
}

export interface CommunityReplyEdit extends CommunityItemEdit {
  hasContactDetails: boolean;
}

export interface NewCommunityReport {
  reporterHash: string;
  /** Null when the address is not known. */
  ipHash: string | null;
  reason: CommunityReportReason;
}

/** What GET /posts asks for, and who asks. */
export interface PostsQuery {
  districtId: string;
  viewer: string | null;
  /** Null: every type. */
  type: CommunityPostType | null;
  /** Only published questions and requests that still wait for an answer. */
  isOpen: boolean;
  /** Only the viewer's own posts, pending and rejected ones included. */
  isMine: boolean;
  sort: CommunityPostSort;
  limit: number;
  /** Of the same sort. */
  after: PostPosition | null;
}

/** The last post of a page, by what its order compares. The next page starts after it. */
export type PostPosition =
  | { sort: "activity"; activity: string; created: string; id: string }
  | { sort: "newest"; created: string; id: string }
  | { sort: "top"; votes: number; created: string; id: string };

/** The last reply of a page. The next page starts after it. */
export interface ReplyPosition {
  at: string;
  id: string;
}

export interface ReplyPage {
  limit: number;
  after: ReplyPosition | null;
}

/** The contract's default page size. */
export const PAGE_SIZE = 20;

export function createCommunityRepository(sql: PgPool) {
  /** A timestamptz expression as the contract writes it: ISO 8601 in Asia/Dhaka. */
  const dhaka = (expression: string) =>
    sql.unsafe(`to_char((${expression}) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"')`);

  /** A timestamptz column as a position: in UTC to the microsecond, which is what PostgreSQL compares. */
  const position = (column: "created_at" | "last_activity_at") =>
    sql.unsafe(`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`);

  /** ::text first: as a timestamptz parameter, the driver would round the position to a millisecond. */
  const instant = (at: string) => sql`${at}::text::timestamptz`;

  /** Items that everyone can see, unless they have expired. */
  const isPublished = () => sql`moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL`;

  /** Contract §2.7: a request ends 60 days after its last activity. */
  const isPostUnexpired = () => sql`NOT (type = 'request' AND last_activity_at <= now() - interval '60 days')`;

  /** A reply with contact details ends 60 days after it was written. One in an expired request ends with it. */
  const isReplyUnexpired = () => sql`NOT (has_contact_details AND created_at <= now() - interval '60 days')`;

  /** An item of which a moderator, its author or the purge has erased nothing. */
  const isWhole = () => sql`moderation_status <> 'rejected' AND deleted_at IS NULL AND purged_at IS NULL`;

  /** The moderation status and the deletion as the one state that clients see. */
  const stateColumn = () => sql`
    CASE WHEN deleted_at IS NOT NULL THEN 'deleted'
         WHEN moderation_status = 'approved' THEN 'published'
         WHEN moderation_status = 'pending' THEN 'pending'
         ELSE 'removed' END AS state`;

  /** Place `p` is one that everyone sees on the map. */
  const isVisiblePlace = () => sql`p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden`;

  /** The card of the place that an item tags, or NULL while the place is hidden or inactive. */
  const placeColumn = (item: "community_posts" | "community_replies") => sql`(
    SELECT jsonb_build_object(
      'id', p.id, 'district_id', p.district_id, 'name_en', p.eff_name_en, 'name_bn', p.eff_name_bn,
      'category', p.category, 'thumb_s3_key', p.wikimedia_s3_keys ->> 0, 'rating', ps.rating::float8,
      'lng', ST_X(p.eff_geom), 'lat', ST_Y(p.eff_geom),
      -- An ODbL row is credited to OSM, whatever its source (ADR-F02).
      'credits', ARRAY(
        SELECT DISTINCT CASE WHEN c.license = 'ODbL-1.0' THEN 'osm' ELSE c.source END
        FROM (SELECT p.source, p.source_license AS license
              UNION ALL
              SELECT r.source, r.license FROM place_source_records r WHERE r.place_id = p.id) c))
    FROM places t
    -- A merge moves the tags it finds. One stored while the merge ran still names the merged place.
    JOIN places p ON p.id = coalesce(t.merged_into, t.id)
    LEFT JOIN ugc.place_stats ps ON ps.place_id = p.id
    WHERE t.id = ${sql(item)}.place_id AND ${isVisiblePlace()}
  ) AS place`;

  const postColumns = (viewer: string | null) => sql`
    id, district_id, type, ${stateColumn()}, author_token_hash, title, body, author_name,
    ${placeColumn("community_posts")}, resolved_at IS NOT NULL AS is_resolved, vote_count, reply_count,
    EXISTS (SELECT 1 FROM ugc.community_votes v WHERE v.post_id = community_posts.id AND v.voter_token_hash = ${viewer}) AS has_voted,
    ${dhaka("edited_at")} AS edited_at,
    ${dhaka("created_at")} AS created_at,
    ${dhaka("created_at + interval '15 minutes'")} AS edit_window_end,
    ${dhaka("last_activity_at")} AS last_activity_at,
    CASE WHEN type = 'request' THEN ${dhaka("last_activity_at + interval '60 days'")} END AS expires_at,
    ${position("created_at")} AS created_position, ${position("last_activity_at")} AS activity_position`;

  const replyColumns = (viewer: string | null) => sql`
    id, post_id, ${stateColumn()}, author_token_hash, body, author_name, ${placeColumn("community_replies")}, vote_count,
    (SELECT p.district_id FROM ugc.community_posts p WHERE p.id = community_replies.post_id) AS district_id,
    EXISTS (SELECT 1 FROM ugc.community_votes v WHERE v.reply_id = community_replies.id AND v.voter_token_hash = ${viewer}) AS has_voted,
    author_token_hash = (SELECT p.author_token_hash FROM ugc.community_posts p WHERE p.id = community_replies.post_id) AS is_op,
    ${dhaka("edited_at")} AS edited_at,
    ${dhaka("created_at")} AS created_at,
    ${dhaka("created_at + interval '15 minutes'")} AS edit_window_end,
    CASE WHEN has_contact_details THEN ${dhaka("created_at + interval '60 days'")} END AS expires_at,
    ${position("created_at")} AS position`;

  /** The columns are qualified, because postColumns gives the same names to texts. Every order ends with the ID, so no two posts tie. */
  const postOrder = (sort: CommunityPostSort) => {
    const newest = sql`community_posts.created_at DESC, id`;
    if (sort === "newest") return newest;
    return sort === "top" ? sql`community_posts.vote_count DESC, ${newest}` : sql`community_posts.last_activity_at DESC, ${newest}`;
  };

  /**
   * Posts that postOrder puts after `last`. The orders mix directions, so one row comparison cannot say it.
   * The first comparison repeats what the rest implies: it is the one that an index can start from.
   */
  const isPostAfter = (last: PostPosition) => {
    const created = instant(last.created);
    const isOlder = sql`(created_at <= ${created} AND (created_at < ${created} OR id > ${last.id}::uuid))`;
    if (last.sort === "newest") return isOlder;
    if (last.sort === "top") return sql`(vote_count <= ${last.votes} AND (vote_count < ${last.votes} OR ${isOlder}))`;
    const activity = instant(last.activity);
    return sql`(last_activity_at <= ${activity} AND (last_activity_at < ${activity} OR ${isOlder}))`;
  };

  /** What everyone sees in a feed: published posts, and the shells of deleted ones that still have replies. */
  const isInFeed = () => sql`
    moderation_status = 'approved' AND purged_at IS NULL AND (deleted_at IS NULL OR reply_count > 0)`;

  /** A post of `viewer`, whatever a moderator decided about it. */
  const isOwnPost = (viewer: string | null) =>
    sql`author_token_hash = ${viewer} AND deleted_at IS NULL AND purged_at IS NULL`;

  /**
   * Posts that `viewer` (an author_token_hash, or null) may see by ID: the published ones, the viewer's own
   * pending and rejected ones, and the shells of deleted ones that still have replies.
   */
  const isPostVisibleTo = (viewer: string | null) => sql`(
    (${isInFeed()}) OR (${isOwnPost(viewer)})
  )`;

  /** Replies of a thread that has not expired and that `viewer` may see. */
  const isInLiveThread = (viewer: string | null) => sql`EXISTS (
    SELECT 1 FROM ugc.community_posts
    WHERE id = community_replies.post_id AND ${isPostVisibleTo(viewer)} AND ${isPostUnexpired()}
  )`;

  /** FROM and WHERE of a post or reply that `person` may vote on or report: a public one of someone else. */
  const publicItemOfOthers = (kind: "post" | "reply", id: string, person: string) =>
    kind === "post"
      ? sql`FROM ugc.community_posts
            WHERE id = ${id} AND author_token_hash <> ${person} AND ${isPublished()} AND ${isPostUnexpired()}`
      : sql`FROM ugc.community_replies
            WHERE id = ${id} AND author_token_hash <> ${person} AND ${isPublished()} AND ${isReplyUnexpired()}
              AND ${isInLiveThread(person)}`;

  /** What an edit of a post and of a reply have in common. */
  const editedColumns = ({ moderation, ...edit }: CommunityItemEdit) => sql`
    body = ${edit.body}, author_name = ${edit.authorName},
    place_id = ${edit.placeId === undefined ? sql`place_id` : sql`${edit.placeId}`},
    moderation_status = CASE WHEN moderation_status = 'pending' THEN 'pending' ELSE ${edit.status} END,
    moderation_source = ${moderation.source}, moderation_category = ${moderation.category},
    moderation_confidence = ${moderation.confidence}, moderation_reason = ${moderation.reason},
    moderation_judge = ${moderation.judge}, moderation_degraded = ${moderation.degraded},
    report_immune = false, edited_at = now()`;

  /** Everything that an author wrote in an item, or that repeats it. */
  const erasedColumns = () => sql`
    body = NULL, author_name = NULL, place_id = NULL, moderation_reason = NULL, deleted_at = coalesce(deleted_at, now())`;

  return {
    /** One page of the posts of a district that pass the filters, and whether another page follows it. */
    async findPosts(
      { districtId, viewer, type, isOpen, isMine, sort, limit, after }: PostsQuery,
    ): Promise<{ rows: CommunityPostRow[]; hasMore: boolean }> {
      const rows = await sql<CommunityPostRow[]>`
        SELECT ${postColumns(viewer)}
        FROM ugc.community_posts
        WHERE district_id = ${districtId} AND ${isMine ? isOwnPost(viewer) : isInFeed()} AND ${isPostUnexpired()}
          ${type === null ? sql`` : sql`AND type = ${type}`}
          ${isOpen ? sql`AND ${isPublished()} AND type <> 'discussion' AND resolved_at IS NULL` : sql``}
          ${after === null ? sql`` : sql`AND ${isPostAfter(after)}`}
        ORDER BY ${postOrder(sort)}
        LIMIT ${limit + 1}`;
      return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
    },

    /** How many published and unexpired posts a district has, whatever the page or the filters show. */
    async countPosts(districtId: string): Promise<number> {
      const [row] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ugc.community_posts
        WHERE district_id = ${districtId} AND ${isPublished()} AND ${isPostUnexpired()}`;
      return row!.n;
    },

    /** A post by ID, when it has not expired and `viewer` may see it. */
    async findPost(id: string, viewer: string | null): Promise<CommunityPostRow | null> {
      const [row] = await sql<CommunityPostRow[]>`
        SELECT ${postColumns(viewer)} FROM ugc.community_posts
        WHERE id = ${id} AND ${isPostVisibleTo(viewer)} AND ${isPostUnexpired()}`;
      return row ?? null;
    },

    /** A reply by ID, when it has not expired and `viewer` may see it and its thread. */
    async findReply(id: string, viewer: string): Promise<CommunityReplyRow | null> {
      const [row] = await sql<CommunityReplyRow[]>`
        SELECT ${replyColumns(viewer)} FROM ugc.community_replies
        WHERE id = ${id} AND deleted_at IS NULL AND purged_at IS NULL AND ${isReplyUnexpired()}
          AND (moderation_status = 'approved' OR author_token_hash = ${viewer})
          AND ${isInLiveThread(viewer)}`;
      return row ?? null;
    },

    /**
     * Changes a post of this author: its text, whether it is resolved, or both. Null leaves one as it is.
     * Returns null when the post was rejected, deleted or purged in the meantime, or has expired.
     */
    async updatePost(
      id: string,
      authorHash: string,
      { edit, isResolved }: { edit: CommunityPostEdit | null; isResolved: boolean | null },
    ): Promise<CommunityPostRow | null> {
      const resolvedAt = isResolved === null ? sql`resolved_at` : isResolved ? sql`coalesce(resolved_at, now())` : sql`NULL`;
      const [row] = await sql<CommunityPostRow[]>`
        UPDATE ugc.community_posts
        SET resolved_at = ${resolvedAt} ${edit === null ? sql`` : sql`, title = ${edit.title}, ${editedColumns(edit)}`}
        WHERE id = ${id} AND author_token_hash = ${authorHash} AND ${isWhole()} AND ${isPostUnexpired()}
        RETURNING ${postColumns(authorHash)}`;
      return row ?? null;
    },

    /**
     * Erases a post of this author for good, whatever its state, and marks it as deleted. The row stays,
     * because others may have replied. False: this author has no such post. Doing it twice changes nothing.
     */
    async deletePost(id: string, authorHash: string): Promise<boolean> {
      const { count } = await sql`
        UPDATE ugc.community_posts SET title = NULL, ${erasedColumns()}
        WHERE id = ${id} AND author_token_hash = ${authorHash}`;
      return count > 0;
    },

    /** As deletePost. */
    async deleteReply(id: string, authorHash: string): Promise<boolean> {
      const { count } = await sql`
        UPDATE ugc.community_replies SET has_contact_details = false, ${erasedColumns()}
        WHERE id = ${id} AND author_token_hash = ${authorHash}`;
      return count > 0;
    },

    /** Changes a reply of this author. Null when it was rejected, deleted or purged in the meantime, or has expired. */
    async updateReply(id: string, authorHash: string, edit: CommunityReplyEdit): Promise<CommunityReplyRow | null> {
      const [row] = await sql<CommunityReplyRow[]>`
        UPDATE ugc.community_replies
        SET has_contact_details = ${edit.hasContactDetails}, ${editedColumns(edit)}
        WHERE id = ${id} AND author_token_hash = ${authorHash} AND ${isWhole()} AND ${isReplyUnexpired()}
          AND ${isInLiveThread(authorHash)}
        RETURNING ${replyColumns(authorHash)}`;
      return row ?? null;
    },

    /** What a tag on `id` is stored as: the place, or the survivor it was merged into. Null: not a visible food place of the district. */
    async findTaggablePlace(id: string, districtId: string): Promise<string | null> {
      const [row] = await sql<{ id: string }[]>`
        SELECT p.id FROM places t JOIN places p ON p.id = coalesce(t.merged_into, t.id)
        WHERE t.id = ${id} AND p.district_id = ${districtId} AND ${isVisiblePlace()}`;
      return row?.id ?? null;
    },

    /** Whether a moderator's ban on this author holds now. */
    async isBanned(authorHash: string): Promise<boolean> {
      const rows = await sql`
        SELECT 1 FROM ugc.community_bans
        WHERE author_token_hash = ${authorHash} AND (expires_at IS NULL OR expires_at > now()) LIMIT 1`;
      return rows.length > 0;
    },

    /** The post this author stored with a client_id, whatever its moderation status. Null also when it was purged or has expired. */
    async findOwnPost(authorHash: string, clientId: string): Promise<CommunityPostRow | null> {
      const [row] = await sql<CommunityPostRow[]>`
        SELECT ${postColumns(authorHash)} FROM ugc.community_posts
        WHERE author_token_hash = ${authorHash} AND client_id = ${clientId} AND purged_at IS NULL AND ${isPostUnexpired()}`;
      return row ?? null;
    },

    /** Stores a post. Null when this author has already used the client_id, also in a request still running. */
    async createPost(post: NewCommunityPost): Promise<CommunityPostRow | null> {
      const { moderation } = post;
      const [row] = await sql<CommunityPostRow[]>`
        INSERT INTO ugc.community_posts (
          client_id, author_token_hash, district_id, type, title, body, author_name, place_id, moderation_status,
          moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
          moderation_degraded
        ) VALUES (
          ${post.clientId}, ${post.authorHash}, ${post.districtId}, ${post.type}, ${post.title}, ${post.body},
          ${post.authorName}, ${post.placeId}, ${post.status}, ${moderation.source}, ${moderation.category}, ${moderation.confidence},
          ${moderation.reason}, ${moderation.judge}, ${moderation.degraded}
        )
        ON CONFLICT (author_token_hash, client_id) DO NOTHING
        RETURNING ${postColumns(post.authorHash)}`;
      return row ?? null;
    },

    /**
     * Adds or removes this voter's upvote, whichever is asked for and however often. A vote is added only to
     * a published and unexpired item of someone else, in a thread that the voter can see.
     */
    async setVote(kind: "post" | "reply", id: string, voter: string, isVoted: boolean): Promise<void> {
      if (kind === "post") {
        await (isVoted
          ? sql`
            INSERT INTO ugc.community_votes (post_id, voter_token_hash)
            SELECT id, ${voter} ${publicItemOfOthers(kind, id, voter)}
            ON CONFLICT (post_id, voter_token_hash) DO NOTHING`
          : sql`DELETE FROM ugc.community_votes WHERE post_id = ${id} AND voter_token_hash = ${voter}`);
        return;
      }
      await (isVoted
        ? sql`
          INSERT INTO ugc.community_votes (reply_id, voter_token_hash)
          SELECT id, ${voter} ${publicItemOfOthers(kind, id, voter)}
          ON CONFLICT (reply_id, voter_token_hash) DO NOTHING`
        : sql`DELETE FROM ugc.community_votes WHERE reply_id = ${id} AND voter_token_hash = ${voter}`);
    },

    /**
     * Stores a report of a public item of someone else, in place of an earlier one by the same reporter.
     * A trigger hides the item when enough people reported it. False: there is no such item any more.
     */
    async createReport(kind: "post" | "reply", id: string, report: NewCommunityReport): Promise<boolean> {
      const target = sql(kind === "post" ? "post_id" : "reply_id");
      const { count } = await sql`
        INSERT INTO ugc.community_reports (${target}, reporter_token_hash, reporter_ip_hash, reason)
        SELECT id, ${report.reporterHash}, ${report.ipHash}, ${report.reason} ${publicItemOfOthers(kind, id, report.reporterHash)}
        ON CONFLICT (${target}, reporter_token_hash) DO UPDATE
          SET reason = excluded.reason, reporter_ip_hash = excluded.reporter_ip_hash, created_at = now()`;
      return count > 0;
    },

    /**
     * One page of a thread, oldest first, and whether another page follows it: the published replies, and
     * the viewer's own pending and rejected ones. None that has expired; the thread itself is findPost's matter.
     */
    async findReplies(
      postId: string,
      viewer: string | null,
      page: ReplyPage,
    ): Promise<{ rows: CommunityReplyRow[]; hasMore: boolean }> {
      const after = page.after === null
        ? sql``
        : sql`AND (community_replies.created_at, id) > (${instant(page.after.at)}, ${page.after.id}::uuid)`;
      const rows = await sql<CommunityReplyRow[]>`
        SELECT ${replyColumns(viewer)}
        FROM ugc.community_replies
        WHERE post_id = ${postId} AND deleted_at IS NULL AND purged_at IS NULL AND ${isReplyUnexpired()}
          AND (moderation_status = 'approved' OR author_token_hash = ${viewer}) ${after}
        ORDER BY community_replies.created_at, id
        LIMIT ${page.limit + 1}`;
      return { rows: rows.slice(0, page.limit), hasMore: rows.length > page.limit };
    },

    /** The reply this author stored with a client_id, on any post. Null also when it was purged or has expired. */
    async findOwnReply(authorHash: string, clientId: string): Promise<OwnCommunityReplyRow | null> {
      const [row] = await sql<OwnCommunityReplyRow[]>`
        SELECT ${replyColumns(authorHash)} FROM ugc.community_replies
        WHERE author_token_hash = ${authorHash} AND client_id = ${clientId} AND purged_at IS NULL AND ${isReplyUnexpired()}
          AND EXISTS (SELECT 1 FROM ugc.community_posts WHERE id = community_replies.post_id AND ${isPostUnexpired()})`;
      return row ?? null;
    },

    /**
     * Stores a reply, if its post takes one at this moment: a published and unexpired post that is not a resolved request.
     * Null when it does not, or when this author has already used the client_id.
     */
    async createReply(reply: NewCommunityReply): Promise<CommunityReplyRow | null> {
      const { moderation } = reply;
      const [row] = await sql<CommunityReplyRow[]>`
        INSERT INTO ugc.community_replies (
          client_id, author_token_hash, post_id, body, author_name, place_id, has_contact_details, moderation_status,
          moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
          moderation_degraded
        )
        SELECT ${reply.clientId}::uuid, ${reply.authorHash}, id, ${reply.body}, ${reply.authorName},
               ${reply.placeId}::uuid, ${reply.hasContactDetails}::boolean, ${reply.status}, ${moderation.source}, ${moderation.category},
               ${moderation.confidence}::double precision, ${moderation.reason}, ${moderation.judge}, ${moderation.degraded}
        FROM ugc.community_posts
        WHERE id = ${reply.postId} AND ${isPublished()} AND ${isPostUnexpired()}
          AND NOT (type = 'request' AND resolved_at IS NOT NULL)
        ON CONFLICT (author_token_hash, client_id) DO NOTHING
        RETURNING ${replyColumns(reply.authorHash)}`;
      return row ?? null;
    },
  };
}

export type CommunityRepository = ReturnType<typeof createCommunityRepository>;
