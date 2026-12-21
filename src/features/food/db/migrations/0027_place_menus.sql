-- migrate:up
-- Food v0.8 (ADR-F15): menu facts from approved first-party websites. Menus never flow into places or any
-- ODbL row: a place reaches a menu only through place_menu_links. places itself is not altered.

-- Menu runs are kept out of sync_runs: dataset_version is the latest successful sync_runs row of any source,
-- so a weekly menu run there would move every pins and search cache key and the date that users see.
CREATE TABLE public.menu_sync_runs (
  id           bigserial    PRIMARY KEY,
  status       text         NOT NULL
                            CONSTRAINT menu_sync_runs_status_check CHECK (status IN ('running', 'succeeded', 'failed')),
  started_at   timestamptz  NOT NULL,
  finished_at  timestamptz  NULL,
  notes        jsonb        NOT NULL DEFAULT '{}'::jsonb
);

-- One menu: a brand's (feed) or one outlet's (feed:outlet), as the approved allowlist names it.
CREATE TABLE public.menu_sources (
  id               text         PRIMARY KEY
                                CONSTRAINT menu_sources_id_check CHECK (id ~ '^[a-z0-9_]+(:[a-z0-9_]+)?$'),
  feed             text         NOT NULL
                                CONSTRAINT menu_sources_feed_check CHECK (feed ~ '^[a-z0-9_]+$'),
  brand            text         NOT NULL
                                CONSTRAINT menu_sources_brand_check CHECK (char_length(brand) BETWEEN 1 AND 80),
  brand_bn         text         NULL,
  outlet_label     text         NULL,
  -- MenuScope (contract/food_enums.json).
  scope            text         NOT NULL
                                CONSTRAINT menu_sources_scope_check CHECK (scope IN ('brand', 'outlet')),
  host             text         NOT NULL,
  menu_url         text         NOT NULL
                                CONSTRAINT menu_sources_menu_url_check CHECK (menu_url ~ '^https://'),
  prices_may_vary  boolean      NOT NULL,
  source_license   text         NOT NULL DEFAULT 'first-party-facts'
                                CONSTRAINT menu_sources_source_license_check CHECK (source_license = 'first-party-facts'),
  -- MenuSourceStatus (contract/food_enums.json).
  status           text         NOT NULL
                                CONSTRAINT menu_sources_status_check CHECK (status IN ('ok', 'failed', 'retired')),
  last_ok_at       timestamptz  NULL,
  last_ok_run_id   bigint       NULL REFERENCES public.menu_sync_runs(id),
  last_error       text         NULL,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT menu_sources_outlet_check CHECK ((scope = 'outlet') = (outlet_label IS NOT NULL))
);

-- Facts only (ADR-F15): never a description, image, rating or stock.
CREATE TABLE public.menu_items (
  id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_source_id   text         NOT NULL REFERENCES public.menu_sources(id) ON DELETE CASCADE,
  -- sha1 of (normalised category, dish_name_norm, normalised option): stable across runs.
  item_key         text         NOT NULL
                                CONSTRAINT menu_items_item_key_check CHECK (item_key ~ '^[0-9a-f]{40}$'),
  category         text         NULL
                                CONSTRAINT menu_items_category_check CHECK (char_length(category) BETWEEN 1 AND 60),
  dish_name_en     text         NULL
                                CONSTRAINT menu_items_dish_name_en_check CHECK (char_length(dish_name_en) BETWEEN 2 AND 120),
  dish_name_bn     text         NULL
                                CONSTRAINT menu_items_dish_name_bn_check CHECK (char_length(dish_name_bn) BETWEEN 2 AND 120),
  -- Written by the worker only (food_shared.bangla_norm); the API never builds them.
  dish_name_norm   text         NOT NULL,
  dish_name_roman  text         NULL,
  -- The portion or option as the menu publishes it ("1 person", "Combo", "Regular").
  option           text         NULL
                                CONSTRAINT menu_items_option_check CHECK (char_length(option) BETWEEN 1 AND 40),
  servings         smallint     NULL
                                CONSTRAINT menu_items_servings_check CHECK (servings BETWEEN 1 AND 50),
  -- Whole taka. The floor drops test products (a ৳1 "Test Payment").
  price_bdt        integer      NOT NULL
                                CONSTRAINT menu_items_price_bdt_check CHECK (price_bdt BETWEEN 10 AND 50000),
  -- The row's place on its menu page, from the latest healthy run: sections and items keep page order.
  position         integer      NOT NULL
                                CONSTRAINT menu_items_position_check CHECK (position >= 0),
  source_url       text         NOT NULL
                                CONSTRAINT menu_items_source_url_check CHECK (source_url ~ '^https://'),
  first_seen_at    timestamptz  NOT NULL,
  -- The last run that saw this item at this price.
  observed_at      timestamptz  NOT NULL,
  missed_runs      smallint     NOT NULL DEFAULT 0
                                CONSTRAINT menu_items_missed_runs_check CHECK (missed_runs >= 0),
  is_active        boolean      NOT NULL DEFAULT true,
  CONSTRAINT menu_items_name_check CHECK (dish_name_en IS NOT NULL OR dish_name_bn IS NOT NULL),
  CONSTRAINT menu_items_observed_check CHECK (observed_at >= first_seen_at),
  CONSTRAINT menu_items_source_item_key UNIQUE (menu_source_id, item_key)
);
-- Dish search (contract §2.5, v0.8): served items only, like the places_name_trgm indexes.
CREATE INDEX menu_items_norm_trgm ON public.menu_items USING gin (dish_name_norm gin_trgm_ops) WHERE is_active;
CREATE INDEX menu_items_roman_trgm ON public.menu_items USING gin (dish_name_roman gin_trgm_ops) WHERE is_active;
CREATE INDEX menu_items_source_price ON public.menu_items (menu_source_id, price_bdt) WHERE is_active;

CREATE TABLE public.place_menu_links (
  place_id         uuid         NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  menu_source_id   text         NOT NULL REFERENCES public.menu_sources(id) ON DELETE CASCADE,
  -- Which allowlist rule linked the place (spec §7).
  -- MenuLinkRule (contract/food_enums.json). Name similarity alone never links.
  linked_by        text         NOT NULL
                                CONSTRAINT place_menu_links_linked_by_check
                                CHECK (linked_by IN ('chain_feed', 'brand_wikidata', 'website_hosts')),
  PRIMARY KEY (place_id, menu_source_id)
);
CREATE INDEX place_menu_links_source ON public.place_menu_links (menu_source_id);

-- Least privilege, guarded like 0018 and 0026: a role that does not exist is skipped.
DO $$
BEGIN
  -- The API only reads menus.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_api') THEN
    GRANT SELECT ON public.menu_sources, public.menu_items, public.place_menu_links TO food_api;
  END IF;
  -- food_menu_sync writes runs, sources and items; it never deletes an item (a missing item is
  -- deactivated). It recomputes links, and merge_places() moves them, so links take INSERT and DELETE.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'food_worker') THEN
    GRANT SELECT, INSERT, UPDATE ON public.menu_sync_runs, public.menu_sources, public.menu_items TO food_worker;
    GRANT USAGE ON SEQUENCE public.menu_sync_runs_id_seq TO food_worker;
    GRANT SELECT, INSERT, DELETE ON public.place_menu_links TO food_worker;
  END IF;
END $$;

-- migrate:down
DROP TABLE public.place_menu_links;
DROP TABLE public.menu_items;
DROP TABLE public.menu_sources;
DROP TABLE public.menu_sync_runs;
