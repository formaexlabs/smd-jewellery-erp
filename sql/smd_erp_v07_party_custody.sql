-- SMD Jewellery ERP v0.7: custody of individually tagged stock with clients and brokers.
-- Apply only to the isolated SMD PostgreSQL project. This is not a public Data API schema.
BEGIN;
CREATE SCHEMA IF NOT EXISTS erp;
INSERT INTO erp.locations(id,code,name,kind) VALUES
 ('party-external','PARTY-OUT','Party Jangad / Approval Custody','EXTERNAL')
 ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS erp.party_custody_documents (
 id TEXT PRIMARY KEY, voucher_no TEXT NOT NULL UNIQUE,
 action TEXT NOT NULL CHECK (action IN ('ISSUE','RETURN','TRANSFER')),
 from_party_id TEXT REFERENCES erp.parties(id), to_party_id TEXT REFERENCES erp.parties(id),
 created_by TEXT NOT NULL REFERENCES erp.users(id), created_at TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS erp.party_custody_lines (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES erp.party_custody_documents(id),
 item_id TEXT NOT NULL REFERENCES erp.items(id),
 source_line_id TEXT REFERENCES erp.party_custody_lines(id),
 origin_location_id TEXT NOT NULL REFERENCES erp.locations(id),
 tag_snapshot TEXT NOT NULL,
 gross_g_snapshot TEXT NOT NULL, fine_g_snapshot TEXT NOT NULL,
 diamond_ct_snapshot TEXT NOT NULL, pieces_snapshot INTEGER NOT NULL CHECK(pieces_snapshot=1),
 status TEXT NOT NULL CHECK(status IN ('OUTSTANDING','RETURNED','TRANSFERRED')),
 changed_at TEXT NOT NULL, UNIQUE(document_id,item_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_party_tag_outstanding
 ON erp.party_custody_lines(item_id) WHERE status='OUTSTANDING';
CREATE INDEX IF NOT EXISTS ix_party_line_document
 ON erp.party_custody_lines(document_id,status);
CREATE TABLE IF NOT EXISTS erp.party_custody_events (
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES erp.party_custody_documents(id),
 line_id TEXT NOT NULL REFERENCES erp.party_custody_lines(id),
 action TEXT NOT NULL CHECK(action IN ('ISSUED','RETURNED','TRANSFERRED')),
 actor_id TEXT NOT NULL REFERENCES erp.users(id), created_at TEXT NOT NULL,
 UNIQUE(document_id,line_id,action)
);
CREATE INDEX IF NOT EXISTS ix_party_event_line
 ON erp.party_custody_events(line_id,created_at);
DROP TRIGGER IF EXISTS immutability_guard ON erp.party_custody_documents;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.party_custody_documents
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
DROP TRIGGER IF EXISTS immutability_guard ON erp.party_custody_events;
CREATE TRIGGER immutability_guard BEFORE UPDATE OR DELETE ON erp.party_custody_events
 FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();
CREATE OR REPLACE FUNCTION erp.protect_party_issue_line()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path=erp,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   RAISE EXCEPTION 'Party issue lines cannot be deleted';
 END IF;
 IF ROW(NEW.id,NEW.document_id,NEW.item_id,NEW.source_line_id,
        NEW.origin_location_id,NEW.tag_snapshot,NEW.gross_g_snapshot,
        NEW.fine_g_snapshot,NEW.diamond_ct_snapshot,NEW.pieces_snapshot)
    IS DISTINCT FROM
    ROW(OLD.id,OLD.document_id,OLD.item_id,OLD.source_line_id,
        OLD.origin_location_id,OLD.tag_snapshot,OLD.gross_g_snapshot,
        OLD.fine_g_snapshot,OLD.diamond_ct_snapshot,OLD.pieces_snapshot)
    OR OLD.status <> 'OUTSTANDING' OR NEW.status NOT IN ('RETURNED','TRANSFERRED') THEN
   RAISE EXCEPTION 'Party issue line identity/history is immutable';
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS protect_party_issue_line ON erp.party_custody_lines;
CREATE TRIGGER protect_party_issue_line BEFORE UPDATE OR DELETE ON erp.party_custody_lines
 FOR EACH ROW EXECUTE FUNCTION erp.protect_party_issue_line();
REVOKE ALL ON erp.party_custody_documents,erp.party_custody_lines,
 erp.party_custody_events FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION erp.protect_party_issue_line() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
