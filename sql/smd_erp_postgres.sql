-- SMD Jewellery ERP v0.3, private PostgreSQL schema.
-- Apply ONLY to an independent, new SMD Supabase project (NOT Bankverto).
-- It creates no anonymous REST endpoints or company data.
BEGIN;
CREATE SCHEMA IF NOT EXISTS erp;
REVOKE ALL ON SCHEMA erp FROM PUBLIC, anon, authenticated;
SET LOCAL search_path=erp,public;
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
 password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('OWNER','MANAGER','OPERATOR')), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 csrf TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parties (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL
 CHECK(kind IN ('CUSTOMER','SUPPLIER','KARIGAR','BROKER','OTHER')),
 phone TEXT, gstin TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS locations (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('VAULT','SHOWROOM','DEPARTMENT','EXTERNAL'))
);
CREATE TABLE IF NOT EXISTS items (
 id TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE, sku TEXT NOT NULL,
 description TEXT NOT NULL, kind TEXT NOT NULL
 CHECK(kind IN ('BULLION','LOOSE_METAL','JEWELLERY','DIAMOND','GEMSTONE','OTHER')),
 metal TEXT NOT NULL CHECK(metal IN ('GOLD','SILVER','PLATINUM','NONE')),
 purity TEXT NOT NULL, pieces INTEGER NOT NULL CHECK(pieces > 0),
 gross_g TEXT NOT NULL, fine_g TEXT NOT NULL, diamond_ct TEXT NOT NULL,
 location_id TEXT NOT NULL REFERENCES locations(id),
 custody TEXT NOT NULL CHECK(custody IN (
 'OWN_STOCK','JANGAD_OUT','JANGAD_IN','AT_KARIGAR','CLIENT_SAFE_CUSTODY','SOLD')),
 ownership TEXT NOT NULL CHECK(ownership IN ('OWNED','THIRD_PARTY')),
 custodian_party_id TEXT REFERENCES parties(id),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS components (
 id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id),
 type TEXT NOT NULL CHECK(type IN ('METAL','DIAMOND','GEMSTONE','OTHER')),
 description TEXT NOT NULL, metal TEXT, purity TEXT,
 gross_g TEXT NOT NULL, fine_g TEXT NOT NULL, carats TEXT NOT NULL,
 pieces INTEGER NOT NULL, shape TEXT, color TEXT, clarity TEXT,
 certificate_no TEXT
);
CREATE TABLE IF NOT EXISTS movements (
 id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES items(id),
 action TEXT NOT NULL, voucher_no TEXT NOT NULL,
 before_json TEXT, after_json TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_movements_item ON movements(item_id,created_at);
CREATE TABLE IF NOT EXISTS job_bags (
 id TEXT PRIMARY KEY, bag_no TEXT NOT NULL UNIQUE,
 item_id TEXT NOT NULL REFERENCES items(id),
 party_id TEXT NOT NULL REFERENCES parties(id),
 process TEXT NOT NULL, status TEXT NOT NULL
 CHECK(status IN ('ISSUED','RECEIVED','CANCELLED')),
 note TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT,
 origin_location_id TEXT NOT NULL REFERENCES locations(id)
);
CREATE TABLE IF NOT EXISTS audit_events (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES users(id),
 event_type TEXT NOT NULL, entity_id TEXT NOT NULL,
 detail_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_audit_events_at ON audit_events(created_at);
CREATE TABLE IF NOT EXISTS stock_counts (
 id TEXT PRIMARY KEY, location_id TEXT NOT NULL REFERENCES locations(id),
 status TEXT NOT NULL CHECK(status IN ('OPEN','CLOSED')),
 started_at TEXT NOT NULL, completed_at TEXT
);
CREATE TABLE IF NOT EXISTS stock_count_expected (
 count_id TEXT NOT NULL REFERENCES stock_counts(id),
 tag TEXT NOT NULL, PRIMARY KEY(count_id,tag)
);
CREATE TABLE IF NOT EXISTS stock_scans (
 count_id TEXT NOT NULL REFERENCES stock_counts(id),
 tag TEXT NOT NULL, scanned_at TEXT NOT NULL,
 PRIMARY KEY(count_id,tag)
);
CREATE TABLE IF NOT EXISTS diamond_profiles (
 item_id TEXT PRIMARY KEY REFERENCES items(id),
 shape TEXT NOT NULL, color TEXT NOT NULL, clarity TEXT NOT NULL,
 cut_grade TEXT NOT NULL, lab TEXT NOT NULL, certificate_no TEXT NOT NULL,
 fluorescence TEXT NOT NULL, treatment TEXT NOT NULL,
 provenance TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_diamond_cert
 ON diamond_profiles(lab, certificate_no)
 WHERE lab <> '' AND certificate_no <> '';
CREATE TABLE IF NOT EXISTS sales_orders (
 id TEXT PRIMARY KEY, order_no TEXT NOT NULL UNIQUE,
 customer_id TEXT NOT NULL REFERENCES parties(id),
 status TEXT NOT NULL CHECK(status IN ('DRAFT','CONFIRMED','CANCELLED')),
 note TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id),
 confirmed_at TEXT, cancelled_at TEXT
);
CREATE TABLE IF NOT EXISTS sales_order_lines (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES sales_orders(id),
 item_id TEXT NOT NULL REFERENCES items(id), quoted_inr TEXT NOT NULL,
 UNIQUE(order_id,item_id)
);
CREATE INDEX IF NOT EXISTS ix_order_lines_item ON sales_order_lines(item_id);
CREATE TABLE IF NOT EXISTS item_reservations (
 item_id TEXT PRIMARY KEY REFERENCES items(id),
 order_id TEXT NOT NULL REFERENCES sales_orders(id), reserved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_reservation_order ON item_reservations(order_id);
CREATE TABLE IF NOT EXISTS ledger_accounts (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
 unit TEXT NOT NULL CHECK(unit IN ('INR','GOLD_FINE_G','SILVER_FINE_G','PLATINUM_FINE_G','DIAMOND_CT')),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ledger_vouchers (
 id TEXT PRIMARY KEY, voucher_no TEXT NOT NULL UNIQUE, description TEXT NOT NULL,
 posted_at TEXT NOT NULL, posted_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS ledger_lines (
 id TEXT PRIMARY KEY, voucher_id TEXT NOT NULL REFERENCES ledger_vouchers(id),
 account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
 side TEXT NOT NULL CHECK(side IN ('DR','CR')),
 unit TEXT NOT NULL, amount TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ledger_lines_account ON ledger_lines(account_id);
CREATE TABLE IF NOT EXISTS purchase_receipts (
 id TEXT PRIMARY KEY, receipt_no TEXT NOT NULL UNIQUE,
 supplier_id TEXT NOT NULL REFERENCES parties(id),
 supplier_invoice_no TEXT NOT NULL,
 item_id TEXT NOT NULL UNIQUE REFERENCES items(id),
 net_cost_inr TEXT NOT NULL, input_tax_inr TEXT NOT NULL,
 inventory_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
 payable_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
 posted_voucher_id TEXT NOT NULL UNIQUE REFERENCES ledger_vouchers(id),
 received_at TEXT NOT NULL, received_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS sales_invoices (
 id TEXT PRIMARY KEY, invoice_no TEXT NOT NULL UNIQUE,
 order_id TEXT NOT NULL UNIQUE REFERENCES sales_orders(id),
 customer_id TEXT NOT NULL REFERENCES parties(id),
 subtotal_inr TEXT NOT NULL, output_tax_inr TEXT NOT NULL,
 cost_inr TEXT NOT NULL,
 posted_voucher_id TEXT NOT NULL UNIQUE REFERENCES ledger_vouchers(id),
 dispatched_at TEXT NOT NULL, dispatched_by TEXT NOT NULL REFERENCES users(id),
 note TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_invoice_items (
 invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
 item_id TEXT NOT NULL UNIQUE REFERENCES items(id),
 quoted_inr TEXT NOT NULL, cost_inr TEXT NOT NULL,
 PRIMARY KEY(invoice_id,item_id)
);
INSERT INTO locations(id,code,name,kind) VALUES
 ('vault-main','MAIN','Main Vault','VAULT'),
 ('karigar-external','KARIGAR-OUT','External Karigar Custody','EXTERNAL'),
 ('dispatch-external','DISPATCHED','Dispatched to Customer','EXTERNAL')
 ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION erp.deny_immutable_row_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=erp,pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'SMD ERP source documents and audit rows are immutable';
END;
$$;
DROP TRIGGER IF EXISTS immutability_guard ON erp.movements;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.movements
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.audit_events;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.audit_events
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.ledger_lines;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.ledger_lines
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.ledger_vouchers;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.ledger_vouchers
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.purchase_receipts;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.purchase_receipts
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.sales_invoices;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.sales_invoices
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.sales_invoice_items;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.sales_invoice_items
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
-- Deny all Supabase REST API roles access to the private schema.
REVOKE ALL ON ALL TABLES IN SCHEMA erp FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA erp FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA erp REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA erp REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
-- Server-only access: create a dedicated least-privilege database login separately.
COMMIT;
