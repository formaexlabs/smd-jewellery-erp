-- Stage 5: measured production vouchers and independently released finished goods.
-- Apply after 001-004 in a disposable development database.
-- This is not a migration for legacy or currently operating ERP deployments.
BEGIN;

-- In-process finished jewellery must not appear as available stock before QC.
ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_status_check;
ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_status_check
  CHECK(status IN ('AVAILABLE','VOIDED','QC_HOLD'));
ALTER TABLE inventory_events DROP CONSTRAINT IF EXISTS inventory_events_type_check;
ALTER TABLE inventory_events ADD CONSTRAINT inventory_events_type_check
  CHECK(type IN ('RECEIVED','RELOCATED','VOIDED','PRODUCED','QC_RELEASED'));

-- Scrap from manufacturing is physically present but must not become bullion
-- available for reuse until a distinct assay/recovery posting is designed.
CREATE TABLE manufacturing_scrap (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  scrap_code varchar(64) NOT NULL CHECK(scrap_code ~ '^[A-Z0-9][A-Z0-9._/-]+$'),
  metal varchar(10) NOT NULL CHECK(metal IN ('GOLD','SILVER','PLATINUM')),
  source_purity_permille numeric(5,1) NOT NULL CHECK(source_purity_permille > 0 AND source_purity_permille <= 1000),
  weight_g numeric(18,3) NOT NULL CHECK(weight_g > 0),
  location varchar(120) NOT NULL CHECK(length(trim(location)) >= 2),
  status text NOT NULL DEFAULT 'QUARANTINED' CHECK(status='QUARANTINED'),
  source_voucher_id uuid NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,scrap_code),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,recorded_by) REFERENCES memberships(organisation_id,user_id)
);

CREATE TABLE karigar_production_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  job_id uuid NOT NULL,
  issue_id uuid NOT NULL,
  output_item_id uuid NOT NULL,
  scrap_id uuid,
  operation_id uuid NOT NULL,
  consumed_weight_g numeric(18,3) NOT NULL CHECK(consumed_weight_g > 0),
  finished_net_weight_g numeric(18,3) NOT NULL CHECK(finished_net_weight_g > 0),
  scrap_weight_g numeric(18,3) NOT NULL DEFAULT 0 CHECK(scrap_weight_g >= 0),
  loss_weight_g numeric(18,3) NOT NULL DEFAULT 0 CHECK(loss_weight_g >= 0),
  loss_approved_by uuid REFERENCES users(id),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 12),
  posted_by uuid NOT NULL REFERENCES users(id),
  posted_at timestamptz NOT NULL DEFAULT now(),
  CHECK(consumed_weight_g = finished_net_weight_g + scrap_weight_g + loss_weight_g),
  CHECK((scrap_id IS NULL) = (scrap_weight_g = 0)),
  CHECK((loss_approved_by IS NULL) = (loss_weight_g = 0)),
  UNIQUE(organisation_id,output_item_id),
  UNIQUE(organisation_id,operation_id),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,job_id) REFERENCES karigar_jobs(organisation_id,id),
  FOREIGN KEY(organisation_id,issue_id) REFERENCES karigar_issues(organisation_id,id),
  FOREIGN KEY(organisation_id,output_item_id) REFERENCES inventory_items(organisation_id,id),
  FOREIGN KEY(organisation_id,scrap_id) REFERENCES manufacturing_scrap(organisation_id,id),
  FOREIGN KEY(organisation_id,posted_by) REFERENCES memberships(organisation_id,user_id),
  FOREIGN KEY(organisation_id,loss_approved_by) REFERENCES memberships(organisation_id,user_id)
);
-- Enforce source issue and intended job belong together, even for direct SQL writes.
ALTER TABLE karigar_issues ADD CONSTRAINT karigar_issue_job_reference
  UNIQUE(organisation_id,id,job_id);
ALTER TABLE karigar_production_vouchers
  ADD CONSTRAINT production_issue_job_fk
  FOREIGN KEY(organisation_id,issue_id,job_id)
  REFERENCES karigar_issues(organisation_id,id,job_id);
ALTER TABLE karigar_production_vouchers
  ADD CONSTRAINT production_output_reference UNIQUE(organisation_id,id,output_item_id);
ALTER TABLE karigar_production_vouchers
  ADD CONSTRAINT production_scrap_reference UNIQUE(organisation_id,id,scrap_id);
CREATE INDEX production_issue_idx ON karigar_production_vouchers(organisation_id,issue_id,posted_at DESC,id DESC);
CREATE INDEX production_job_idx ON karigar_production_vouchers(organisation_id,job_id,posted_at DESC,id DESC);

-- An immutable scrap receipt is created before its voucher; this deferrable
-- FK resolves at transaction COMMIT. No history row is modified afterward.
ALTER TABLE manufacturing_scrap
  ADD CONSTRAINT manufacturing_scrap_source_fk
    FOREIGN KEY(organisation_id,source_voucher_id,id)
    REFERENCES karigar_production_vouchers(organisation_id,id,scrap_id)
    DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX manufacturing_scrap_voucher_unique
  ON manufacturing_scrap(organisation_id,source_voucher_id) WHERE source_voucher_id IS NOT NULL;

CREATE TABLE manufacturing_qc_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  voucher_id uuid NOT NULL,
  output_item_id uuid NOT NULL,
  action text NOT NULL CHECK(action='RELEASED'),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 12),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,voucher_id),
  FOREIGN KEY(organisation_id,voucher_id,output_item_id)
    REFERENCES karigar_production_vouchers(organisation_id,id,output_item_id),
  FOREIGN KEY(organisation_id,output_item_id) REFERENCES inventory_items(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE TRIGGER manufacturing_scrap_immutable
  BEFORE UPDATE OR DELETE ON manufacturing_scrap
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER karigar_production_vouchers_immutable
  BEFORE UPDATE OR DELETE ON karigar_production_vouchers
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER manufacturing_qc_events_immutable
  BEFORE UPDATE OR DELETE ON manufacturing_qc_events
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();

COMMIT;
