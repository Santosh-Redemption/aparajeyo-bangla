-- migrate:up
-- v0.6 B-1: more sources (ADR-F03), provenance in place_source_records (ADR-F03), and the Reality Gate's
-- decision kept apart from presence and merges (ADR-F06). food_survivor_rank() (0023) already ranks the
-- five sources.

ALTER TABLE places DROP CONSTRAINT places_source_check;
ALTER TABLE places ADD CONSTRAINT places_source_check
  CHECK (source IN ('osm', 'overture', 'foursquare', 'alltheplaces', 'chain_scraper'));
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_source_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_source_check
  CHECK (source IN ('osm', 'overture', 'foursquare', 'alltheplaces', 'chain_scraper'));

-- One record per source row. Its place_id is the place it belongs to now: itself, or the survivor it merged
-- into. contributed_fields holds what the survivor took from it. Per-feed sources use '<feed>:<native id>'.
CREATE TABLE public.place_source_records (
  id                 bigserial   PRIMARY KEY,
  place_id           uuid        NOT NULL REFERENCES public.places(id),
  source             text        NOT NULL
                                 CONSTRAINT place_source_records_source_check
                                 CHECK (source IN ('osm', 'overture', 'foursquare', 'alltheplaces', 'chain_scraper')),
  source_id          text        NOT NULL,
  license            text        NOT NULL,
  contributed_fields jsonb       NOT NULL DEFAULT '{}'::jsonb,
  last_seen_at       timestamptz NOT NULL,
  CONSTRAINT place_source_records_source_key UNIQUE (source, source_id)
);
CREATE INDEX place_source_records_place_ix ON public.place_source_records (place_id);

-- Backfill. Every row's own record, on its survivor when it is merged. A merged row contributed what its
-- survivor now shares with it: the legacy merges copied names and contact tags (keep_merged_details).
INSERT INTO place_source_records (place_id, source, source_id, license, contributed_fields, last_seen_at)
SELECT COALESCE(p.merged_into, p.id), p.source, p.source_id, p.source_license,
       CASE WHEN s.id IS NULL THEN '{}'::jsonb ELSE jsonb_strip_nulls(jsonb_build_object(
         'name_en',  CASE WHEN s.name_en = p.name_en THEN p.name_en END,
         'name_bn',  CASE WHEN s.name_bn = p.name_bn THEN p.name_bn END,
         'phone',    CASE WHEN s.tags -> 'phone' = p.tags -> 'phone' THEN p.tags -> 'phone' END,
         'website',  CASE WHEN s.tags -> 'website' = p.tags -> 'website' THEN p.tags -> 'website' END,
         'addr:full', CASE WHEN s.tags -> 'addr:full' = p.tags -> 'addr:full' THEN p.tags -> 'addr:full' END))
       END,
       p.last_seen_at
FROM places p
LEFT JOIN places s ON s.id = p.merged_into
ORDER BY p.first_seen_at, p.id;
-- A legacy member without a row of its own: merged_source_ids only ever held Overture IDs.
INSERT INTO place_source_records (place_id, source, source_id, license, last_seen_at)
SELECT DISTINCT ON (member.source_id) s.id, 'overture', member.source_id, 'CDLA-Permissive-2.0', s.last_seen_at
FROM places s
CROSS JOIN LATERAL jsonb_array_elements_text(s.merged_source_ids) AS member (source_id)
WHERE NOT EXISTS (SELECT 1 FROM places m WHERE m.source = 'overture' AND m.source_id = member.source_id)
ORDER BY member.source_id, s.first_seen_at, s.id
ON CONFLICT (source, source_id) DO NOTHING;

-- The Reality Gate (ADR-F06). publish_state is the gate's; publish_state_override is an editor's, and wins.
ALTER TABLE places
  ADD COLUMN publish_state text NOT NULL DEFAULT 'published'
    CONSTRAINT places_publish_state_chk CHECK (publish_state IN ('published', 'quarantined')),
  ADD COLUMN quarantine_reasons text[] NOT NULL DEFAULT '{}',
  ADD COLUMN publish_state_override text NULL
    CONSTRAINT places_publish_state_override_chk CHECK (publish_state_override IN ('published', 'quarantined'));

-- An inactive row that is not merged was deactivated for missing imports: it must stay inactive once
-- is_active is derived.
UPDATE places SET missed_imports = GREATEST(missed_imports, 2) WHERE NOT is_active AND merged_into IS NULL;

-- is_active = present (not merged, not missed twice) and published. Writers never set it themselves, so an
-- editor's override can never violate the CHECK below.
CREATE FUNCTION public.places_derive_is_active() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.is_active := (NEW.merged_into IS NULL AND NEW.missed_imports < 2
                    AND COALESCE(NEW.publish_state_override, NEW.publish_state) = 'published');
  RETURN NEW;
END $$;
CREATE TRIGGER places_derive_is_active BEFORE INSERT OR UPDATE ON public.places
  FOR EACH ROW EXECUTE FUNCTION public.places_derive_is_active();
-- Any row the update above did not settle.
UPDATE places SET is_active = is_active
WHERE is_active IS DISTINCT FROM (merged_into IS NULL AND missed_imports < 2
                                  AND COALESCE(publish_state_override, publish_state) = 'published');
-- The backstop the trigger always satisfies.
ALTER TABLE places ADD CONSTRAINT places_is_active_derived_chk
  CHECK (is_active = (merged_into IS NULL AND missed_imports < 2
                      AND COALESCE(publish_state_override, publish_state) = 'published'));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    GRANT SELECT, INSERT, UPDATE ON place_source_records TO food_worker;
    GRANT USAGE ON SEQUENCE place_source_records_id_seq TO food_worker;
  END IF;
  -- Attribution reads which sources a place carries (ADR-F09).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    GRANT SELECT ON place_source_records TO food_api;
  END IF;
  -- Editors promote or hold a place; the gate's own columns stay read-only to them.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_food') THEN
    GRANT UPDATE (publish_state_override) ON places TO directus_food;
  END IF;
END $$;

-- migrate:down
DO $$
DECLARE newer bigint;
BEGIN
  SELECT count(*) INTO newer FROM places WHERE source NOT IN ('osm', 'overture');
  IF newer > 0 THEN
    RAISE EXCEPTION '0024 down refused: % place(s) come from a source added in 0024', newer;
  END IF;
END $$;

-- merged_source_ids lists every member again, so that nothing merged after 0024 loses its provenance.
UPDATE places s
SET merged_source_ids = s.merged_source_ids || added.ids
FROM (
  SELECT r.place_id, jsonb_agg(r.source_id ORDER BY r.id) AS ids
  FROM place_source_records r
  JOIN places p ON p.id = r.place_id
  WHERE (r.source, r.source_id) <> (p.source, p.source_id)
    AND NOT p.merged_source_ids ? r.source_id
  GROUP BY r.place_id
) added
WHERE s.id = added.place_id;

ALTER TABLE places DROP CONSTRAINT places_is_active_derived_chk;
DROP TRIGGER places_derive_is_active ON public.places;
DROP FUNCTION public.places_derive_is_active();
ALTER TABLE places
  DROP COLUMN publish_state_override,
  DROP COLUMN quarantine_reasons,
  DROP COLUMN publish_state;

DROP TABLE place_source_records;

DELETE FROM food_import_rejects WHERE source NOT IN ('osm', 'overture');
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_source_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_source_check
  CHECK (source IN ('osm', 'overture'));
ALTER TABLE places DROP CONSTRAINT places_source_check;
ALTER TABLE places ADD CONSTRAINT places_source_check CHECK (source IN ('osm', 'overture'));
