-- migrate:up
-- The importer rejects places that carry a foreign marker: an addr:country other than BD, or an
-- Indian phone number (+91 / 0091) on a point outside every district polygon.
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'foreign_country', 'no_name', 'unmapped_category',
                    'low_confidence'));

-- migrate:down
-- The old constraint cannot hold the new reason, so its log rows go first.
DELETE FROM food_import_rejects WHERE reason = 'foreign_country';
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'no_name', 'unmapped_category', 'low_confidence'));
