"""SQLite persistence for the independent, local-only SMD ERP starter.

Every business mutation must run inside a BEGIN IMMEDIATE transaction.
Stock history and audit events are append-only even to direct SQL UPDATE/DELETE.
"""
from __future__ import annotations
import os
import sqlite3
from pathlib import Path

DB_PATH = os.environ.get("SMD_DB_PATH", str(Path(__file__).with_name("smd_data.sqlite3")))

SCHEMA = """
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
CREATE TRIGGER IF NOT EXISTS no_modify_movements BEFORE UPDATE ON movements
BEGIN SELECT RAISE(ABORT, 'stock movements are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_movements BEFORE DELETE ON movements
BEGIN SELECT RAISE(ABORT, 'stock movements are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_modify_audit BEFORE UPDATE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_audit BEFORE DELETE ON audit_events
BEGIN SELECT RAISE(ABORT, 'audit events are immutable'); END;
"""


def connect() -> sqlite3.Connection:
    from postgres_adapter import enabled, connect as pg_connect
    if enabled():
        return pg_connect()
    db = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA busy_timeout=10000")
    return db


def init_db():
    from postgres_adapter import enabled
    if enabled():
        # PostgreSQL schema must be initialized separately from SQL migration.
        with connect() as conn:
            row=conn.execute("SELECT to_regclass('erp.sales_invoices') IS NOT NULL AS ready").fetchone()
            if not row or not row['ready']:
                raise RuntimeError('Apply sql/smd_erp_postgres.sql to a dedicated SMD database')
        return
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.executescript(SCHEMA)
        db.execute("INSERT OR IGNORE INTO locations(id, code, name, kind) VALUES(?,?,?,?)", ("vault-main", "MAIN", "Main Vault", "VAULT"))
        db.execute("INSERT OR IGNORE INTO locations(id, code, name, kind) VALUES(?,?,?,?)", ("karigar-external", "KARIGAR-OUT", "External Karigar Custody", "EXTERNAL"))
        db.execute("INSERT OR IGNORE INTO locations(id, code, name, kind) VALUES(?,?,?,?)", ("dispatch-external", "DISPATCHED", "Dispatched to Customer", "EXTERNAL"))
        db.execute("INSERT OR IGNORE INTO locations(id, code, name, kind) VALUES(?,?,?,?)", ("party-external", "PARTY-OUT", "Party Jangad / Approval Custody", "EXTERNAL"))

# Schema extension v0.2. Every table is additive so existing v0.1 installations
# upgrade without rewriting, deleting, or migrating their stock events.
EXTENSION_SCHEMA = """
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
CREATE TRIGGER IF NOT EXISTS no_ledger_lines_update BEFORE UPDATE ON ledger_lines
 BEGIN SELECT RAISE(ABORT,'ledger lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_ledger_lines_delete BEFORE DELETE ON ledger_lines
 BEGIN SELECT RAISE(ABORT,'ledger lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_ledger_vouchers_update BEFORE UPDATE ON ledger_vouchers
 BEGIN SELECT RAISE(ABORT,'posted vouchers are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_ledger_vouchers_delete BEFORE DELETE ON ledger_vouchers
 BEGIN SELECT RAISE(ABORT,'posted vouchers are immutable'); END;
"""

_orig_init_db = init_db

def init_db():
    from postgres_adapter import enabled
    _orig_init_db()
    if enabled():
        return
    with connect() as db:
        db.executescript(EXTENSION_SCHEMA)

# v0.3 invoice and purchase source documents: append-only posting documents.
SALES_EXTENSION_SCHEMA = """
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
CREATE TRIGGER IF NOT EXISTS no_purchase_receipts_update BEFORE UPDATE ON purchase_receipts
 BEGIN SELECT RAISE(ABORT,'purchase receipts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_purchase_receipts_delete BEFORE DELETE ON purchase_receipts
 BEGIN SELECT RAISE(ABORT,'purchase receipts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_sales_invoices_update BEFORE UPDATE ON sales_invoices
 BEGIN SELECT RAISE(ABORT,'sales invoices are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_sales_invoices_delete BEFORE DELETE ON sales_invoices
 BEGIN SELECT RAISE(ABORT,'sales invoices are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_sales_invoice_items_update BEFORE UPDATE ON sales_invoice_items
 BEGIN SELECT RAISE(ABORT,'sales invoice lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_sales_invoice_items_delete BEFORE DELETE ON sales_invoice_items
 BEGIN SELECT RAISE(ABORT,'sales invoice lines are immutable'); END;
"""

_prev_init_db = init_db

def init_db():
    from postgres_adapter import enabled
    _prev_init_db()
    if enabled():
        return
    with connect() as db:
        db.executescript(SALES_EXTENSION_SCHEMA)

# v0.5: unique jewellery-piece details, plus metadata for authenticated private images.
MEDIA_SCHEMA = """
CREATE TRIGGER IF NOT EXISTS one_jewellery_piece_insert BEFORE INSERT ON items
WHEN NEW.kind='JEWELLERY' AND NEW.pieces<>1
BEGIN SELECT RAISE(ABORT, 'finished jewellery requires exactly one piece per tag'); END;
CREATE TRIGGER IF NOT EXISTS one_jewellery_piece_update BEFORE UPDATE OF kind,pieces ON items
WHEN NEW.kind='JEWELLERY' AND NEW.pieces<>1
BEGIN SELECT RAISE(ABORT, 'finished jewellery requires exactly one piece per tag'); END;
CREATE TABLE IF NOT EXISTS item_details (
 item_id TEXT PRIMARY KEY REFERENCES items(id),
 jewellery_type TEXT NOT NULL DEFAULT '',
 design_code TEXT NOT NULL DEFAULT '',
 collection_name TEXT NOT NULL DEFAULT '',
 size_label TEXT NOT NULL DEFAULT '',
 size_system TEXT NOT NULL DEFAULT '',
 hallmark_huid TEXT NOT NULL DEFAULT '',
 finish TEXT NOT NULL DEFAULT '',
 refinery_brand TEXT NOT NULL DEFAULT '',
 refinery_serial TEXT NOT NULL DEFAULT '',
 making_charge_inr TEXT NOT NULL DEFAULT '0',
 remarks TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_item_details_design ON item_details(design_code);
CREATE INDEX IF NOT EXISTS ix_item_details_type ON item_details(jewellery_type);
CREATE TABLE IF NOT EXISTS item_images (
 id TEXT PRIMARY KEY,
 item_id TEXT NOT NULL REFERENCES items(id),
 storage_key TEXT NOT NULL UNIQUE,
 filename TEXT NOT NULL,
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg')),
 size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
 sha256 TEXT NOT NULL,
 uploaded_by TEXT NOT NULL REFERENCES users(id),
 uploaded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_item_images_item ON item_images(item_id,uploaded_at);
CREATE TRIGGER IF NOT EXISTS no_item_images_update BEFORE UPDATE ON item_images
 BEGIN SELECT RAISE(ABORT, 'image records are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_item_images_delete BEFORE DELETE ON item_images
 BEGIN SELECT RAISE(ABORT, 'image records are immutable'); END;
"""
_prev_init_db_media = init_db

def init_db():
    from postgres_adapter import enabled
    _prev_init_db_media()
    if enabled():
        return
    with connect() as db:
        db.executescript(MEDIA_SCHEMA)

# v0.6: optional, multi-dimensional classification (item identity remains unique).
TAXONOMY_SCHEMA = """
CREATE TABLE IF NOT EXISTS item_classifications (
 item_id TEXT PRIMARY KEY REFERENCES items(id),
 metal_form TEXT NOT NULL DEFAULT '', metal_colour TEXT NOT NULL DEFAULT '',
 jewellery_style TEXT NOT NULL DEFAULT '', setting_style TEXT NOT NULL DEFAULT '',
 work_stage TEXT NOT NULL DEFAULT '', stone_origin TEXT NOT NULL DEFAULT '',
 stone_shape TEXT NOT NULL DEFAULT '', stone_cut TEXT NOT NULL DEFAULT '',
 stone_treatment TEXT NOT NULL DEFAULT '', stone_lab TEXT NOT NULL DEFAULT '',
 stone_colour TEXT NOT NULL DEFAULT '', stone_clarity TEXT NOT NULL DEFAULT '',
 stone_certificate TEXT NOT NULL DEFAULT '', fineness_ppt INTEGER,
 purity_grade TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_class_metal_form ON item_classifications(metal_form);
CREATE INDEX IF NOT EXISTS ix_class_stone_shape ON item_classifications(stone_shape);
CREATE INDEX IF NOT EXISTS ix_class_stone_colour ON item_classifications(stone_colour);
CREATE INDEX IF NOT EXISTS ix_class_fineness ON item_classifications(fineness_ppt);
"""
_prev_init_db_taxonomy=init_db

def init_db():
    from postgres_adapter import enabled
    _prev_init_db_taxonomy()
    if enabled():
        return
    with connect() as db:
        db.executescript(TAXONOMY_SCHEMA)


# v0.7: Party-wise Jangad / approval stock: one row per unique physical tag.
# Documents and events are immutable; active line status is maintained only by
# controlled return/transfer operations in the same DB transaction.
PARTY_CUSTODY_SCHEMA = """
CREATE TABLE IF NOT EXISTS party_custody_documents (
 id TEXT PRIMARY KEY, voucher_no TEXT NOT NULL UNIQUE,
 action TEXT NOT NULL CHECK(action IN ('ISSUE','RETURN','TRANSFER')),
 from_party_id TEXT REFERENCES parties(id),
 to_party_id TEXT REFERENCES parties(id),
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS party_custody_lines (
 id TEXT PRIMARY KEY,
 document_id TEXT NOT NULL REFERENCES party_custody_documents(id),
 item_id TEXT NOT NULL REFERENCES items(id),
 source_line_id TEXT REFERENCES party_custody_lines(id),
 origin_location_id TEXT NOT NULL REFERENCES locations(id),
 tag_snapshot TEXT NOT NULL,
 gross_g_snapshot TEXT NOT NULL, fine_g_snapshot TEXT NOT NULL,
 diamond_ct_snapshot TEXT NOT NULL, pieces_snapshot INTEGER NOT NULL CHECK(pieces_snapshot=1),
 status TEXT NOT NULL CHECK(status IN ('OUTSTANDING','RETURNED','TRANSFERRED')),
 changed_at TEXT NOT NULL,
 UNIQUE(document_id,item_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_party_tag_outstanding ON party_custody_lines(item_id)
 WHERE status='OUTSTANDING';
CREATE INDEX IF NOT EXISTS ix_party_line_document ON party_custody_lines(document_id,status);
CREATE TABLE IF NOT EXISTS party_custody_events (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES party_custody_documents(id),
 line_id TEXT NOT NULL REFERENCES party_custody_lines(id),
 action TEXT NOT NULL CHECK(action IN ('ISSUED','RETURNED','TRANSFERRED')),
 actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
 UNIQUE(document_id,line_id,action)
);
CREATE INDEX IF NOT EXISTS ix_party_event_line ON party_custody_events(line_id,created_at);
-- Additive, per-tag custody purpose. Old issue/transfer lines remain unchanged
-- and show an unclassified legacy purpose rather than receiving fabricated data.
CREATE TABLE IF NOT EXISTS party_custody_line_terms (
  line_id TEXT PRIMARY KEY REFERENCES party_custody_lines(id),
  purpose TEXT NOT NULL CHECK(purpose IN ('JANGAD','EXHIBITION','EVENT','SAMPLE','APPROVAL','OTHER')),
  expected_return_date TEXT,
  charge_inr TEXT NOT NULL DEFAULT '0' CHECK(charge_inr='0'),
  returnable INTEGER NOT NULL DEFAULT 1 CHECK(returnable=1)
);
CREATE TRIGGER IF NOT EXISTS no_party_terms_update BEFORE UPDATE ON party_custody_line_terms
  BEGIN SELECT RAISE(ABORT,'issue purpose and zero-charge terms are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_party_terms_delete BEFORE DELETE ON party_custody_line_terms
  BEGIN SELECT RAISE(ABORT,'issue purpose and zero-charge terms cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_party_docs_update BEFORE UPDATE ON party_custody_documents
 BEGIN SELECT RAISE(ABORT,'party custody documents are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_party_docs_delete BEFORE DELETE ON party_custody_documents
 BEGIN SELECT RAISE(ABORT,'party custody documents are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_party_events_update BEFORE UPDATE ON party_custody_events
 BEGIN SELECT RAISE(ABORT,'party custody events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_party_events_delete BEFORE DELETE ON party_custody_events
 BEGIN SELECT RAISE(ABORT,'party custody events are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_party_line_delete BEFORE DELETE ON party_custody_lines
 BEGIN SELECT RAISE(ABORT,'party custody issue lines cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_party_line_rewrite BEFORE UPDATE ON party_custody_lines
 WHEN NEW.id<>OLD.id OR NEW.document_id<>OLD.document_id OR NEW.item_id<>OLD.item_id
 OR IFNULL(NEW.source_line_id,'')<>IFNULL(OLD.source_line_id,'')
 OR NEW.origin_location_id<>OLD.origin_location_id OR NEW.tag_snapshot<>OLD.tag_snapshot
 OR NEW.gross_g_snapshot<>OLD.gross_g_snapshot OR NEW.fine_g_snapshot<>OLD.fine_g_snapshot
 OR NEW.diamond_ct_snapshot<>OLD.diamond_ct_snapshot OR NEW.pieces_snapshot<>OLD.pieces_snapshot
 OR NOT (OLD.status='OUTSTANDING' AND NEW.status IN ('RETURNED','TRANSFERRED'))
 BEGIN SELECT RAISE(ABORT,'party custody identity and history cannot be rewritten'); END;
"""
_prev_init_db_party_custody = init_db

def init_db():
    from postgres_adapter import enabled
    _prev_init_db_party_custody()
    if enabled():
        return
    with connect() as db:
        db.executescript(PARTY_CUSTODY_SCHEMA)

# v0.8: immutable observations from operator-confirmed digital-scale readings.
# This is evidence only: measured values cannot overwrite booked item weights.
HARDWARE_SCHEMA = """
CREATE TABLE IF NOT EXISTS scale_weighings (
 id TEXT PRIMARY KEY,
 item_id TEXT NOT NULL REFERENCES items(id),
 tag_snapshot TEXT NOT NULL,
 raw_frame TEXT NOT NULL,
 measured_g TEXT NOT NULL,
 recorded_g TEXT NOT NULL,
 difference_g TEXT NOT NULL,
 tolerance_g TEXT NOT NULL,
 stability TEXT NOT NULL CHECK(stability IN ('STABLE','UNSTABLE','UNVERIFIED')),
 assessment TEXT NOT NULL CHECK(assessment IN ('MATCH','MISMATCH')),
 device_label TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id),
 captured_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_scale_weighings_item ON scale_weighings(item_id,captured_at);
CREATE TRIGGER IF NOT EXISTS no_modify_scale_weighings BEFORE UPDATE ON scale_weighings
 BEGIN SELECT RAISE(ABORT,'scale evidence is immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_scale_weighings BEFORE DELETE ON scale_weighings
 BEGIN SELECT RAISE(ABORT,'scale evidence is immutable'); END;
"""
_prev_init_db_hardware = init_db

def init_db():
    from postgres_adapter import enabled
    _prev_init_db_hardware()
    if enabled():
        return
    with connect() as db:
        db.executescript(HARDWARE_SCHEMA)

# v0.9 local-desktop operational depth: production route, frozen stock variance cases,
# and party cash settlement records. No remote services required.
OPERATIONS_V09_SCHEMA = """
CREATE TABLE IF NOT EXISTS production_orders (
 id TEXT PRIMARY KEY, order_no TEXT NOT NULL UNIQUE,
 item_id TEXT NOT NULL REFERENCES items(id),
 status TEXT NOT NULL CHECK(status IN ('OPEN','COMPLETED')),
 planned_steps INTEGER NOT NULL CHECK(planned_steps BETWEEN 2 AND 12),
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL, completed_at TEXT, note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_production_item
 ON production_orders(item_id) WHERE status='OPEN';
CREATE TRIGGER IF NOT EXISTS no_delete_production_orders BEFORE DELETE ON production_orders
 BEGIN SELECT RAISE(ABORT,'production orders cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_rewrite_production_identity BEFORE UPDATE ON production_orders
 WHEN NEW.id<>OLD.id OR NEW.order_no<>OLD.order_no OR NEW.item_id<>OLD.item_id
  OR NEW.planned_steps<>OLD.planned_steps OR NEW.created_by<>OLD.created_by
  OR NEW.created_at<>OLD.created_at OR NEW.note<>OLD.note
  OR OLD.status='COMPLETED' OR NEW.status<>'COMPLETED'
 BEGIN SELECT RAISE(ABORT,'production source document identity is immutable'); END;
CREATE TABLE IF NOT EXISTS production_stages (
 id TEXT PRIMARY KEY, production_order_id TEXT NOT NULL REFERENCES production_orders(id),
 step_number INTEGER NOT NULL CHECK(step_number > 0), stage_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','ACTIVE','COMPLETED')),
 input_g TEXT NOT NULL DEFAULT '0', output_g TEXT NOT NULL DEFAULT '0',
 recovered_g TEXT NOT NULL DEFAULT '0', process_loss_g TEXT NOT NULL DEFAULT '0',
 labour_inr TEXT NOT NULL DEFAULT '0', operator_note TEXT NOT NULL DEFAULT '',
 completed_at TEXT, completed_by TEXT REFERENCES users(id),
 UNIQUE(production_order_id,step_number)
);
CREATE INDEX IF NOT EXISTS ix_production_stages_order ON production_stages(production_order_id,step_number);
CREATE TRIGGER IF NOT EXISTS no_delete_production_stages BEFORE DELETE ON production_stages
 BEGIN SELECT RAISE(ABORT,'production stage history cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_rewrite_completed_production_stage BEFORE UPDATE ON production_stages
 WHEN OLD.status='COMPLETED'
 BEGIN SELECT RAISE(ABORT,'completed production stage cannot be rewritten'); END;
CREATE TABLE IF NOT EXISTS stock_variance_cases (
 id TEXT PRIMARY KEY, count_id TEXT NOT NULL REFERENCES stock_counts(id),
 tag TEXT NOT NULL, variance_kind TEXT NOT NULL CHECK(variance_kind IN ('MISSING','UNEXPECTED')),
 status TEXT NOT NULL CHECK(status IN ('OPEN','INVESTIGATING','RESOLVED_NO_ADJUSTMENT','ESCALATED')),
 resolution_note TEXT NOT NULL DEFAULT '', reviewed_by TEXT REFERENCES users(id),
 reviewed_at TEXT, created_at TEXT NOT NULL, UNIQUE(count_id,tag,variance_kind)
);
CREATE TRIGGER IF NOT EXISTS no_rewrite_variance_identity BEFORE UPDATE ON stock_variance_cases
 WHEN NEW.id<>OLD.id OR NEW.count_id<>OLD.count_id OR NEW.tag<>OLD.tag
  OR NEW.variance_kind<>OLD.variance_kind OR NEW.created_at<>OLD.created_at
 BEGIN SELECT RAISE(ABORT,'stock discrepancy source identity is immutable'); END;
CREATE INDEX IF NOT EXISTS ix_variances_status ON stock_variance_cases(status,count_id);
CREATE TRIGGER IF NOT EXISTS no_delete_stock_variance_cases BEFORE DELETE ON stock_variance_cases
 BEGIN SELECT RAISE(ABORT,'stock discrepancy cases cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_rewrite_decided_variance BEFORE UPDATE ON stock_variance_cases
 WHEN OLD.status IN ('RESOLVED_NO_ADJUSTMENT','ESCALATED')
 BEGIN SELECT RAISE(ABORT,'reviewed discrepancy cannot be rewritten'); END;
CREATE TABLE IF NOT EXISTS stock_variance_events (
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES stock_variance_cases(id),
 status TEXT NOT NULL, note TEXT NOT NULL, reviewer_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS no_edit_stock_variance_events BEFORE UPDATE ON stock_variance_events
 BEGIN SELECT RAISE(ABORT,'variance review history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_stock_variance_events BEFORE DELETE ON stock_variance_events
 BEGIN SELECT RAISE(ABORT,'variance review history is immutable'); END;
CREATE TABLE IF NOT EXISTS purchase_batch_headers (
 id TEXT PRIMARY KEY, batch_no TEXT NOT NULL UNIQUE,
 supplier_id TEXT NOT NULL REFERENCES parties(id), supplier_invoice_no TEXT NOT NULL,
 total_tags INTEGER NOT NULL CHECK(total_tags BETWEEN 1 AND 100),
 total_cost_inr TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS purchase_batch_lines (
 batch_id TEXT NOT NULL REFERENCES purchase_batch_headers(id),
 receipt_id TEXT NOT NULL UNIQUE REFERENCES purchase_receipts(id),
 item_id TEXT NOT NULL UNIQUE REFERENCES items(id), line_number INTEGER NOT NULL,
 PRIMARY KEY(batch_id,line_number)
);
CREATE TRIGGER IF NOT EXISTS no_edit_purchase_batches BEFORE UPDATE ON purchase_batch_headers
 BEGIN SELECT RAISE(ABORT,'purchase batches cannot be rewritten'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_purchase_batches BEFORE DELETE ON purchase_batch_headers
 BEGIN SELECT RAISE(ABORT,'purchase batches cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_edit_purchase_batch_lines BEFORE UPDATE ON purchase_batch_lines
 BEGIN SELECT RAISE(ABORT,'purchase batch lines are immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_purchase_batch_lines BEFORE DELETE ON purchase_batch_lines
 BEGIN SELECT RAISE(ABORT,'purchase batch lines are immutable'); END;
CREATE TABLE IF NOT EXISTS party_cash_settlements (
 id TEXT PRIMARY KEY, reference_no TEXT NOT NULL UNIQUE,
 party_id TEXT NOT NULL REFERENCES parties(id),
 direction TEXT NOT NULL CHECK(direction IN ('RECEIVED','PAID')),
 amount_inr TEXT NOT NULL, bank_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
 party_account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
 voucher_id TEXT NOT NULL UNIQUE REFERENCES ledger_vouchers(id),
 note TEXT NOT NULL, entered_by TEXT NOT NULL REFERENCES users(id), entered_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS no_edit_cash_settlements BEFORE UPDATE ON party_cash_settlements
 BEGIN SELECT RAISE(ABORT,'cash settlement is immutable'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_cash_settlements BEFORE DELETE ON party_cash_settlements
 BEGIN SELECT RAISE(ABORT,'cash settlement is immutable'); END;
"""
_previous_init_db_v09 = init_db

def init_db():
    from postgres_adapter import enabled
    _previous_init_db_v09()
    if enabled():
        return
    with connect() as db:
        db.executescript(OPERATIONS_V09_SCHEMA)


# v1.0 append-only credit notes and tagged physical sale returns.
LIFECYCLE_V10_SCHEMA = """
CREATE TABLE IF NOT EXISTS sales_returns (
 id TEXT PRIMARY KEY, return_no TEXT NOT NULL UNIQUE,
 invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
 location_id TEXT NOT NULL REFERENCES locations(id),
 subtotal_inr TEXT NOT NULL, cost_inr TEXT NOT NULL,
 posted_voucher_id TEXT NOT NULL UNIQUE REFERENCES ledger_vouchers(id),
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, note TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_return_lines (
 id TEXT PRIMARY KEY, return_id TEXT NOT NULL REFERENCES sales_returns(id),
 invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
 item_id TEXT NOT NULL REFERENCES items(id),
 quoted_inr TEXT NOT NULL,cost_inr TEXT NOT NULL, UNIQUE(invoice_id,item_id), UNIQUE(return_id,item_id)
);
CREATE INDEX IF NOT EXISTS ix_sales_returns_invoice ON sales_returns(invoice_id,created_at);
CREATE TRIGGER IF NOT EXISTS no_edit_sales_returns BEFORE UPDATE ON sales_returns
 BEGIN SELECT RAISE(ABORT,'sales returns cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_sales_returns BEFORE DELETE ON sales_returns
 BEGIN SELECT RAISE(ABORT,'sales returns cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS no_edit_sales_return_lines BEFORE UPDATE ON sales_return_lines
 BEGIN SELECT RAISE(ABORT,'sales return lines cannot be changed'); END;
CREATE TRIGGER IF NOT EXISTS no_delete_sales_return_lines BEFORE DELETE ON sales_return_lines
 BEGIN SELECT RAISE(ABORT,'sales return lines cannot be deleted'); END;
"""
_previous_init_db_v10 = init_db
def init_db():
    from postgres_adapter import enabled
    _previous_init_db_v10()
    if enabled(): return
    with connect() as db: db.executescript(LIFECYCLE_V10_SCHEMA)
    # Earlier builds enforced UNIQUE(item_id) on all historical sale lines. A
    # physically returned ring must be saleable again without deleting that
    # first invoice. Rebuild only the *index structure*, preserving every row.
    with connect() as db:
        unique_item=False
        for idx in db.execute("PRAGMA index_list('sales_invoice_items')"):
            cols=[c['name'] for c in db.execute('SELECT name FROM pragma_index_info(?)',(idx['name'],))]
            if idx['unique'] and cols==['item_id']:
                unique_item=True
        if unique_item:
            db.execute('BEGIN IMMEDIATE')
            try:
                db.execute('''CREATE TABLE sales_invoice_items_v10 (
                    invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
                    item_id TEXT NOT NULL REFERENCES items(id),
                    quoted_inr TEXT NOT NULL,cost_inr TEXT NOT NULL,
                    PRIMARY KEY(invoice_id,item_id))''')
                db.execute('''INSERT INTO sales_invoice_items_v10
                    SELECT invoice_id,item_id,quoted_inr,cost_inr FROM sales_invoice_items''')
                db.execute('DROP TABLE sales_invoice_items')
                db.execute('ALTER TABLE sales_invoice_items_v10 RENAME TO sales_invoice_items')
                db.execute('''CREATE INDEX IF NOT EXISTS ix_sales_invoice_item_history
                    ON sales_invoice_items(item_id,invoice_id)''')
                db.execute('''CREATE TRIGGER no_sales_invoice_items_update BEFORE UPDATE ON sales_invoice_items
                    BEGIN SELECT RAISE(ABORT,'sales invoice lines are immutable'); END''')
                db.execute('''CREATE TRIGGER no_sales_invoice_items_delete BEFORE DELETE ON sales_invoice_items
                    BEGIN SELECT RAISE(ABORT,'sales invoice lines are immutable'); END''')
                db.execute('COMMIT')
            except Exception:
                db.execute('ROLLBACK')
                raise
