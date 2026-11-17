-- SMD Jewellery ERP: additive per-piece zero-charge custody metadata.
-- Apply to the dedicated SMD Supabase project ONLY, after reviewing backups.
-- Existing custody rows are intentionally left unclassified; no stock, cost,
-- valuation, ledger, voucher or ownership history is rewritten.
BEGIN;

CREATE TABLE IF NOT EXISTS erp.party_custody_line_terms (
  line_id TEXT PRIMARY KEY REFERENCES erp.party_custody_lines(id),
  purpose TEXT NOT NULL CHECK (purpose IN
    ('JANGAD','EXHIBITION','EVENT','SAMPLE','APPROVAL','OTHER')),
  expected_return_date TEXT,
  charge_inr TEXT NOT NULL DEFAULT '0' CHECK (charge_inr='0'),
  returnable SMALLINT NOT NULL DEFAULT 1 CHECK (returnable=1)
);

DROP TRIGGER IF EXISTS immutability_guard ON erp.party_custody_line_terms;
CREATE TRIGGER immutability_guard
  BEFORE UPDATE OR DELETE ON erp.party_custody_line_terms
  FOR EACH ROW EXECUTE FUNCTION erp.deny_immutable_row_changes();

-- Keep the table private and deny all PostgREST roles, including service_role.
REVOKE ALL ON erp.party_custody_line_terms
  FROM PUBLIC, anon, authenticated, service_role;

-- Existing dedicated ERP database login (if provisioned) needs only read/insert.
-- Do not expose this schema to PostgREST or enable client-side writes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='smd_erp_app') THEN
    GRANT SELECT, INSERT ON erp.party_custody_line_terms TO smd_erp_app;
  END IF;
END $$;
COMMIT;
