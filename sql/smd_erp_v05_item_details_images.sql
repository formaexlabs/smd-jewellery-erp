-- Apply only on the dedicated SMD Jewellery ERP project. Private server-only schema.
BEGIN;
CREATE TABLE IF NOT EXISTS erp.item_details (
 item_id TEXT PRIMARY KEY REFERENCES erp.items(id),
 jewellery_type TEXT NOT NULL DEFAULT '', design_code TEXT NOT NULL DEFAULT '',
 collection_name TEXT NOT NULL DEFAULT '', size_label TEXT NOT NULL DEFAULT '',
 size_system TEXT NOT NULL DEFAULT '', hallmark_huid TEXT NOT NULL DEFAULT '',
 finish TEXT NOT NULL DEFAULT '', refinery_brand TEXT NOT NULL DEFAULT '',
 refinery_serial TEXT NOT NULL DEFAULT '', making_charge_inr TEXT NOT NULL DEFAULT '0',
 remarks TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_item_details_design ON erp.item_details(design_code);
CREATE INDEX IF NOT EXISTS ix_item_details_type ON erp.item_details(jewellery_type);
CREATE TABLE IF NOT EXISTS erp.item_images (
 id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES erp.items(id),
 storage_key TEXT NOT NULL UNIQUE, filename TEXT NOT NULL,
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg')),
 size_bytes INTEGER NOT NULL CHECK(size_bytes>0), sha256 TEXT NOT NULL,
 uploaded_by TEXT NOT NULL REFERENCES erp.users(id), uploaded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_item_images_item ON erp.item_images(item_id,uploaded_at);
DROP TRIGGER IF EXISTS immutability_guard ON erp.item_images;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.item_images
FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
REVOKE ALL ON erp.item_details, erp.item_images FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
