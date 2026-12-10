-- migrate:up
-- Place search (contract v0.5): `cuisines && ARRAY[...]`, for a cuisine named by q or sent as the cuisine
-- filter. The trigram indexes on name_norm and name_roman (baseline) serve the name match.
CREATE INDEX places_food_cuisines_gin ON places USING gin (cuisines)
  WHERE overlay_type = 'food' AND is_active AND NOT is_hidden;

-- migrate:down
DROP INDEX places_food_cuisines_gin;
