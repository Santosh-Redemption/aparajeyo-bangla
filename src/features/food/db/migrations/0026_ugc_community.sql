-- migrate:up
-- Contract v0.7 (Proposed): the district food community. This file grows with the v0.7 tickets and is
-- frozen when it first reaches production. C-01: the posts table. C-02: the replies table and its trigger.
-- C-03: the bans table, and the grants to post. C-05: the grants to reply. C-06: the grants to edit, resolve and self-delete.
-- C-07: the votes table and its trigger. C-09: the reports table and its trigger. C-10: the moderator's queue and functions.
-- C-11: the purge. C-12: the moves of place tags in a merge, and the grants to tag a place and to move tags.
-- R13 (ADR-F10): posts are user-generated content, so they live in ugc, and the only foreign keys out of it
-- point to public.places(id). Nothing in public references ugc.
CREATE TABLE ugc.community_posts (
  id                    uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Made by the client once per draft, so that a repeated submission returns the first post.
  client_id             uuid             NOT NULL,
  -- An ADM2 P-code. The API checks it against the geo codes; a foreign key to public.geo_districts
  -- would break R13.
  district_id           text             NOT NULL
                                         CONSTRAINT community_posts_district_chk CHECK (district_id ~ '^BD[0-9]{4}$'),
  type                  text             NOT NULL
                                         CONSTRAINT community_posts_type_chk CHECK (type IN ('question', 'request', 'discussion')),
  title                 text             NULL
                                         CONSTRAINT community_posts_title_chk CHECK (char_length(title) BETWEEN 5 AND 100),
  -- NULL is a post without a body; an empty string is never stored.
  body                  text             NULL
                                         CONSTRAINT community_posts_body_chk CHECK (char_length(body) BETWEEN 1 AND 1000),
  -- NULL: no name was given. Clients show "Guest".
  author_name           text             NULL
                                         CONSTRAINT community_posts_author_name_chk CHECK (char_length(author_name) BETWEEN 2 AND 50),
  -- HMAC-SHA256 of the author's token (ADR-F11). Never the token itself, and never an IP address.
  author_token_hash     text             NOT NULL,
  -- Phase 4 (Better Auth): the signed-in author. NULL for guests.
  user_id               text             NULL,
  -- The tagged place. The post outlives it.
  place_id              uuid             NULL REFERENCES public.places(id) ON DELETE SET NULL,
  -- No default: a writer that forgets it must not publish the post.
  moderation_status     text             NOT NULL
                                         CONSTRAINT community_posts_moderation_status_chk
                                         CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  -- The moderation audit, with the meanings of 0020.
  moderation_source     text             NULL
                                         CONSTRAINT community_posts_moderation_source_chk CHECK (moderation_source IN ('rules', 'ai')),
  moderation_category   text             NULL,
  moderation_confidence double precision NULL
                                         CONSTRAINT community_posts_moderation_confidence_chk
                                         CHECK (moderation_confidence BETWEEN 0 AND 1),
  moderation_reason     text             NULL,
  moderation_judge      text             NULL,
  moderation_degraded   text             NULL,
  -- The moderator's own decision (ADR-F13).
  moderated_by          text             NULL,
  moderated_at          timestamptz      NULL,
  -- Set by an approval: reports no longer hide the post. An edit removes it.
  report_immune         boolean          NOT NULL DEFAULT false,
  -- Reports made before this no longer count. NULL: all of them count.
  reports_counted_from  timestamptz      NULL,
  resolved_at           timestamptz      NULL,
  -- Kept by triggers, never written by the API.
  vote_count            integer          NOT NULL DEFAULT 0
                                         CONSTRAINT community_posts_vote_count_chk CHECK (vote_count >= 0),
  reply_count           integer          NOT NULL DEFAULT 0
                                         CONSTRAINT community_posts_reply_count_chk CHECK (reply_count >= 0),
  created_at            timestamptz      NOT NULL DEFAULT now(),
  last_activity_at      timestamptz      NOT NULL DEFAULT now(),
  edited_at             timestamptz      NULL,
  deleted_at            timestamptz      NULL,
  purged_at             timestamptz      NULL,
  CONSTRAINT community_posts_one_per_client_id UNIQUE (author_token_hash, client_id),
  -- Only a post whose text was erased may have none.
  CONSTRAINT community_posts_title_present_chk
    CHECK (title IS NOT NULL OR moderation_status = 'rejected' OR deleted_at IS NOT NULL OR purged_at IS NOT NULL),
  -- There is nothing to resolve in a discussion.
  CONSTRAINT community_posts_resolved_chk CHECK (resolved_at IS NULL OR type <> 'discussion')
);

-- One index per order of the feed.
CREATE INDEX community_posts_activity_idx
  ON ugc.community_posts (district_id, last_activity_at DESC, id) WHERE moderation_status = 'approved';
CREATE INDEX community_posts_newest_idx
  ON ugc.community_posts (district_id, created_at DESC, id) WHERE moderation_status = 'approved';
CREATE INDEX community_posts_top_idx
  ON ugc.community_posts (district_id, vote_count DESC, created_at DESC, id) WHERE moderation_status = 'approved';
-- An author's own posts, whatever their status.
CREATE INDEX community_posts_author_idx ON ugc.community_posts (author_token_hash, district_id, created_at DESC);
-- Merges look tags up by place, and so does ON DELETE SET NULL.
CREATE INDEX community_posts_place_idx ON ugc.community_posts (place_id) WHERE place_id IS NOT NULL;
-- The moderation queue.
CREATE INDEX community_posts_pending_idx ON ugc.community_posts (created_at) WHERE moderation_status = 'pending';

-- Flat replies. A reply's columns mean what they mean on a post.
CREATE TABLE ugc.community_replies (
  id                    uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid             NOT NULL,
  post_id               uuid             NOT NULL REFERENCES ugc.community_posts(id) ON DELETE CASCADE,
  body                  text             NULL
                                         CONSTRAINT community_replies_body_chk CHECK (char_length(body) BETWEEN 1 AND 500),
  author_name           text             NULL
                                         CONSTRAINT community_replies_author_name_chk CHECK (char_length(author_name) BETWEEN 2 AND 50),
  author_token_hash     text             NOT NULL,
  user_id               text             NULL,
  place_id              uuid             NULL REFERENCES public.places(id) ON DELETE SET NULL,
  -- Set by the API on every create and edit, so that expiry never needs a phone-number pattern in SQL (ADR-F12).
  has_contact_details   boolean          NOT NULL DEFAULT false,
  moderation_status     text             NOT NULL
                                         CONSTRAINT community_replies_moderation_status_chk
                                         CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  moderation_source     text             NULL
                                         CONSTRAINT community_replies_moderation_source_chk CHECK (moderation_source IN ('rules', 'ai')),
  moderation_category   text             NULL,
  moderation_confidence double precision NULL
                                         CONSTRAINT community_replies_moderation_confidence_chk
                                         CHECK (moderation_confidence BETWEEN 0 AND 1),
  moderation_reason     text             NULL,
  moderation_judge      text             NULL,
  moderation_degraded   text             NULL,
  moderated_by          text             NULL,
  moderated_at          timestamptz      NULL,
  report_immune         boolean          NOT NULL DEFAULT false,
  reports_counted_from  timestamptz      NULL,
  vote_count            integer          NOT NULL DEFAULT 0
                                         CONSTRAINT community_replies_vote_count_chk CHECK (vote_count >= 0),
  created_at            timestamptz      NOT NULL DEFAULT now(),
  edited_at             timestamptz      NULL,
  deleted_at            timestamptz      NULL,
  purged_at             timestamptz      NULL,
  CONSTRAINT community_replies_one_per_client_id UNIQUE (author_token_hash, client_id),
  CONSTRAINT community_replies_body_present_chk
    CHECK (body IS NOT NULL OR moderation_status = 'rejected' OR deleted_at IS NOT NULL OR purged_at IS NOT NULL)
);

-- A thread, oldest reply first. It also serves ON DELETE CASCADE.
CREATE INDEX community_replies_thread_idx ON ugc.community_replies (post_id, created_at, id);
CREATE INDEX community_replies_place_idx ON ugc.community_replies (place_id) WHERE place_id IS NOT NULL;
CREATE INDEX community_replies_pending_idx ON ugc.community_replies (created_at) WHERE moderation_status = 'pending';
-- The purge of expired contact details.
CREATE INDEX community_replies_contact_idx ON ugc.community_replies (created_at) WHERE has_contact_details;

-- Keeps a post's reply_count and last_activity_at equal to its published replies: approved, not deleted and
-- not purged. Expired contact replies count until the purge (contract §2.7).
CREATE FUNCTION ugc.trg_community_replies_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_post_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.post_id ELSE NEW.post_id END;
BEGIN
  -- Writers of one thread take turns, so that each counts what the previous one committed (as in 0021).
  -- NO KEY: two new replies already share a foreign-key lock on the post, and a plain FOR UPDATE would
  -- make each wait for the other.
  PERFORM 1 FROM ugc.community_posts WHERE id = v_post_id FOR NO KEY UPDATE;

  UPDATE ugc.community_posts p
  SET reply_count = r.n, last_activity_at = greatest(p.created_at, r.latest)
  FROM (
    SELECT count(*)::int AS n, max(created_at) AS latest
    FROM ugc.community_replies
    WHERE post_id = v_post_id AND moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL
  ) r
  WHERE p.id = v_post_id
    AND (p.reply_count, p.last_activity_at) IS DISTINCT FROM (r.n, greatest(p.created_at, r.latest));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_replies_activity() FROM PUBLIC;

CREATE TRIGGER community_replies_activity
  AFTER INSERT OR DELETE OR UPDATE OF moderation_status, deleted_at, purged_at ON ugc.community_replies
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_replies_activity();

-- Upvotes. Two nullable foreign keys instead of a kind and an ID, so that both stay real ones (ADR-F10).
CREATE TABLE ugc.community_votes (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id          uuid        NULL REFERENCES ugc.community_posts(id) ON DELETE CASCADE,
  reply_id         uuid        NULL REFERENCES ugc.community_replies(id) ON DELETE CASCADE,
  -- HMAC-SHA256 of the voter's token, as author_token_hash.
  voter_token_hash text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_votes_one_target_chk CHECK (num_nonnulls(post_id, reply_id) = 1),
  -- One vote per voter and item. NULLs are distinct, so each constraint sees only its own kind. They also
  -- serve the counts and ON DELETE CASCADE.
  CONSTRAINT community_votes_one_per_post UNIQUE (post_id, voter_token_hash),
  CONSTRAINT community_votes_one_per_reply UNIQUE (reply_id, voter_token_hash)
);

-- Keeps vote_count equal to the item's votes. A vote never moves last_activity_at.
CREATE FUNCTION ugc.trg_community_votes_count() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_post_id  uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.post_id ELSE NEW.post_id END;
  v_reply_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.reply_id ELSE NEW.reply_id END;
BEGIN
  -- Voters of one item take turns, and NO KEY, for the reasons given in trg_community_replies_activity.
  IF v_post_id IS NOT NULL THEN
    PERFORM 1 FROM ugc.community_posts WHERE id = v_post_id FOR NO KEY UPDATE;
    UPDATE ugc.community_posts
    SET vote_count = (SELECT count(*) FROM ugc.community_votes WHERE post_id = v_post_id)
    WHERE id = v_post_id;
  ELSE
    PERFORM 1 FROM ugc.community_replies WHERE id = v_reply_id FOR NO KEY UPDATE;
    UPDATE ugc.community_replies
    SET vote_count = (SELECT count(*) FROM ugc.community_votes WHERE reply_id = v_reply_id)
    WHERE id = v_reply_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_votes_count() FROM PUBLIC;

CREATE TRIGGER community_votes_count
  AFTER INSERT OR DELETE ON ugc.community_votes
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_votes_count();

-- Reports, with the two targets of community_votes. One per reporter and item: a repeat replaces the first.
CREATE TABLE ugc.community_reports (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id             uuid        NULL REFERENCES ugc.community_posts(id) ON DELETE CASCADE,
  reply_id            uuid        NULL REFERENCES ugc.community_replies(id) ON DELETE CASCADE,
  -- HMAC-SHA256 of the reporter's token, as author_token_hash.
  reporter_token_hash text        NOT NULL,
  -- The keyed hash of the reporter's address. NULL when it is not known, and then it never counts as a network.
  reporter_ip_hash    text        NULL,
  reason              text        NOT NULL
                                  CONSTRAINT community_reports_reason_chk
                                  CHECK (reason IN ('spam', 'scam', 'abuse', 'private_info', 'other')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_reports_one_target_chk CHECK (num_nonnulls(post_id, reply_id) = 1),
  -- They also serve the trigger's count and ON DELETE CASCADE.
  CONSTRAINT community_reports_one_per_post UNIQUE (post_id, reporter_token_hash),
  CONSTRAINT community_reports_one_per_reply UNIQUE (reply_id, reporter_token_hash)
);

-- Hides an item that 3 tokens on 3 networks reported (ADR-F13): tokens are free, so they alone prove nothing.
CREATE FUNCTION ugc.trg_community_reports_hide() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
BEGIN
  -- Reporters of one item take turns, and NO KEY, for the reasons given in trg_community_replies_activity. The
  -- count comes in a statement of its own, after the lock, so that it sees what the previous one committed.
  IF NEW.post_id IS NOT NULL THEN
    PERFORM 1 FROM ugc.community_posts WHERE id = NEW.post_id FOR NO KEY UPDATE;
    UPDATE ugc.community_posts i SET moderation_status = 'pending'
    WHERE i.id = NEW.post_id AND i.moderation_status = 'approved' AND NOT i.report_immune
      AND i.deleted_at IS NULL AND i.purged_at IS NULL
      AND (SELECT least(count(DISTINCT r.reporter_token_hash), count(DISTINCT r.reporter_ip_hash))
           FROM ugc.community_reports r
           WHERE r.post_id = i.id AND r.created_at > coalesce(i.reports_counted_from, '-infinity')) >= 3;
  ELSE
    PERFORM 1 FROM ugc.community_replies WHERE id = NEW.reply_id FOR NO KEY UPDATE;
    UPDATE ugc.community_replies i SET moderation_status = 'pending'
    WHERE i.id = NEW.reply_id AND i.moderation_status = 'approved' AND NOT i.report_immune
      AND i.deleted_at IS NULL AND i.purged_at IS NULL
      AND (SELECT least(count(DISTINCT r.reporter_token_hash), count(DISTINCT r.reporter_ip_hash))
           FROM ugc.community_reports r
           WHERE r.reply_id = i.id AND r.created_at > coalesce(i.reports_counted_from, '-infinity')) >= 3;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_reports_hide() FROM PUBLIC;

CREATE TRIGGER community_reports_hide
  AFTER INSERT OR UPDATE ON ugc.community_reports
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_reports_hide();

-- Every tag that merge_places() moved (ADR-F10), with the two targets of community_votes: what an undo needs.
CREATE TABLE ugc.community_place_moves (
  id            bigserial PRIMARY KEY,
  merge_id      bigint    NOT NULL REFERENCES ugc.place_merges(id) ON DELETE CASCADE,
  post_id       uuid      NULL REFERENCES ugc.community_posts(id) ON DELETE CASCADE,
  reply_id      uuid      NULL REFERENCES ugc.community_replies(id) ON DELETE CASCADE,
  from_place_id uuid      NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  to_place_id   uuid      NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  CONSTRAINT community_place_moves_one_target_chk CHECK (num_nonnulls(post_id, reply_id) = 1),
  -- A merge moves an item once. They also serve ON DELETE CASCADE from the items.
  CONSTRAINT community_place_moves_one_per_post UNIQUE (post_id, merge_id),
  CONSTRAINT community_place_moves_one_per_reply UNIQUE (reply_id, merge_id)
);
CREATE INDEX community_place_moves_merge_idx ON ugc.community_place_moves (merge_id);

-- Authors whom the moderator blocked (ADR-F13), by token hash: there are no bans by IP address, because many
-- phones share one. An author may have several; any one that has not ended blocks.
CREATE TABLE ugc.community_bans (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  author_token_hash text        NOT NULL,
  reason            text        NOT NULL,
  banned_by         text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- NULL: no end.
  expires_at        timestamptz NULL
);
CREATE INDEX community_bans_author_idx ON ugc.community_bans (author_token_hash);

-- The moderator's tools (ADR-F13). They run in Supabase Studio as the database owner, and for nobody else.
-- The queue: the most reported item first, then the oldest. Reports that a decision has settled do not count.
CREATE VIEW ugc.community_queue AS
SELECT i.kind, i.id, i.post_id, p.district_id, p.type, p.title, i.body, i.author_name, i.moderation_category, i.moderation_reason,
       r.reporters, r.report_reasons, i.created_at
FROM (
  SELECT 'post' AS kind, id, id AS post_id, body, author_name, moderation_status, moderation_category, moderation_reason,
         reports_counted_from, created_at, deleted_at, purged_at, false AS has_contact_details
  FROM ugc.community_posts
  UNION ALL
  SELECT 'reply', id, post_id, body, author_name, moderation_status, moderation_category, moderation_reason,
         reports_counted_from, created_at, deleted_at, purged_at, has_contact_details
  FROM ugc.community_replies
) i
JOIN ugc.community_posts p ON p.id = i.post_id
CROSS JOIN LATERAL (
  -- One report for each reporter and item, so the rows are the reporters.
  SELECT count(*)::int AS reporters, coalesce(array_agg(DISTINCT reason ORDER BY reason), '{}') AS report_reasons
  FROM ugc.community_reports
  WHERE (post_id = i.id OR reply_id = i.id)
    AND created_at > coalesce(i.reports_counted_from, '-infinity')
) r
WHERE i.moderation_status = 'pending' AND i.deleted_at IS NULL AND i.purged_at IS NULL
  AND NOT (i.has_contact_details AND i.created_at <= now() - interval '60 days')
  -- Of a post, these repeat or add to the above; of a reply, they ask about its thread. A deleted thread is still read.
  AND p.moderation_status <> 'rejected' AND p.purged_at IS NULL
  AND NOT (p.type = 'request' AND p.last_activity_at <= now() - interval '60 days')
ORDER BY r.reporters DESC, i.created_at, i.id;
REVOKE ALL ON ugc.community_queue FROM PUBLIC;

-- Decides about one item, whether or not it waits in the queue. 'approve' publishes it and makes it immune to
-- reports. 'reject' erases what its author wrote; the row stays, so that the author sees that it was removed.
CREATE FUNCTION ugc.moderate_community(kind text, id uuid, decision text, moderator text) RETURNS text
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_item record;
  v_now  timestamptz;
BEGIN
  -- IS NOT TRUE, because NULL is wrong too.
  IF (kind IN ('post', 'reply')) IS NOT TRUE THEN
    RAISE EXCEPTION 'the kind must be ''post'' or ''reply'', not %', quote_nullable(kind);
  ELSIF (decision IN ('approve', 'reject')) IS NOT TRUE THEN
    RAISE EXCEPTION 'the decision must be ''approve'' or ''reject'', not %', quote_nullable(decision);
  ELSIF (btrim(moderator) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the moderator''s name is missing';
  END IF;

  -- The item is locked before the time is taken, so a report that is already stored never counts later.
  IF kind = 'post' THEN
    SELECT i.moderation_status, i.deleted_at, i.purged_at INTO v_item
    FROM ugc.community_posts i WHERE i.id = moderate_community.id FOR NO KEY UPDATE;
  ELSE
    SELECT i.moderation_status, i.deleted_at, i.purged_at INTO v_item
    FROM ugc.community_replies i WHERE i.id = moderate_community.id FOR NO KEY UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'there is no % %', kind, coalesce(id::text, 'without an ID');
  ELSIF v_item.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION '% % was deleted by its author', kind, id;
  ELSIF v_item.purged_at IS NOT NULL THEN
    RAISE EXCEPTION '% % was purged', kind, id;
  ELSIF decision = 'approve' AND v_item.moderation_status = 'rejected' THEN
    RAISE EXCEPTION '% % was rejected, and its text is erased', kind, id;
  END IF;
  v_now := clock_timestamp();

  IF kind = 'post' AND decision = 'approve' THEN
    UPDATE ugc.community_posts i
    SET moderation_status = 'approved', report_immune = true, reports_counted_from = v_now,
        moderated_by = moderator, moderated_at = v_now
    WHERE i.id = moderate_community.id;
  ELSIF kind = 'post' THEN
    UPDATE ugc.community_posts i
    SET moderation_status = 'rejected', title = NULL, body = NULL, author_name = NULL, place_id = NULL,
        moderation_reason = NULL, moderated_by = moderator, moderated_at = v_now
    WHERE i.id = moderate_community.id;
  ELSIF decision = 'approve' THEN
    UPDATE ugc.community_replies i
    SET moderation_status = 'approved', report_immune = true, reports_counted_from = v_now,
        moderated_by = moderator, moderated_at = v_now
    WHERE i.id = moderate_community.id;
  ELSE
    UPDATE ugc.community_replies i
    SET moderation_status = 'rejected', body = NULL, author_name = NULL, place_id = NULL, has_contact_details = false,
        moderation_reason = NULL, moderated_by = moderator, moderated_at = v_now
    WHERE i.id = moderate_community.id;
  END IF;
  RETURN format('%s %s: %s by %s', kind, id, CASE decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END, moderator);
END $$;
REVOKE ALL ON FUNCTION ugc.moderate_community(text, uuid, text, text) FROM PUBLIC;

-- Bans the author of an item, so that nobody copies a hash by hand. The hash outlives the text, so it works on
-- rejected, deleted and purged items too. duration_days NULL: no end. It changes no item.
CREATE FUNCTION ugc.ban_community_author(kind text, id uuid, reason text, duration_days integer, moderator text) RETURNS text
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_author_hash text;
  v_end         timestamptz := now() + make_interval(days => duration_days);
BEGIN
  IF (kind IN ('post', 'reply')) IS NOT TRUE THEN
    RAISE EXCEPTION 'the kind must be ''post'' or ''reply'', not %', quote_nullable(kind);
  ELSIF (btrim(reason) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the reason is missing';
  ELSIF duration_days < 1 THEN
    RAISE EXCEPTION 'the number of days must be 1 or more, or NULL for no end, not %', duration_days;
  ELSIF (btrim(moderator) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the moderator''s name is missing';
  END IF;

  IF kind = 'post' THEN
    SELECT i.author_token_hash INTO v_author_hash FROM ugc.community_posts i WHERE i.id = ban_community_author.id;
  ELSE
    SELECT i.author_token_hash INTO v_author_hash FROM ugc.community_replies i WHERE i.id = ban_community_author.id;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'there is no % %', kind, coalesce(id::text, 'without an ID');
  END IF;

  INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by, expires_at)
  VALUES (v_author_hash, ban_community_author.reason, moderator, v_end);
  RETURN format('the author of %s %s is banned %s, by %s', kind, id,
                coalesce('until ' || to_char(v_end AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') || ' Dhaka time', 'without an end date'),
                moderator);
END $$;
REVOKE ALL ON FUNCTION ugc.ban_community_author(text, uuid, text, integer, text) FROM PUBLIC;

-- Erases what readers no longer get (ADR-F12). Nobody has to run it for expiry to hold, and a second run changes nothing.
-- It returns how many items it changed: posts and replies in expired requests, with the replies of removed posts;
-- expired contact replies elsewhere; items rejected over 30 days ago; and reports whose network it forgot.
CREATE FUNCTION ugc.purge_community()
RETURNS TABLE (ended_threads integer, expired_contact_replies integer, old_rejections integer, report_hashes integer)
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
BEGIN
  -- All replies in one statement, and before the posts: like an author's delete, it locks a reply first and then, in
  -- the trigger that corrects reply_count, its post. The other way round, the two could wait for each other.
  WITH due AS (
    SELECT r.id,
           CASE
             WHEN p.moderation_status = 'rejected' OR p.purged_at IS NOT NULL
               OR (p.type = 'request' AND p.last_activity_at <= now() - interval '60 days') THEN 'ended thread'
             WHEN r.has_contact_details AND r.created_at <= now() - interval '60 days' THEN 'contact details'
             -- One that was rejected by hand has no moderated_at, and may still hold its text.
             WHEN r.moderation_status = 'rejected'
               AND coalesce(r.moderated_at, r.created_at) <= now() - interval '30 days' THEN 'rejection'
           END AS why
    FROM ugc.community_replies r JOIN ugc.community_posts p ON p.id = r.post_id
    WHERE r.purged_at IS NULL
  ), erased AS (
    UPDATE ugc.community_replies r
    SET body = NULL, author_name = NULL, place_id = NULL, has_contact_details = false, moderation_reason = NULL, purged_at = now()
    FROM due WHERE r.id = due.id AND due.why IS NOT NULL
    RETURNING due.why
  )
  SELECT count(*) FILTER (WHERE why = 'ended thread'), count(*) FILTER (WHERE why = 'contact details'),
         count(*) FILTER (WHERE why = 'rejection')
  INTO ended_threads, expired_contact_replies, old_rejections FROM erased;

  -- Without its replies, an expired request is only older.
  WITH due AS (
    SELECT p.id,
           CASE
             WHEN p.type = 'request' AND p.last_activity_at <= now() - interval '60 days' THEN 'ended thread'
             WHEN p.moderation_status = 'rejected'
               AND coalesce(p.moderated_at, p.created_at) <= now() - interval '30 days' THEN 'rejection'
           END AS why
    FROM ugc.community_posts p
    WHERE p.purged_at IS NULL
  ), erased AS (
    UPDATE ugc.community_posts p
    SET title = NULL, body = NULL, author_name = NULL, place_id = NULL, moderation_reason = NULL, purged_at = now()
    FROM due WHERE p.id = due.id AND due.why IS NOT NULL
    RETURNING due.why
  )
  SELECT ended_threads + count(*) FILTER (WHERE why = 'ended thread'), old_rejections + count(*) FILTER (WHERE why = 'rejection')
  INTO ended_threads, old_rejections FROM erased;

  UPDATE ugc.community_reports SET reporter_ip_hash = NULL
  WHERE reporter_ip_hash IS NOT NULL AND created_at <= now() - interval '90 days';
  GET DIAGNOSTICS report_hashes = ROW_COUNT;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION ugc.purge_community() FROM PUBLIC;

-- Guarded like 0018.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    GRANT SELECT ON ugc.community_posts, ugc.community_replies, ugc.community_votes, ugc.community_reports,
                    ugc.community_bans TO food_api;
    -- Column by column, as in 0021: a new item can never bring its own votes, replies, immunity or dates.
    GRANT INSERT (client_id, district_id, type, title, body, author_name, place_id, author_token_hash, moderation_status,
                  moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
                  moderation_degraded)
      ON ugc.community_posts TO food_api;
    GRANT INSERT (client_id, post_id, body, author_name, place_id, author_token_hash, has_contact_details, moderation_status,
                  moderation_source, moderation_category, moderation_confidence, moderation_reason, moderation_judge,
                  moderation_degraded)
      ON ugc.community_replies TO food_api;
    -- An author's edit, resolve and delete. There is no DELETE: a self-delete erases the text and keeps the row.
    -- Never the counters, dates, author, type, district or thread, nor the moderator's own columns.
    GRANT UPDATE (title, body, author_name, place_id, moderation_status, moderation_source, moderation_category,
                  moderation_confidence, moderation_reason, moderation_judge, moderation_degraded, report_immune,
                  resolved_at, edited_at, deleted_at)
      ON ugc.community_posts TO food_api;
    GRANT UPDATE (body, author_name, place_id, has_contact_details, moderation_status, moderation_source,
                  moderation_category, moderation_confidence, moderation_reason, moderation_judge,
                  moderation_degraded, report_immune, edited_at, deleted_at)
      ON ugc.community_replies TO food_api;
    -- Removing a vote leaves nothing behind. This is the only DELETE that food_api has in ugc.
    GRANT INSERT (post_id, reply_id, voter_token_hash), DELETE ON ugc.community_votes TO food_api;
    -- A repeated report replaces these three, and nothing removes a report.
    GRANT INSERT (post_id, reply_id, reporter_token_hash, reporter_ip_hash, reason),
          UPDATE (reason, reporter_ip_hash, created_at)
      ON ugc.community_reports TO food_api;
  END IF;
  -- merge_places() runs as food_worker (0023). It moves tags, and reads nothing that anyone wrote.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    GRANT SELECT (id, place_id), UPDATE (place_id) ON ugc.community_posts, ugc.community_replies TO food_worker;
    GRANT INSERT ON ugc.community_place_moves TO food_worker;
    GRANT USAGE ON SEQUENCE ugc.community_place_moves_id_seq TO food_worker;
  END IF;
END $$;

-- migrate:down
DROP FUNCTION ugc.purge_community();
DROP FUNCTION ugc.ban_community_author(text, uuid, text, integer, text);
DROP FUNCTION ugc.moderate_community(text, uuid, text, text);
DROP VIEW ugc.community_queue;
-- Each table takes its indexes, constraints, triggers and grants with it.
DROP TABLE ugc.community_bans;
DROP TABLE ugc.community_place_moves;
DROP TABLE ugc.community_reports;
DROP FUNCTION ugc.trg_community_reports_hide();
DROP TABLE ugc.community_votes;
DROP FUNCTION ugc.trg_community_votes_count();
DROP TABLE ugc.community_replies;
DROP FUNCTION ugc.trg_community_replies_activity();
DROP TABLE ugc.community_posts;
