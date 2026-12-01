-- migrate:up
-- Restores the (place_id, sort_order) index that 0016 dropped. It matches the place-card
-- photo query exactly (filter by place_id, order by sort_order). The drop in 0016 was not
-- backed by a measurement. Slice 4.2 c4 now names this index.
CREATE INDEX IF NOT EXISTS place_photos_place_idx ON place_photos USING btree (place_id, sort_order);

-- migrate:down
DROP INDEX IF EXISTS place_photos_place_idx;
