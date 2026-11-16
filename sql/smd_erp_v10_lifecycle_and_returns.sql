-- OPTIONAL migration only for a separate SMD ERP PostgreSQL database.
-- Prerequisites: base schema and all previous versioned migrations through v0.9.
-- NOT applied to Supabase by this v1.0 local-desktop release.
-- This is a clean-room internal record system, not a statutory credit-note engine.
BEGIN;

-- A unique piece can legitimately be sold again after a documented return.
-- Retain (invoice_id, item_id) as the unique document-line identity.
ALTER TABLE erp.sales_invoice_items
    DROP CONSTRAINT IF EXISTS sales_invoice_items_item_id_key;
CREATE INDEX IF NOT EXISTS ix_sales_invoice_item_history
    ON erp.sales_invoice_items(item_id,invoice_id);

CREATE TABLE IF NOT EXISTS erp.sales_returns (
 id TEXT PRIMARY KEY,
 return_no TEXT NOT NULL UNIQUE,
 invoice_id TEXT NOT NULL REFERENCES erp.sales_invoices(id),
 location_id TEXT NOT NULL REFERENCES erp.locations(id),
 subtotal_inr TEXT NOT NULL,
 cost_inr TEXT NOT NULL,
 posted_voucher_id TEXT NOT NULL UNIQUE REFERENCES erp.ledger_vouchers(id),
 created_by TEXT NOT NULL REFERENCES erp.users(id),
 created_at TEXT NOT NULL,
 note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sales_returns_invoice
 ON erp.sales_returns(invoice_id,created_at);
CREATE TABLE IF NOT EXISTS erp.sales_return_lines (
 id TEXT PRIMARY KEY,
 return_id TEXT NOT NULL REFERENCES erp.sales_returns(id),
 invoice_id TEXT NOT NULL REFERENCES erp.sales_invoices(id),
 item_id TEXT NOT NULL REFERENCES erp.items(id),
 quoted_inr TEXT NOT NULL,
 cost_inr TEXT NOT NULL,
 UNIQUE(invoice_id,item_id),
 UNIQUE(return_id,item_id)
);
CREATE INDEX IF NOT EXISTS ix_sales_return_item_history
 ON erp.sales_return_lines(item_id,invoice_id);
DROP TRIGGER IF EXISTS immutability_guard ON erp.sales_returns;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.sales_returns
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.sales_return_lines;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.sales_return_lines
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
REVOKE ALL ON erp.sales_returns,erp.sales_return_lines
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
