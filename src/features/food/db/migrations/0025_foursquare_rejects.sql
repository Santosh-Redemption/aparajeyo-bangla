-- migrate:up
-- v0.6 B-4 (ADR-F06): Foursquare OS Places marks venues that users reported as not existing, private,
-- duplicated, to delete or inappropriate (unresolved_flags). The importer logs them as 'flagged'
-- instead of staging them; a closed venue (date_closed or the 'closed' flag) stays 'closed'.
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'foreign_country', 'no_name', 'unmapped_category',
                    'low_confidence', 'closed', 'temporarily_closed', 'flagged'));

-- migrate:down
DELETE FROM food_import_rejects WHERE reason = 'flagged';
ALTER TABLE food_import_rejects DROP CONSTRAINT food_import_rejects_reason_check;
ALTER TABLE food_import_rejects ADD CONSTRAINT food_import_rejects_reason_check
  CHECK (reason IN ('outside_admin_polygons', 'foreign_country', 'no_name', 'unmapped_category',
                    'low_confidence', 'closed', 'temporarily_closed'));
