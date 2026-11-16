-- Optional PostgreSQL parity schema for SMD v0.9 desktop operational modules.
-- NOT deployed: the desktop application uses SQLite in its private application-data dir.
-- Apply only to a DEDICATED SMD database after testing migrations and backups.
-- Existing erp.users, items, parties, ledger_accounts, vouchers, counts must already exist.
BEGIN;
CREATE TABLE IF NOT EXISTS erp.production_orders (
 id TEXT PRIMARY KEY,order_no TEXT NOT NULL UNIQUE,item_id TEXT NOT NULL REFERENCES erp.items(id),
 status TEXT NOT NULL CHECK(status IN ('OPEN','COMPLETED')),
 planned_steps INTEGER NOT NULL CHECK(planned_steps BETWEEN 2 AND 12),
 created_by TEXT NOT NULL REFERENCES erp.users(id),created_at TEXT NOT NULL,
 completed_at TEXT,note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_production_item ON erp.production_orders(item_id)
 WHERE status='OPEN';
CREATE TABLE IF NOT EXISTS erp.production_stages (
 id TEXT PRIMARY KEY,production_order_id TEXT NOT NULL REFERENCES erp.production_orders(id),
 step_number INTEGER NOT NULL CHECK(step_number>0),stage_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','ACTIVE','COMPLETED')),
 input_g TEXT NOT NULL DEFAULT '0',output_g TEXT NOT NULL DEFAULT '0',
 recovered_g TEXT NOT NULL DEFAULT '0',process_loss_g TEXT NOT NULL DEFAULT '0',
 labour_inr TEXT NOT NULL DEFAULT '0',operator_note TEXT NOT NULL DEFAULT '',
 completed_at TEXT,completed_by TEXT REFERENCES erp.users(id),
 UNIQUE(production_order_id,step_number)
);
CREATE INDEX IF NOT EXISTS ix_production_stages_order
 ON erp.production_stages(production_order_id,step_number);
CREATE TABLE IF NOT EXISTS erp.stock_variance_cases (
 id TEXT PRIMARY KEY,count_id TEXT NOT NULL REFERENCES erp.stock_counts(id),
 tag TEXT NOT NULL,variance_kind TEXT NOT NULL CHECK(variance_kind IN ('MISSING','UNEXPECTED')),
 status TEXT NOT NULL CHECK(status IN ('OPEN','INVESTIGATING','RESOLVED_NO_ADJUSTMENT','ESCALATED')),
 resolution_note TEXT NOT NULL DEFAULT '',reviewed_by TEXT REFERENCES erp.users(id),
 reviewed_at TEXT,created_at TEXT NOT NULL,UNIQUE(count_id,tag,variance_kind)
);
CREATE INDEX IF NOT EXISTS ix_variances_status ON erp.stock_variance_cases(status,count_id);
CREATE TABLE IF NOT EXISTS erp.stock_variance_events (
 id TEXT PRIMARY KEY,case_id TEXT NOT NULL REFERENCES erp.stock_variance_cases(id),
 status TEXT NOT NULL,note TEXT NOT NULL,
 reviewer_id TEXT NOT NULL REFERENCES erp.users(id),created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS erp.purchase_batch_headers (
 id TEXT PRIMARY KEY,batch_no TEXT NOT NULL UNIQUE,
 supplier_id TEXT NOT NULL REFERENCES erp.parties(id),supplier_invoice_no TEXT NOT NULL,
 total_tags INTEGER NOT NULL CHECK(total_tags BETWEEN 1 AND 100),
 total_cost_inr TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES erp.users(id),created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS erp.purchase_batch_lines (
 batch_id TEXT NOT NULL REFERENCES erp.purchase_batch_headers(id),
 receipt_id TEXT NOT NULL UNIQUE REFERENCES erp.purchase_receipts(id),
 item_id TEXT NOT NULL UNIQUE REFERENCES erp.items(id),line_number INTEGER NOT NULL,
 PRIMARY KEY(batch_id,line_number)
);
CREATE TABLE IF NOT EXISTS erp.party_cash_settlements (
 id TEXT PRIMARY KEY,reference_no TEXT NOT NULL UNIQUE,
 party_id TEXT NOT NULL REFERENCES erp.parties(id),
 direction TEXT NOT NULL CHECK(direction IN ('RECEIVED','PAID')),
 amount_inr TEXT NOT NULL,bank_account_id TEXT NOT NULL REFERENCES erp.ledger_accounts(id),
 party_account_id TEXT NOT NULL REFERENCES erp.ledger_accounts(id),
 voucher_id TEXT NOT NULL UNIQUE REFERENCES erp.ledger_vouchers(id),
 note TEXT NOT NULL,entered_by TEXT NOT NULL REFERENCES erp.users(id),entered_at TEXT NOT NULL
);
CREATE OR REPLACE FUNCTION erp.v09_protect_operational_history()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=erp,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   RAISE EXCEPTION 'Operational document history is immutable';
 END IF;
 IF TG_TABLE_NAME='production_orders' THEN
   IF ROW(NEW.id,NEW.order_no,NEW.item_id,NEW.planned_steps,NEW.created_by,NEW.created_at,NEW.note)
      IS DISTINCT FROM ROW(OLD.id,OLD.order_no,OLD.item_id,OLD.planned_steps,OLD.created_by,OLD.created_at,OLD.note)
      OR OLD.status <> 'OPEN' OR NEW.status <> 'COMPLETED' THEN
     RAISE EXCEPTION 'Production order identity or finalized status is immutable';
   END IF;
 ELSIF TG_TABLE_NAME='production_stages' THEN
   IF OLD.status = 'COMPLETED' THEN
     RAISE EXCEPTION 'Completed production evidence is immutable';
   END IF;
 ELSIF TG_TABLE_NAME='stock_variance_cases' THEN
   IF ROW(NEW.id,NEW.count_id,NEW.tag,NEW.variance_kind,NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id,OLD.count_id,OLD.tag,OLD.variance_kind,OLD.created_at)
      OR OLD.status IN ('RESOLVED_NO_ADJUSTMENT','ESCALATED') THEN
     RAISE EXCEPTION 'Stock variance source and final review are immutable';
   END IF;
 ELSE
   RAISE EXCEPTION 'Posted operational history is immutable';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS v09_protect_history ON erp.production_orders;
CREATE TRIGGER v09_protect_history BEFORE UPDATE OR DELETE ON erp.production_orders
 FOR EACH ROW EXECUTE FUNCTION erp.v09_protect_operational_history();
DROP TRIGGER IF EXISTS v09_protect_history ON erp.production_stages;
CREATE TRIGGER v09_protect_history BEFORE UPDATE OR DELETE ON erp.production_stages
 FOR EACH ROW EXECUTE FUNCTION erp.v09_protect_operational_history();
DROP TRIGGER IF EXISTS v09_protect_history ON erp.stock_variance_cases;
CREATE TRIGGER v09_protect_history BEFORE UPDATE OR DELETE ON erp.stock_variance_cases
 FOR EACH ROW EXECUTE FUNCTION erp.v09_protect_operational_history();
DO $$ DECLARE tab TEXT; BEGIN
 FOREACH tab IN ARRAY ARRAY['stock_variance_events','purchase_batch_headers',
                          'purchase_batch_lines','party_cash_settlements'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS v09_protect_history ON erp.%I',tab);
  EXECUTE format('CREATE TRIGGER v09_protect_history BEFORE UPDATE OR DELETE ON erp.%I
    FOR EACH ROW EXECUTE FUNCTION erp.v09_protect_operational_history()',tab);
 END LOOP;
END $$;
REVOKE ALL ON erp.production_orders,erp.production_stages,erp.stock_variance_cases,
 erp.stock_variance_events,erp.purchase_batch_headers,erp.purchase_batch_lines,
 erp.party_cash_settlements FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION erp.v09_protect_operational_history() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
