-- SMD Jewellery ERP v0.8: immutable scale observations (stock weights remain unchanged).
BEGIN;
CREATE TABLE IF NOT EXISTS erp.scale_weighings (
 id TEXT PRIMARY KEY,
 item_id TEXT NOT NULL REFERENCES erp.items(id),
 tag_snapshot TEXT NOT NULL,
 raw_frame TEXT NOT NULL,
 measured_g TEXT NOT NULL,
 recorded_g TEXT NOT NULL,
 difference_g TEXT NOT NULL,
 tolerance_g TEXT NOT NULL,
 stability TEXT NOT NULL CHECK(stability IN ('STABLE','UNSTABLE','UNVERIFIED')),
 assessment TEXT NOT NULL CHECK(assessment IN ('MATCH','MISMATCH')),
 device_label TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES erp.users(id),
 captured_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_scale_weighings_item ON erp.scale_weighings(item_id,captured_at);
DROP TRIGGER IF EXISTS immutability_guard ON erp.scale_weighings;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.scale_weighings
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
REVOKE ALL ON erp.scale_weighings FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
