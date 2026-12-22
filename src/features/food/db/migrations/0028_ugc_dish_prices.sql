-- migrate:up
-- Food v0.9 (ADR-F16): guest dish prices. User content, so it lives in ugc (R13). The only foreign keys out of
-- ugc point to public.places(id); public.menu_* is never referenced, read for writing or written.

CREATE TABLE ugc.community_dish_prices (
  id                    uuid             PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Made by the client once per draft, so a repeated submission returns the first row (ADR-F11).
  client_id             uuid             NOT NULL,
  -- A price without its place means nothing, so it goes with the place. Places are normally merged, not
  -- deleted (ADR-F05), and merge_places() moves these rows.
  place_id              uuid             NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  -- DishCategory (contract/food_enums.json).
  category              text             NOT NULL
                                         CONSTRAINT community_dish_prices_category_chk CHECK (category IN (
                                           'biryani_polao', 'rice_bhorta', 'curry_dal', 'fish_seafood', 'kebab_grill',
                                           'paratha_naan', 'street_snacks', 'burger_fast_food', 'pizza_pasta', 'chinese_thai',
                                           'indian', 'set_platter', 'sweets_mithai', 'bakery_dessert', 'tea_coffee',
                                           'juice_drinks', 'other')),
  -- Exactly one is set while the row holds text: the script of the name's first letter decides (as v0.8).
  dish_name_en          text             NULL
                                         CONSTRAINT community_dish_prices_name_en_chk CHECK (char_length(dish_name_en) BETWEEN 2 AND 60),
  dish_name_bn          text             NULL
                                         CONSTRAINT community_dish_prices_name_bn_chk CHECK (char_length(dish_name_bn) BETWEEN 2 AND 60),
  -- Written by the API (normalizeQueryText of the name, '|', of the option). Groups reports of one dish.
  dish_key              text             NULL
                                         CONSTRAINT community_dish_prices_dish_key_chk CHECK (char_length(dish_key) BETWEEN 3 AND 100),
  -- Search keys. dish_name_norm: the API's light normalisation, later refined by the worker (§8.3).
  -- dish_name_roman: written only by food_worker (Python match_keys). NULL until then.
  dish_name_norm        text             NULL,
  dish_name_roman       text             NULL,
  option                text             NULL
                                         CONSTRAINT community_dish_prices_option_chk CHECK (char_length(option) BETWEEN 1 AND 30),
  servings              smallint         NULL
                                         CONSTRAINT community_dish_prices_servings_chk CHECK (servings BETWEEN 1 AND 20),
  price_bdt             integer          NOT NULL
                                         CONSTRAINT community_dish_prices_price_chk CHECK (price_bdt BETWEEN 10 AND 25000),
  -- The day the guest saw the price, in Dhaka. The API allows today and the 30 days before.
  observed_on           date             NOT NULL,
  -- HMAC-SHA256 of the author's token (ADR-F11). Never the token, never an IP address.
  author_token_hash     text             NOT NULL,
  user_id               text             NULL,
  -- No default: a writer that forgets it must not publish (as 0026).
  moderation_status     text             NOT NULL
                                         CONSTRAINT community_dish_prices_moderation_status_chk
                                         CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  moderation_source     text             NULL
                                         CONSTRAINT community_dish_prices_moderation_source_chk CHECK (moderation_source IN ('rules', 'ai')),
  moderation_category   text             NULL,
  moderation_confidence double precision NULL
                                         CONSTRAINT community_dish_prices_moderation_confidence_chk CHECK (moderation_confidence BETWEEN 0 AND 1),
  moderation_reason     text             NULL,
  moderation_judge      text             NULL,
  moderation_degraded   text             NULL,
  moderated_by          text             NULL,
  moderated_at          timestamptz      NULL,
  report_immune         boolean          NOT NULL DEFAULT false,
  reports_counted_from  timestamptz      NULL,
  -- Kept by the confirmations trigger, never written by the API.
  confirmation_count    integer          NOT NULL DEFAULT 0
                                         CONSTRAINT community_dish_prices_confirmation_count_chk CHECK (confirmation_count >= 0),
  -- NULL until a counted confirmation. Freshness is greatest(observed_on, last_confirmed_at).
  last_confirmed_at     timestamptz      NULL,
  superseded_at         timestamptz      NULL,
  superseded_by         uuid             NULL REFERENCES ugc.community_dish_prices(id) ON DELETE SET NULL,
  created_at            timestamptz      NOT NULL DEFAULT now(),
  deleted_at            timestamptz      NULL,
  purged_at             timestamptz      NULL,
  CONSTRAINT community_dish_prices_one_per_client_id UNIQUE (author_token_hash, client_id),
  -- Text may be missing only once it was erased.
  CONSTRAINT community_dish_prices_text_chk CHECK (
    (num_nonnulls(dish_name_en, dish_name_bn) = 1 AND dish_key IS NOT NULL AND dish_name_norm IS NOT NULL)
    OR moderation_status = 'rejected' OR deleted_at IS NOT NULL OR purged_at IS NOT NULL),
  -- A backstop only, one day looser on each side than the API's rule (today back to today-30 by the injected
  -- Clock), so clock skew between API and DB around Dhaka midnight, or a test clock, never fails an insert.
  CONSTRAINT community_dish_prices_observed_chk CHECK (
    observed_on <= (created_at AT TIME ZONE 'Asia/Dhaka')::date + 1
    AND observed_on >= (created_at AT TIME ZONE 'Asia/Dhaka')::date - 31),
  CONSTRAINT community_dish_prices_superseded_chk CHECK (superseded_by IS NULL OR superseded_at IS NOT NULL)
);

-- One live report per author, place and dish. A newer one supersedes the older first (API, merge_places()).
CREATE UNIQUE INDEX community_dish_prices_one_live_idx
  ON ugc.community_dish_prices (place_id, dish_key, author_token_hash)
  WHERE superseded_at IS NULL AND deleted_at IS NULL AND purged_at IS NULL AND moderation_status <> 'rejected';
-- Serving: current and earlier price per place and dish.
CREATE INDEX community_dish_prices_serve_idx
  ON ugc.community_dish_prices (place_id, dish_key, observed_on DESC, created_at DESC)
  WHERE moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL AND superseded_at IS NULL;
-- Dish search, the same predicate (§9.3).
CREATE INDEX community_dish_prices_norm_trgm ON ugc.community_dish_prices USING gin (dish_name_norm gin_trgm_ops)
  WHERE moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL AND superseded_at IS NULL;
CREATE INDEX community_dish_prices_roman_trgm ON ugc.community_dish_prices USING gin (dish_name_roman gin_trgm_ops)
  WHERE moderation_status = 'approved' AND deleted_at IS NULL AND purged_at IS NULL AND superseded_at IS NULL;
-- "Mine", and the queue.
CREATE INDEX community_dish_prices_author_idx ON ugc.community_dish_prices (author_token_hash, place_id, created_at DESC);
CREATE INDEX community_dish_prices_pending_idx ON ugc.community_dish_prices (created_at) WHERE moderation_status = 'pending';
-- The worker's roman backfill (§8.3).
CREATE INDEX community_dish_prices_unromanized_idx ON ugc.community_dish_prices (created_at)
  WHERE dish_name_roman IS NULL AND dish_name_norm IS NOT NULL;

-- "Still accurate". One per token for each price. A network (IP hash) refreshes a price at most once in 7 days
-- (D6): Bangladeshi mobile carriers put many strangers behind one CGNAT address, so a longer lock would shut
-- unrelated guests out. Confirmer networks are forgotten after 90 days (purge).
CREATE TABLE ugc.community_dish_confirmations (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  dish_price_id        uuid        NOT NULL REFERENCES ugc.community_dish_prices(id) ON DELETE CASCADE,
  confirmer_token_hash text        NOT NULL,
  -- NULL when unknown: then it is stored but never counts.
  confirmer_ip_hash    text        NULL,
  -- Set only by the BEFORE trigger (food_api has no INSERT on it): whether this confirmation refreshed the price.
  counted              boolean     NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_dish_confirmations_one_per_token UNIQUE (dish_price_id, confirmer_token_hash)
);
-- The 7-day network check.
CREATE INDEX community_dish_confirmations_network_idx
  ON ugc.community_dish_confirmations (dish_price_id, confirmer_ip_hash, created_at DESC) WHERE counted;

-- BEFORE: confirmers of one price take turns (NO KEY, as in 0026), then decide whether this one counts. A repeat by
-- the same token is skipped by ON CONFLICT DO NOTHING after this runs, and the AFTER trigger then never fires.
CREATE FUNCTION ugc.trg_community_dish_confirmations_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM ugc.community_dish_prices WHERE id = NEW.dish_price_id FOR NO KEY UPDATE;
  NEW.counted := NEW.confirmer_ip_hash IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ugc.community_dish_confirmations c
    WHERE c.dish_price_id = NEW.dish_price_id AND c.counted AND c.confirmer_ip_hash = NEW.confirmer_ip_hash
      AND c.created_at > NEW.created_at - interval '7 days');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_dish_confirmations_check() FROM PUBLIC;
CREATE TRIGGER community_dish_confirmations_check
  BEFORE INSERT ON ugc.community_dish_confirmations
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_dish_confirmations_check();

-- AFTER: a counted confirmation raises the count and refreshes the price.
CREATE FUNCTION ugc.trg_community_dish_confirmations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
BEGIN
  IF NEW.counted THEN
    UPDATE ugc.community_dish_prices d
    SET confirmation_count = (SELECT count(*) FROM ugc.community_dish_confirmations c
                              WHERE c.dish_price_id = d.id AND c.counted),
        last_confirmed_at = greatest(d.last_confirmed_at, NEW.created_at)
    WHERE d.id = NEW.dish_price_id;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_dish_confirmations() FROM PUBLIC;
CREATE TRIGGER community_dish_confirmations_count
  AFTER INSERT ON ugc.community_dish_confirmations
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_dish_confirmations();

-- Reports, one per reporter and price; a repeat replaces reason, network and time (as 0026).
CREATE TABLE ugc.community_dish_reports (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  dish_price_id       uuid        NOT NULL REFERENCES ugc.community_dish_prices(id) ON DELETE CASCADE,
  reporter_token_hash text        NOT NULL,
  reporter_ip_hash    text        NULL,
  -- DishPriceReportReason (contract/food_enums.json).
  reason              text        NOT NULL
                                  CONSTRAINT community_dish_reports_reason_chk
                                  CHECK (reason IN ('wrong_price', 'not_sold_here', 'spam', 'abuse', 'other')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_dish_reports_one_per_reporter UNIQUE (dish_price_id, reporter_token_hash)
);

-- 3 tokens on 3 networks hide an approved, non-immune price (ADR-F13), in the third report's transaction.
CREATE FUNCTION ugc.trg_community_dish_reports_hide() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ugc, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM ugc.community_dish_prices WHERE id = NEW.dish_price_id FOR NO KEY UPDATE;
  UPDATE ugc.community_dish_prices i SET moderation_status = 'pending'
  WHERE i.id = NEW.dish_price_id AND i.moderation_status = 'approved' AND NOT i.report_immune
    AND i.deleted_at IS NULL AND i.purged_at IS NULL
    AND (SELECT least(count(DISTINCT r.reporter_token_hash), count(DISTINCT r.reporter_ip_hash))
         FROM ugc.community_dish_reports r
         WHERE r.dish_price_id = i.id AND r.created_at > coalesce(i.reports_counted_from, '-infinity')) >= 3;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ugc.trg_community_dish_reports_hide() FROM PUBLIC;
CREATE TRIGGER community_dish_reports_hide
  AFTER INSERT OR UPDATE ON ugc.community_dish_reports
  FOR EACH ROW EXECUTE FUNCTION ugc.trg_community_dish_reports_hide();

-- Every price that merge_places() moved (ADR-F10 consequence), and whether the move superseded it.
CREATE TABLE ugc.community_dish_price_moves (
  id            bigserial   PRIMARY KEY,
  merge_id      bigint      NOT NULL REFERENCES ugc.place_merges(id) ON DELETE CASCADE,
  dish_price_id uuid        NOT NULL REFERENCES ugc.community_dish_prices(id) ON DELETE CASCADE,
  from_place_id uuid        NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  to_place_id   uuid        NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  superseded    boolean     NOT NULL DEFAULT false,
  CONSTRAINT community_dish_price_moves_once UNIQUE (dish_price_id, merge_id)
);
CREATE INDEX community_dish_price_moves_merge_idx ON ugc.community_dish_price_moves (merge_id);

-- The moderator's tools for community dish prices (ADR-F13, spec §4.1). They run in Supabase Studio as the
-- database owner, and for nobody else. The queue: the most reported price first, then the oldest. Reports that a
-- decision has settled do not count. official_menu says whether rule P1 closes the place now (the served-menu
-- test of v0.8, with SQL now(), which is fine for a Studio tool): approving such a price changes nothing visible.
-- This is the only read of public.menu_* from ugc, and it is a read.
CREATE VIEW ugc.community_menu_queue AS
SELECT d.id, d.place_id, coalesce(p.name_en, p.name_bn) AS place_name, p.district_id, d.category, d.dish_name_en,
       d.dish_name_bn, d.option, d.servings, d.price_bdt, d.observed_on, d.moderation_category, d.moderation_reason,
       r.reporters, r.report_reasons, d.created_at,
       EXISTS (
         SELECT 1 FROM public.place_menu_links l
         JOIN public.menu_sources s ON s.id = l.menu_source_id AND s.last_ok_at >= now() - interval '60 days' AND s.status <> 'retired'
         JOIN public.menu_items i ON i.menu_source_id = s.id AND i.is_active
         WHERE l.place_id = d.place_id) AS official_menu
FROM ugc.community_dish_prices d
JOIN public.places p ON p.id = d.place_id
CROSS JOIN LATERAL (
  -- One report for each reporter and price, so the rows are the reporters.
  SELECT count(DISTINCT reporter_token_hash)::int AS reporters, coalesce(array_agg(DISTINCT reason ORDER BY reason), '{}') AS report_reasons
  FROM ugc.community_dish_reports
  WHERE dish_price_id = d.id AND created_at > coalesce(d.reports_counted_from, '-infinity')
) r
WHERE d.moderation_status = 'pending' AND d.deleted_at IS NULL AND d.purged_at IS NULL
ORDER BY r.reporters DESC, d.created_at, d.id;
REVOKE ALL ON ugc.community_menu_queue FROM PUBLIC;

-- Decides about one price, whether or not it waits in the queue. 'approve' publishes it and makes it immune to
-- reports. 'reject' erases what its author wrote; the row stays, so that the author sees that it was removed.
CREATE FUNCTION ugc.moderate_dish_price(id uuid, decision text, moderator text) RETURNS text
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_price record;
  v_now   timestamptz;
BEGIN
  -- IS NOT TRUE, because NULL is wrong too.
  IF (decision IN ('approve', 'reject')) IS NOT TRUE THEN
    RAISE EXCEPTION 'the decision must be ''approve'' or ''reject'', not %', quote_nullable(decision);
  ELSIF (btrim(moderator) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the moderator''s name is missing';
  END IF;

  -- The price is locked before the time is taken, so a report that is already stored never counts later.
  SELECT d.moderation_status, d.deleted_at, d.purged_at INTO v_price
  FROM ugc.community_dish_prices d WHERE d.id = moderate_dish_price.id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'there is no dish price %', coalesce(id::text, 'without an ID');
  ELSIF v_price.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'dish price % was deleted by its author', id;
  ELSIF v_price.purged_at IS NOT NULL THEN
    RAISE EXCEPTION 'dish price % was purged', id;
  ELSIF decision = 'approve' AND v_price.moderation_status = 'rejected' THEN
    RAISE EXCEPTION 'dish price % was rejected, and its text is erased', id;
  END IF;
  v_now := clock_timestamp();

  IF decision = 'approve' THEN
    UPDATE ugc.community_dish_prices d
    SET moderation_status = 'approved', report_immune = true, reports_counted_from = v_now,
        moderated_by = moderator, moderated_at = v_now
    WHERE d.id = moderate_dish_price.id;
  ELSE
    UPDATE ugc.community_dish_prices d
    SET moderation_status = 'rejected', dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL,
        dish_name_roman = NULL, option = NULL, moderation_reason = NULL, moderated_by = moderator, moderated_at = v_now
    WHERE d.id = moderate_dish_price.id;
  END IF;
  RETURN format('dish price %s: %s by %s', id, CASE decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END, moderator);
END $$;
REVOKE ALL ON FUNCTION ugc.moderate_dish_price(uuid, text, text) FROM PUBLIC;

-- Bans the author of a price in the same table as ban_community_author, so that one ban covers posts, replies and
-- prices. The hash outlives the text, so it works on rejected, deleted and purged prices too. duration_days NULL: no
-- end. It changes no price.
CREATE FUNCTION ugc.ban_dish_price_author(id uuid, reason text, duration_days integer, moderator text) RETURNS text
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
DECLARE
  v_author_hash text;
  v_end         timestamptz := now() + make_interval(days => duration_days);
BEGIN
  IF (btrim(reason) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the reason is missing';
  ELSIF duration_days < 1 THEN
    RAISE EXCEPTION 'the number of days must be 1 or more, or NULL for no end, not %', duration_days;
  ELSIF (btrim(moderator) <> '') IS NOT TRUE THEN
    RAISE EXCEPTION 'the moderator''s name is missing';
  END IF;

  SELECT d.author_token_hash INTO v_author_hash FROM ugc.community_dish_prices d WHERE d.id = ban_dish_price_author.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'there is no dish price %', coalesce(id::text, 'without an ID');
  END IF;

  INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by, expires_at)
  VALUES (v_author_hash, ban_dish_price_author.reason, moderator, v_end);
  RETURN format('the author of dish price %s is banned %s, by %s', id,
                coalesce('until ' || to_char(v_end AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') || ' Dhaka time', 'without an end date'),
                moderator);
END $$;
REVOKE ALL ON FUNCTION ugc.ban_dish_price_author(uuid, text, integer, text) FROM PUBLIC;

-- Erases what readers no longer get. Nobody has to run it for expiry to hold, and a second run changes nothing. It
-- returns how many rows each step changed: 1. rejected over 30 days ago (a hand-made rejection has no moderated_at,
-- and may still hold its text); 2. not fresh for over 365 days, that is, whose freshness (the later of observed_on
-- and the last counted confirmation) ended over 365 days ago, 90 days after it began; 3. superseded over 90 days
-- ago. Each of those loses its text and gets purged_at. 4. Reports older than 90 days forget their network. 5.
-- Confirmations older than 90 days forget theirs (`counted` stays: the count was true when it was made).
CREATE FUNCTION ugc.purge_community_menus()
RETURNS TABLE (old_rejections integer, long_stale integer, old_superseded integer, report_hashes integer, confirmation_hashes integer)
LANGUAGE plpgsql SET search_path = ugc, public, pg_temp AS $$
BEGIN
  UPDATE ugc.community_dish_prices
  SET dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL, dish_name_roman = NULL,
      option = NULL, moderation_reason = NULL, purged_at = now()
  WHERE purged_at IS NULL AND moderation_status = 'rejected' AND coalesce(moderated_at, created_at) <= now() - interval '30 days';
  GET DIAGNOSTICS old_rejections = ROW_COUNT;

  UPDATE ugc.community_dish_prices
  SET dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL, dish_name_roman = NULL,
      option = NULL, moderation_reason = NULL, purged_at = now()
  WHERE purged_at IS NULL
    AND greatest(observed_on::timestamp AT TIME ZONE 'Asia/Dhaka', last_confirmed_at) <= now() - interval '455 days';
  GET DIAGNOSTICS long_stale = ROW_COUNT;

  UPDATE ugc.community_dish_prices
  SET dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL, dish_name_roman = NULL,
      option = NULL, moderation_reason = NULL, purged_at = now()
  WHERE purged_at IS NULL AND superseded_at <= now() - interval '90 days';
  GET DIAGNOSTICS old_superseded = ROW_COUNT;

  UPDATE ugc.community_dish_reports SET reporter_ip_hash = NULL
  WHERE reporter_ip_hash IS NOT NULL AND created_at <= now() - interval '90 days';
  GET DIAGNOSTICS report_hashes = ROW_COUNT;

  UPDATE ugc.community_dish_confirmations SET confirmer_ip_hash = NULL
  WHERE confirmer_ip_hash IS NOT NULL AND created_at <= now() - interval '90 days';
  GET DIAGNOSTICS confirmation_hashes = ROW_COUNT;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION ugc.purge_community_menus() FROM PUBLIC;

-- Least privilege (spec §4.2), guarded like 0018, 0026 and 0027: a role that does not exist is skipped.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    GRANT SELECT ON ugc.community_dish_prices, ugc.community_dish_confirmations, ugc.community_dish_reports TO food_api;
    -- A new price never brings its own confirmations, immunity, supersede or dates.
    GRANT INSERT (client_id, place_id, category, dish_name_en, dish_name_bn, dish_key, dish_name_norm, option, servings,
                  price_bdt, observed_on, author_token_hash, moderation_status, moderation_source, moderation_category,
                  moderation_confidence, moderation_reason, moderation_judge, moderation_degraded)
      ON ugc.community_dish_prices TO food_api;
    -- Self-delete erases the text; a new report supersedes the author's own older one. No edits, no DELETE.
    GRANT UPDATE (dish_name_en, dish_name_bn, dish_key, dish_name_norm, dish_name_roman, option, moderation_reason,
                  deleted_at, superseded_at, superseded_by)
      ON ugc.community_dish_prices TO food_api;
    GRANT INSERT (dish_price_id, confirmer_token_hash, confirmer_ip_hash) ON ugc.community_dish_confirmations TO food_api;
    GRANT INSERT (dish_price_id, reporter_token_hash, reporter_ip_hash, reason),
          UPDATE (reason, reporter_ip_hash, created_at)
      ON ugc.community_dish_reports TO food_api;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    -- merge_places() (§8.1) and the roman backfill (§8.3). It reads no price, and no author beyond the hash it compares.
    GRANT SELECT (id, place_id, dish_key, author_token_hash, observed_on, created_at, moderation_status,
                  superseded_at, deleted_at, purged_at, dish_name_en, dish_name_bn, dish_name_norm, dish_name_roman)
      ON ugc.community_dish_prices TO food_worker;
    GRANT UPDATE (place_id, superseded_at, superseded_by, dish_name_norm, dish_name_roman)
      ON ugc.community_dish_prices TO food_worker;
    GRANT INSERT ON ugc.community_dish_price_moves TO food_worker;
    GRANT USAGE ON SEQUENCE ugc.community_dish_price_moves_id_seq TO food_worker;
  END IF;
  -- directus_food: nothing (its search_path does not include ugc).
END $$;

-- migrate:down
DROP FUNCTION ugc.purge_community_menus();
DROP FUNCTION ugc.ban_dish_price_author(uuid, text, integer, text);
DROP FUNCTION ugc.moderate_dish_price(uuid, text, text);
DROP VIEW ugc.community_menu_queue;
DROP TABLE ugc.community_dish_price_moves;
DROP TABLE ugc.community_dish_reports;
DROP FUNCTION ugc.trg_community_dish_reports_hide();
DROP TABLE ugc.community_dish_confirmations;
DROP FUNCTION ugc.trg_community_dish_confirmations();
DROP FUNCTION ugc.trg_community_dish_confirmations_check();
DROP TABLE ugc.community_dish_prices;
