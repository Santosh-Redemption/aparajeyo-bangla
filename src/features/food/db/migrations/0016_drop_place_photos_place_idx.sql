-- migrate:up
-- place_photos_place_sha_uq (0002) already serves every lookup by place_id. This older index on
-- (place_id, sort_order) competed with it: the planner chose it for the detail photos
-- (Guide §10 Slice 4.2). A place has few photos, so sorting them costs nothing.
DROP INDEX place_photos_place_idx;

-- migrate:down
CREATE INDEX place_photos_place_idx ON place_photos USING btree (place_id, sort_order);
