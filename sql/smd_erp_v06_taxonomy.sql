-- SMD Jewellery ERP v0.6: multi-dimensional item classification.
-- Apply only to the dedicated SMD ERP Supabase project. Never to Bankverto.
BEGIN;
CREATE TABLE IF NOT EXISTS erp.item_classifications (
  item_id TEXT PRIMARY KEY REFERENCES erp.items(id),
  metal_form TEXT NOT NULL DEFAULT '',
  metal_colour TEXT NOT NULL DEFAULT '',
  jewellery_style TEXT NOT NULL DEFAULT '',
  setting_style TEXT NOT NULL DEFAULT '',
  work_stage TEXT NOT NULL DEFAULT '',
  stone_origin TEXT NOT NULL DEFAULT '',
  stone_shape TEXT NOT NULL DEFAULT '',
  stone_cut TEXT NOT NULL DEFAULT '',
  stone_treatment TEXT NOT NULL DEFAULT '',
  stone_lab TEXT NOT NULL DEFAULT '',
  stone_colour TEXT NOT NULL DEFAULT '',
  stone_clarity TEXT NOT NULL DEFAULT '',
  stone_certificate TEXT NOT NULL DEFAULT '',
  fineness_ppt INTEGER CHECK (fineness_ppt BETWEEN 0 AND 1000),
  purity_grade TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_class_metal_form ON erp.item_classifications(metal_form);
CREATE INDEX IF NOT EXISTS ix_class_stone_shape ON erp.item_classifications(stone_shape);
CREATE INDEX IF NOT EXISTS ix_class_stone_colour ON erp.item_classifications(stone_colour);
CREATE INDEX IF NOT EXISTS ix_class_fineness ON erp.item_classifications(fineness_ppt);
REVOKE ALL ON erp.item_classifications FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
