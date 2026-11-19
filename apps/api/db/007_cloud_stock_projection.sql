-- Offline-safe READ-ONLY projection of cloud-validated pilot receipts/moves.
-- STAGED. Apply after local migrations 001-006 on a disposable SMD DB.
-- This never updates inventory_items or any financial/material ledger.
BEGIN;
CREATE TABLE smd_cloud_stock_cursor (
 organisation_id uuid PRIMARY KEY REFERENCES organisations(id),
 last_sequence bigint NOT NULL DEFAULT 0 CHECK(last_sequence>=0),
 last_success_at timestamptz
);
CREATE TABLE smd_cloud_stock_projection (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 item_id uuid NOT NULL,
 tag_code varchar(64) NOT NULL,
 description varchar(200) NOT NULL,
 category varchar(64) NOT NULL,
 metal varchar(10) NOT NULL CHECK(metal IN ('GOLD','SILVER','PLATINUM')),
 purity_permille numeric(5,1) NOT NULL CHECK(purity_permille>0 AND purity_permille<=1000),
 gross_weight_g numeric(18,3) NOT NULL CHECK(gross_weight_g>0),
 deduction_weight_g numeric(18,3) NOT NULL CHECK(deduction_weight_g>=0),
 net_metal_weight_g numeric(18,3) GENERATED ALWAYS AS
   (gross_weight_g-deduction_weight_g) STORED,
 fine_metal_weight_g numeric(18,3) GENERATED ALWAYS AS
   (round((gross_weight_g-deduction_weight_g)*purity_permille/1000,3)) STORED,
 location varchar(120) NOT NULL,
 status text NOT NULL CHECK(status='QC_HOLD'),
 row_version integer NOT NULL CHECK(row_version>=1),
 cloud_sequence bigint NOT NULL CHECK(cloud_sequence>=1),
 source_created_at timestamptz NOT NULL,
 source_updated_at timestamptz NOT NULL,
 projected_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,item_id),
 UNIQUE(organisation_id,tag_code),
 CHECK(deduction_weight_g<gross_weight_g)
);
CREATE INDEX smd_cloud_stock_projection_list_idx
 ON smd_cloud_stock_projection(organisation_id,cloud_sequence DESC,item_id);

CREATE TABLE smd_cloud_stock_inbox (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 sequence bigint NOT NULL CHECK(sequence>0),
 event_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 item_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('RECEIVED','RELOCATED')),
 row_version integer NOT NULL CHECK(row_version>=1),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 actor_cloud_user_id uuid NOT NULL,
 device_id uuid NOT NULL,
 occurred_at timestamptz NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,sequence),
 UNIQUE(organisation_id,event_id),
 UNIQUE(organisation_id,operation_id),
 FOREIGN KEY(organisation_id,item_id)
  REFERENCES smd_cloud_stock_projection(organisation_id,item_id)
);
CREATE TRIGGER smd_cloud_stock_inbox_immutable
 BEFORE UPDATE OR DELETE ON smd_cloud_stock_inbox
 FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();

COMMENT ON TABLE smd_cloud_stock_projection IS
 'READ-ONLY cloud command PILOT cache; never join into sellable local stock totals.';
COMMENT ON TABLE smd_cloud_stock_inbox IS
 'Immutable cloud-proven receipt/move versions; cannot be posted to inventory_items.';
COMMIT;