// All SQL of the district community (contract v0.7 §2.7). Rows are mapped to DTOs in community.ts.
import type { CommunityPostType } from "../types";
import type { PgPool } from "./db";

/** A row of ugc.community_posts as the API sends it. The CHECK constraints of 0026 enforce the types. */
export interface CommunityPostRow {
  id: string;
  district_id: string;
  type: CommunityPostType;
  title: string;
  body: string | null;
  author_name: string | null;
  is_resolved: boolean;
  vote_count: number;
  reply_count: number;
  edited_at: string | null;
  created_at: string;
  last_activity_at: string;
  expires_at: string | null;
}

/** The contract's default page size. Cursors, filters and the other orders come with C-08. */
const PAGE_SIZE = 20;

export function createCommunityRepository(sql: PgPool) {
  /** A timestamptz expression as the contract writes it: ISO 8601 in Asia/Dhaka. */
  const dhaka = (expression: string) =>
    sql.unsafe(`to_char((${expression}) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"')`);

  /** Posts that everyone can see. Expiry is added in C-11. */
  const isPublished = () => sql`moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL`;

  return {
    /** The published posts of a district, latest activity first. */
    async findPosts(districtId: string): Promise<CommunityPostRow[]> {
      return sql<CommunityPostRow[]>`
        SELECT id, district_id, type, title, body, author_name, resolved_at IS NOT NULL AS is_resolved,
               vote_count, reply_count,
               ${dhaka("edited_at")} AS edited_at,
               ${dhaka("created_at")} AS created_at,
               ${dhaka("last_activity_at")} AS last_activity_at,
               CASE WHEN type = 'request' THEN ${dhaka("last_activity_at + interval '60 days'")} END AS expires_at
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
  };
}

export type CommunityRepository = ReturnType<typeof createCommunityRepository>;
