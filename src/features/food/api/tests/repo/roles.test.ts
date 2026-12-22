/// <reference types="bun" />
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import postgres from "postgres";
import { createCommunityRepository } from "../../community_repository";
import { USE_COMPOSE } from "../support/compose";
import { createTestDb, type TestDb } from "../support/db";
import { dhakaDay, insertCommunityPost, insertCommunityReply, insertDishPrice, insertPhoto, insertPlace, seedGeo } from "../support/fixtures";
import { runScript } from "../support/scripts";

setDefaultTimeout(180_000);
const INSUFFICIENT_PRIVILEGE = "42501";

let db: TestDb;
let placeId: string;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
  placeId = await insertPlace(db.sql);
});
afterAll(() => db?.drop());

/** Runs `work` with the privileges of `role`, in its own transaction. */
function asRole<T>(role: "food_api" | "food_worker" | "directus_food", work: (sql: postgres.Sql) => Promise<T>) {
  return db.sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL ROLE ${role}`);
    return work(tx as unknown as postgres.Sql);
  });
}

test("food_api cannot write places", async () => {
  const update = asRole("food_api", (sql) => sql`UPDATE places SET is_hidden = true`);

  await expect(update).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
});

test("food_api can read everything the API queries, including geography maths", async () => {
  await asRole("food_api", async (sql) => {
    const places = await sql`SELECT ST_Distance(eff_geom::geography, eff_geom::geography) AS d FROM places`;
    expect(places).toHaveLength(1);
    for (const table of ["place_photos", "youtube_channels", "youtube_videos", "video_place_matches",
      "geo_districts", "geo_upazilas", "sync_runs"]) {
      await sql`SELECT 1 FROM ${sql(table)} LIMIT 1`;
    }
  });
});

test("food_api can read, add and edit guest reviews, but not delete them", async () => {
  await asRole("food_api", async (sql) => {
    const [row] = await sql`INSERT INTO ugc.place_reviews (place_id, reviewer_hash, author_name, rating)
      VALUES (${placeId}, 'roles-test', 'Anonymous', 5) RETURNING id`;
    await sql`UPDATE ugc.place_reviews SET rating = 4 WHERE id = ${row!.id}`;
    await sql`SELECT 1 FROM ugc.place_reviews`;
  });

  const remove = asRole("food_api", (sql) => sql`DELETE FROM ugc.place_reviews`);
  await expect(remove).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
});

test("food_api can count a view in ugc.place_stats, but cannot write the aggregates or the YouTube share", async () => {
  const viewed = placeId;
  const count = (sql: postgres.Sql) => sql`INSERT INTO ugc.place_stats AS s (place_id, app_view_count)
    VALUES (${viewed}, 1)
    ON CONFLICT (place_id) DO UPDATE SET app_view_count = s.app_view_count + 1, updated_at = now()`;

  await asRole("food_api", async (sql) => {
    await count(sql);
    await count(sql);
    const [row] = await sql`SELECT view_count::int AS n FROM ugc.place_stats WHERE place_id = ${viewed}`;
    expect(row!.n).toBe(2);
  });

  for (const forbidden of [
    (sql: postgres.Sql) => sql`UPDATE ugc.place_stats SET youtube_view_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.place_stats SET review_count = 1, review_sum = 5`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.place_stats`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("food_api can do everything the community's repository does (v0.7)", async () => {
  const post = await insertCommunityPost(db.sql);
  await insertCommunityReply(db.sql, post);
  const sql = postgres(db.url, { max: 1, connection: { role: "food_api" } });
  try {
    const community = createCommunityRepository(sql);
    const draft = {
      clientId: crypto.randomUUID(), authorHash: "roles-author", districtId: "BD3026", type: "question", title: "Best kacchi?",
      body: null, authorName: null, placeId, status: "approved",
      moderation: { source: "rules", category: null, confidence: null, reason: null, judge: null, degraded: null },
    } as const;

    const created = await community.createPost(draft);

    expect(await community.findTaggablePlace(placeId, "BD3026")).toBe(placeId);
    expect(created).toMatchObject({ title: "Best kacchi?", state: "published", place: { id: placeId } });
    expect(await community.createPost(draft)).toBeNull();
    expect(await community.findOwnPost("roles-author", draft.clientId)).toEqual(created);
    expect(await community.isBanned("roles-author")).toBe(false);
    const feed = await community.findPosts({
      districtId: "BD3026", viewer: null, type: null, isOpen: false, isMine: false, sort: "activity", limit: 50, after: null,
    });
    expect(feed.rows).toHaveLength(await community.countPosts("BD3026"));
    expect(await community.findPost(post, null)).toMatchObject({ id: post, reply_count: 1 });
    expect((await community.findReplies(post, null, { limit: 20, after: null })).rows).toHaveLength(1);

    const answer = {
      clientId: crypto.randomUUID(), authorHash: "roles-author", postId: created!.id, body: "Call 01700000000", authorName: null, placeId,
      hasContactDetails: true, status: "approved", moderation: draft.moderation,
    } as const;
    const replied = await community.createReply(answer);
    expect(replied).toMatchObject({ post_id: created!.id, state: "published", is_op: true, place: { id: placeId } });
    expect(await community.createReply(answer)).toBeNull();
    expect(await community.findOwnReply("roles-author", answer.clientId)).toEqual(replied);
    expect(await community.findPost(created!.id, null)).toMatchObject({ reply_count: 1 });

    const edit = { authorName: null, placeId: null, status: "approved", moderation: draft.moderation } as const;
    expect(await community.updatePost(created!.id, "roles-author", {
      edit: { ...edit, title: "Best tehari?", body: null }, isResolved: true,
    })).toMatchObject({ title: "Best tehari?", is_resolved: true });
    expect(await community.updateReply(replied!.id, "roles-author", { ...edit, body: "Go late.", hasContactDetails: false }))
      .toMatchObject({ body: "Go late.", expires_at: null });
    expect(await community.findPost(created!.id, "roles-author")).toMatchObject({ title: "Best tehari?" });
    expect(await community.findReply(replied!.id, "roles-author")).toMatchObject({ body: "Go late." });
    await community.setVote("post", created!.id, "roles-voter", true);
    await community.setVote("reply", replied!.id, "roles-voter", true);
    expect(await community.findPost(created!.id, "roles-voter")).toMatchObject({ vote_count: 1, has_voted: true });
    expect(await community.findReply(replied!.id, "roles-voter")).toMatchObject({ vote_count: 1, has_voted: true });
    await community.setVote("post", created!.id, "roles-voter", false);
    await community.setVote("reply", replied!.id, "roles-voter", false);
    expect(await community.findPost(created!.id, "roles-voter")).toMatchObject({ vote_count: 0, has_voted: false });
    for (const reason of ["spam", "scam"] as const) { // the second time, it replaces the first
      const report = { reporterHash: "roles-reporter", ipHash: "roles-network", reason };
      expect(await community.createReport("post", created!.id, report)).toBe(true);
      expect(await community.createReport("reply", replied!.id, report)).toBe(true);
    }
    expect(await community.deleteReply(replied!.id, "roles-author")).toBe(true);
    expect(await community.deletePost(created!.id, "roles-author")).toBe(true);
    expect(await community.findPost(created!.id, null)).toBeNull();
  } finally {
    await sql.end();
  }
});

test("food_api cannot write a post's counters, move or retype it, delete it, or touch a ban", async () => {
  await insertCommunityPost(db.sql);

  for (const forbidden of [
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET vote_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET reply_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET last_activity_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET type = 'request'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET district_id = 'BD6091'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET reports_counted_from = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET created_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET author_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET moderated_by = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET purged_at = now()`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_posts`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_posts
      (client_id, district_id, type, title, author_token_hash, moderation_status, vote_count)
      VALUES (gen_random_uuid(), 'BD3026', 'question', 'Vote for me', 'roles-author', 'approved', 99)`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by) VALUES ('x', 'x', 'x')`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_bans`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("food_api cannot bring a reply's votes, immunity or dates, move it to another post or author, or delete it", async () => {
  const post = await insertCommunityPost(db.sql);
  await insertCommunityReply(db.sql, post);
  const insertWith = (column: string, value: string | number | boolean) => (sql: postgres.Sql) => sql`
    INSERT INTO ugc.community_replies (client_id, post_id, body, author_token_hash, moderation_status, ${sql(column)})
    VALUES (gen_random_uuid(), ${post}, 'Go early.', 'roles-author', 'approved', ${value})`;

  for (const forbidden of [
    insertWith("vote_count", 99),
    insertWith("report_immune", true),
    insertWith("created_at", "2999-01-01T00:00:00Z"),
    insertWith("moderated_by", "someone"),
    insertWith("user_id", "someone"),
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET vote_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET post_id = ${post}`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET created_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET author_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET moderated_by = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET purged_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET reports_counted_from = now()`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_replies`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("votes are all that food_api can delete in the community, and it cannot change or backdate one", async () => {
  const post = await insertCommunityPost(db.sql);
  const deletable = await db.sql`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'ugc' AND c.relkind = 'r' AND has_table_privilege('food_api', c.oid, 'DELETE')`;
  expect([...deletable]).toEqual([{ relname: "community_votes" }]);

  for (const forbidden of [
    (sql: postgres.Sql) => sql`UPDATE ugc.community_votes SET voter_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_votes (post_id, voter_token_hash, created_at)
      VALUES (${post}, 'roles-voter', '2020-01-01T00:00:00Z')`,
    (sql: postgres.Sql) => sql`TRUNCATE ugc.community_votes`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("food_api can only add a report or repeat it: not delete, backdate, retarget or reassign one", async () => {
  const post = await insertCommunityPost(db.sql);
  await db.sql`INSERT INTO ugc.community_reports (post_id, reporter_token_hash, reason) VALUES (${post}, 'roles-reporter', 'spam')`;

  for (const forbidden of [
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_reports`,
    (sql: postgres.Sql) => sql`TRUNCATE ugc.community_reports`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_reports SET reporter_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_reports SET post_id = ${post}`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_reports SET reply_id = NULL`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_reports (post_id, reporter_token_hash, reason, created_at)
      VALUES (${post}, 'roles-other', 'spam', '2020-01-01T00:00:00Z')`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
  await expect(asRole("food_worker", (sql) => sql`SELECT 1 FROM ugc.community_reports`))
    .rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
});

// ADR-F13. The catalog is read, so that a function added later is covered too.
test("no function in ugc can be executed by PUBLIC, nor a moderator's tool by any other role", async () => {
  const open = await db.sql`
    SELECT p.oid::regprocedure::text AS function FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'ugc'::regnamespace AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'`;
  expect([...open]).toEqual([]);

  const id = await insertCommunityPost(db.sql, { moderation_status: "pending" });
  // v0.9 (0028): the dish-price tools are named for dish prices, not for the community.
  const dishPrice = await insertDishPrice(db.sql, placeId, { moderation_status: "pending" });
  for (const role of ["food_api", "food_worker", "directus_food"] as const) {
    const executable = await db.sql`
      SELECT p.proname FROM pg_proc p
      WHERE p.pronamespace = 'ugc'::regnamespace AND p.proname ~ 'community|dish_price' AND has_function_privilege(${role}, p.oid, 'EXECUTE')`;
    expect([role, ...executable]).toEqual([role]);
    for (const queue of ["ugc.community_queue", "ugc.community_menu_queue"]) {
      const [view] = await db.sql`SELECT has_table_privilege(${role}, ${queue}, 'SELECT') AS readable`;
      expect(view!.readable).toBe(false);
    }

    for (const forbidden of [
      (sql: postgres.Sql) => sql`SELECT * FROM ugc.community_queue`,
      (sql: postgres.Sql) => sql`SELECT ugc.moderate_community('post', ${id}, 'approve', 'x')`,
      (sql: postgres.Sql) => sql`SELECT ugc.ban_community_author('post', ${id}, 'x', 1, 'x')`,
      (sql: postgres.Sql) => sql`SELECT * FROM ugc.purge_community()`,
      (sql: postgres.Sql) => sql`SELECT * FROM ugc.community_menu_queue`,
      (sql: postgres.Sql) => sql`SELECT ugc.moderate_dish_price(${dishPrice}, 'approve', 'x')`,
      (sql: postgres.Sql) => sql`SELECT ugc.ban_dish_price_author(${dishPrice}, 'x', 1, 'x')`,
      (sql: postgres.Sql) => sql`SELECT * FROM ugc.purge_community_menus()`,
    ]) {
      await expect(asRole(role, forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    }
  }
});

// C-12 (ADR-F10): what merge_places needs to move tags, and no more.
test("food_worker can move a community tag and record it, and neither read nor change anything else there", async () => {
  const post = await insertCommunityPost(db.sql, { place_id: placeId });
  await insertCommunityReply(db.sql, post, { place_id: placeId });
  const loser = await insertPlace(db.sql);
  await asRole("food_worker", async (sql) => {
    const [merge] = await sql`INSERT INTO ugc.place_merges (loser_place_id, survivor_place_id, actor)
      VALUES (${loser}, ${placeId}, 'roles') RETURNING id`;
    await sql`UPDATE ugc.community_posts SET place_id = ${placeId} WHERE place_id = ${placeId} RETURNING id`;
    await sql`UPDATE ugc.community_replies SET place_id = ${placeId} WHERE place_id = ${placeId} RETURNING id`;
    await sql`INSERT INTO ugc.community_place_moves (merge_id, post_id, from_place_id, to_place_id)
      VALUES (${merge!.id}, ${post}, ${loser}, ${placeId})`;
  });
  await db.sql`DELETE FROM places WHERE id = ${loser}`; // a later test expects one place
  for (const forbidden of [
    (sql: postgres.Sql) => sql`SELECT title FROM ugc.community_posts`,
    (sql: postgres.Sql) => sql`SELECT author_token_hash FROM ugc.community_posts`,
    (sql: postgres.Sql) => sql`SELECT body FROM ugc.community_replies`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET district_id = 'BD5010'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_posts SET moderation_status = 'approved'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_replies SET body = 'x'`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_posts (client_id) VALUES (gen_random_uuid())`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_posts`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_replies`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.community_place_moves`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_place_moves`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.community_bans`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.community_votes`,
  ]) {
    await expect(asRole("food_worker", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
  for (const role of ["food_api", "directus_food"] as const) {
    await expect(asRole(role, (sql) => sql`SELECT 1 FROM ugc.community_place_moves`)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

// v0.6 A1-7 (0023): merge_places runs as food_worker, so the worker may now read reviews and stats and move
// them between places. It still writes no review content, no aggregate and no YouTube share.
test("food_worker may refresh YouTube shares and move UGC in a merge, and nothing else in ugc", async () => {
  await asRole("food_worker", async (sql) => {
    const [row] = await sql`SELECT ugc.refresh_youtube_view_counts() AS n`;
    expect(row!.n).toBeGreaterThanOrEqual(0);
    await sql`SELECT place_id, status FROM ugc.place_reviews`;
    await sql`UPDATE ugc.place_stats SET app_view_count = app_view_count`;
    await sql`SELECT id FROM ugc.place_merges`;
  });

  for (const forbidden of [
    (sql: postgres.Sql) => sql`UPDATE ugc.place_stats SET youtube_view_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.place_stats SET review_count = 0, review_sum = 0`,
    (sql: postgres.Sql) => sql`UPDATE ugc.place_reviews SET rating = 1, comment = 'x'`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.place_reviews`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.place_merges`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.place_review_moves`,
    // The refresh of review aggregates is the trigger's, not the worker's.
    (sql: postgres.Sql) => sql`SELECT ugc.refresh_review_stats(ARRAY[]::uuid[])`,
  ]) {
    await expect(asRole("food_worker", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

// v0.9 (0028, spec §4.2, §13.3): what the dish-price routes need, and no more.
test("food_api can add a dish price, confirm it, report it, supersede its own older one and erase its text", async () => {
  const author = `roles-${crypto.randomUUID()}`;
  const row = (dishKey: string) => ({
    client_id: crypto.randomUUID(), place_id: placeId, category: "biryani_polao", dish_name_en: "Tehari", dish_key: dishKey,
    dish_name_norm: "tehari", option: "Half", servings: null, price_bdt: 160, observed_on: dhakaDay(Date.now()), author_token_hash: author,
    moderation_status: "approved", moderation_source: "rules", moderation_category: null, moderation_confidence: null,
    moderation_reason: null, moderation_judge: null, moderation_degraded: null,
  });
  await asRole("food_api", async (sql) => {
    const [older] = await sql`INSERT INTO ugc.community_dish_prices ${sql(row("tehari|half"))} RETURNING id`;
    const [newer] = await sql`INSERT INTO ugc.community_dish_prices ${sql({ ...row("tehari|half"), author_token_hash: `${author}-2` })} RETURNING id`;
    await sql`UPDATE ugc.community_dish_prices SET superseded_at = now() WHERE id = ${older!.id}`;
    await sql`UPDATE ugc.community_dish_prices SET superseded_by = ${newer!.id} WHERE id = ${older!.id}`;
    await sql`INSERT INTO ugc.community_dish_confirmations (dish_price_id, confirmer_token_hash, confirmer_ip_hash)
      VALUES (${newer!.id}, 'roles-confirmer', 'roles-net') ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO ugc.community_dish_reports (dish_price_id, reporter_token_hash, reporter_ip_hash, reason)
      VALUES (${newer!.id}, 'roles-reporter', 'roles-net', 'spam')
      ON CONFLICT (dish_price_id, reporter_token_hash)
      DO UPDATE SET reason = EXCLUDED.reason, reporter_ip_hash = EXCLUDED.reporter_ip_hash, created_at = now()`;
    await sql`UPDATE ugc.community_dish_prices SET dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL,
      dish_name_roman = NULL, option = NULL, moderation_reason = NULL, deleted_at = now() WHERE id = ${newer!.id}`;
    const [read] = await sql`SELECT price_bdt, confirmation_count, moderation_status FROM ugc.community_dish_prices WHERE id = ${older!.id}`;
    expect(read).toMatchObject({ price_bdt: 160, confirmation_count: 0 });
    await sql`SELECT counted FROM ugc.community_dish_confirmations`;
    await sql`SELECT reason FROM ugc.community_dish_reports`;
  });
});

test("food_api cannot change a dish price, its counters or its verdict, set a count itself, backdate, or delete", async () => {
  const price = await insertDishPrice(db.sql, placeId);
  const insertWith = (column: string, value: string | number | boolean) => (sql: postgres.Sql) => sql`
    INSERT INTO ugc.community_dish_prices (client_id, place_id, category, dish_name_en, dish_key, dish_name_norm, price_bdt,
      observed_on, author_token_hash, moderation_status, ${sql(column)})
    VALUES (gen_random_uuid(), ${placeId}, 'other', 'Tea', ${`tea-${column}|`}, 'tea', 20, ${dhakaDay(Date.now())}, 'roles-author', 'approved', ${value})`;

  for (const forbidden of [
    insertWith("report_immune", true),
    insertWith("confirmation_count", 99),
    insertWith("last_confirmed_at", "2026-12-20T00:00:00Z"),
    insertWith("created_at", "2026-12-20T00:00:00Z"),
    insertWith("moderated_by", "someone"),
    insertWith("user_id", "someone"),
    insertWith("superseded_at", "2026-12-20T00:00:00Z"),
    insertWith("dish_name_roman", "tea"),
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET price_bdt = 1000`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET place_id = ${placeId}`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET confirmation_count = 99`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET last_confirmed_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET moderation_status = 'approved'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET report_immune = true`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET reports_counted_from = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET author_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET purged_at = now()`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET created_at = now()`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`TRUNCATE ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_dish_confirmations (dish_price_id, confirmer_token_hash, confirmer_ip_hash, counted)
      VALUES (${price}, 'roles-liar', 'roles-net', true)`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_dish_confirmations (dish_price_id, confirmer_token_hash, created_at)
      VALUES (${price}, 'roles-backdater', '2020-01-01T00:00:00Z')`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_confirmations SET counted = true`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_dish_confirmations`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_dish_reports`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_reports SET reporter_token_hash = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_reports SET dish_price_id = ${price}`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_dish_reports (dish_price_id, reporter_token_hash, reason, created_at)
      VALUES (${price}, 'roles-backdater', 'spam', '2020-01-01T00:00:00Z')`,
  ]) {
    await expect(asRole("food_api", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("food_worker can read a dish price's keys and move it, and neither read its price or author's text nor change anything else", async () => {
  await insertDishPrice(db.sql, placeId);
  await asRole("food_worker", async (sql) => {
    await sql`SELECT id, place_id, dish_key, author_token_hash, observed_on, created_at, moderation_status, superseded_at, deleted_at,
      purged_at, dish_name_en, dish_name_bn, dish_name_norm, dish_name_roman FROM ugc.community_dish_prices`;
    await sql`UPDATE ugc.community_dish_prices SET place_id = ${placeId}, superseded_at = NULL, superseded_by = NULL,
      dish_name_norm = dish_name_norm, dish_name_roman = dish_name_roman`;
  });

  for (const forbidden of [
    (sql: postgres.Sql) => sql`SELECT price_bdt FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`SELECT * FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`SELECT option FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`SELECT moderation_reason FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET price_bdt = 1000`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET moderation_status = 'approved'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET dish_name_en = 'x'`,
    (sql: postgres.Sql) => sql`UPDATE ugc.community_dish_prices SET deleted_at = now()`,
    (sql: postgres.Sql) => sql`DELETE FROM ugc.community_dish_prices`,
    (sql: postgres.Sql) => sql`INSERT INTO ugc.community_dish_prices (client_id) VALUES (gen_random_uuid())`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.community_dish_confirmations`,
    (sql: postgres.Sql) => sql`SELECT 1 FROM ugc.community_dish_reports`,
  ]) {
    await expect(asRole("food_worker", forbidden)).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("directus_food has nothing in the dish-price tables", async () => {
  for (const table of ["community_dish_prices", "community_dish_confirmations", "community_dish_reports"]) {
    const [row] = await db.sql`SELECT has_table_privilege('directus_food', ${`ugc.${table}`}, 'SELECT') AS readable`;
    expect(row!.readable).toBe(false);
    await expect(asRole("directus_food", (sql) => sql`SELECT 1 FROM ${sql(`ugc.${table}`)}`))
      .rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  }
});

test("food_worker cannot create tables in public", async () => {
  const create = asRole("food_worker", (sql) => sql`CREATE TABLE x (id int)`);

  await expect(create).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
});

test("food_worker can write data, use sequences and stage imports", async () => {
  await asRole("food_worker", async (sql) => {
    await insertPhoto(sql, placeId);
    await sql`INSERT INTO sync_runs (source, dataset_version, imported_count, status)
      VALUES ('food_poi_import', '2026-11-28', 1, 'succeeded')`;
    await sql`CREATE TABLE osm_stage.staging (id int)`;
    await sql`CREATE TEMP TABLE scratch (id int)`;
  });

  // The rebuild trigger ran on the worker's insert.
  const [row] = await db.sql`SELECT jsonb_array_length(wikimedia_s3_keys) AS n FROM places`;
  expect(row!.n).toBe(1);
});

test("food_worker cannot change administrative boundaries", async () => {
  const update = asRole("food_worker", (sql) => sql`UPDATE geo_districts SET name_en = 'x'`);

  await expect(update).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
});

// The compose test server trusts every local connection, so a login there proves nothing about
// the passwords.
test.skipIf(USE_COMPOSE)("bootstrap script lets all three roles log in", async () => {
  const passwords = {
    food_api: `api-${crypto.randomUUID()}`,
    food_worker: `w-${crypto.randomUUID()}`,
    directus_food: `d-${crypto.randomUUID()}`,
  };

  const run = await runScript("db-bootstrap-roles.sh", {
    DATABASE_URL_OWNER: db.url,
    FOOD_API_DB_PASSWORD: passwords.food_api,
    FOOD_WORKER_DB_PASSWORD: passwords.food_worker,
    DIRECTUS_DB_PASSWORD: passwords.directus_food,
  });

  expect(run.exitCode).toBe(0);
  for (const [role, password] of Object.entries(passwords)) {
    const url = new URL(db.url);
    url.username = role;
    url.password = password;
    const sql = postgres(url.toString(), { max: 1 });
    try {
      const [me] = await sql`SELECT current_user AS name`;
      expect(me!.name).toBe(role);
    } finally {
      await sql.end();
    }
  }
});
