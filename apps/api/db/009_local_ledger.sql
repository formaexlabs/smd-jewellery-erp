BEGIN;
-- P1/P3 first local accounting slice: isolated, exact, multi-unit ledger.
-- This is NOT an authorization to post to actual jeweller business accounts.
-- No HTTP route or Supabase write is installed by this migration.

CREATE TABLE smd_ledger_accounts (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 account_code varchar(40) NOT NULL CHECK (account_code ~ '^[A-Z0-9][A-Z0-9._-]{1,39}$'),
 account_name varchar(160) NOT NULL CHECK (length(trim(account_name)) BETWEEN 2 AND 160),
 account_kind text NOT NULL CHECK (account_kind IN
   ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE','MEMO')),
 unit text NOT NULL CHECK (unit IN
   ('INR_PAISE','GOLD_FINE_MG','SILVER_FINE_MG','PLATINUM_FINE_MG','STONE_1E4_CT')),
 active boolean NOT NULL DEFAULT true,
 row_version integer NOT NULL DEFAULT 0 CHECK (row_version>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,id),
 UNIQUE(organisation_id,account_code),
 UNIQUE(organisation_id,id,unit)
);
CREATE INDEX smd_ledger_accounts_unit_idx ON smd_ledger_accounts(organisation_id,unit,active);

CREATE TABLE smd_ledger_postings (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 operation_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 device_id uuid NOT NULL,
 domain text NOT NULL CHECK (domain='ACCOUNTING'),
 intent varchar(40) NOT NULL,
 fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
 canonical jsonb NOT NULL,
 sealed boolean NOT NULL DEFAULT false,
 posted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (organisation_id,operation_id),
 FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX smd_ledger_postings_date_idx ON smd_ledger_postings(organisation_id,posted_at DESC);

CREATE TABLE smd_ledger_lines (
 organisation_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 line_index smallint NOT NULL CHECK (line_index BETWEEN 0 AND 99),
 account_id uuid NOT NULL,
 unit text NOT NULL,
 delta_atoms numeric(19,0) NOT NULL CHECK (
   delta_atoms<>0 AND delta_atoms BETWEEN -999999999999999999 AND 999999999999999999),
 PRIMARY KEY(organisation_id,operation_id,line_index),
 FOREIGN KEY(organisation_id,operation_id)
   REFERENCES smd_ledger_postings(organisation_id,operation_id),
 FOREIGN KEY(organisation_id,account_id,unit)
   REFERENCES smd_ledger_accounts(organisation_id,id,unit),
 UNIQUE(organisation_id,operation_id,account_id,unit)
);
CREATE INDEX smd_ledger_lines_balance_idx ON smd_ledger_lines(organisation_id,account_id);

-- Lock the parent before any INSERT: rows cannot be appended to an already
-- sealed operation, including from a second concurrent transaction.
CREATE FUNCTION smd_ledger_line_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_sealed boolean;
BEGIN
 SELECT sealed INTO v_sealed FROM smd_ledger_postings
 WHERE organisation_id=NEW.organisation_id AND operation_id=NEW.operation_id
 FOR UPDATE;
 IF v_sealed IS DISTINCT FROM false THEN
   RAISE EXCEPTION 'Ledger lines require an unsealed posting in this transaction';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_ledger_line_insert_guard
BEFORE INSERT ON smd_ledger_lines FOR EACH ROW
EXECUTE FUNCTION smd_ledger_line_insert_guard();
CREATE TRIGGER smd_ledger_lines_immutable
BEFORE UPDATE OR DELETE ON smd_ledger_lines FOR EACH ROW
EXECUTE FUNCTION smd_block_posted_changes();

-- A forged already-sealed INSERT must never skip the balance check.
CREATE FUNCTION smd_ledger_posting_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.sealed THEN
   RAISE EXCEPTION 'New ledger postings must begin unsealed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_ledger_posting_insert_guard
BEFORE INSERT ON smd_ledger_postings FOR EACH ROW
EXECUTE FUNCTION smd_ledger_posting_insert_guard();

-- A posting can transition exactly once from unsealed -> sealed. This
-- validates balance and row count inside the database, not just Node.
CREATE FUNCTION smd_ledger_posting_seal_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_count bigint;
BEGIN
 IF TG_OP='DELETE' THEN
   RAISE EXCEPTION 'Posted ledger receipt is immutable';
 END IF;
 IF OLD.sealed OR NOT NEW.sealed OR
   (to_jsonb(OLD)-'sealed') IS DISTINCT FROM (to_jsonb(NEW)-'sealed') THEN
   RAISE EXCEPTION 'Posted ledger receipt is immutable';
 END IF;
 SELECT count(*) INTO v_count FROM smd_ledger_lines
 WHERE organisation_id=OLD.organisation_id AND operation_id=OLD.operation_id;
 IF v_count<2 OR v_count>100 OR EXISTS(
   SELECT 1 FROM smd_ledger_lines
   WHERE organisation_id=OLD.organisation_id AND operation_id=OLD.operation_id
   GROUP BY unit HAVING sum(delta_atoms)<>0
 ) THEN
   RAISE EXCEPTION 'Ledger posting cannot seal without a complete balanced journal';
 END IF;
 -- A mathematically balanced journal is still fraudulent if its immutable
 -- source command names another operation, user, business or set of lines.
 IF jsonb_typeof(NEW.canonical) IS DISTINCT FROM 'object' OR
    NEW.canonical->>'schema' IS DISTINCT FROM 'SMD_POSTING_COMMAND_V1' OR
    NEW.canonical->>'organisationId' IS DISTINCT FROM NEW.organisation_id::text OR
    NEW.canonical->>'operationId' IS DISTINCT FROM NEW.operation_id::text OR
    NEW.canonical->>'actorId' IS DISTINCT FROM NEW.actor_id::text OR
    NEW.canonical->>'deviceId' IS DISTINCT FROM NEW.device_id::text OR
    NEW.canonical->>'domain' IS DISTINCT FROM NEW.domain OR
    NEW.canonical->>'intent' IS DISTINCT FROM NEW.intent OR
    jsonb_typeof(NEW.canonical->'lines') IS DISTINCT FROM 'array'
 THEN
   RAISE EXCEPTION 'Ledger posting metadata and canonical source disagree';
 END IF;
 IF jsonb_array_length(NEW.canonical->'lines')<>v_count OR EXISTS(
   SELECT 1 FROM smd_ledger_lines l
   WHERE l.organisation_id=NEW.organisation_id
     AND l.operation_id=NEW.operation_id
     AND (
      (NEW.canonical->'lines'->(l.line_index::integer))->>'accountId'
        IS DISTINCT FROM l.account_id::text OR
      (NEW.canonical->'lines'->(l.line_index::integer))->>'unit'
        IS DISTINCT FROM l.unit OR
      (NEW.canonical->'lines'->(l.line_index::integer))->>'deltaAtoms'
        IS DISTINCT FROM l.delta_atoms::text
     )
 ) THEN
   RAISE EXCEPTION 'Ledger posting lines disagree with canonical source';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_ledger_posting_seal_guard
BEFORE UPDATE OR DELETE ON smd_ledger_postings FOR EACH ROW
EXECUTE FUNCTION smd_ledger_posting_seal_guard();

-- Direct SQL cannot leave a draft posting committed. Deferred constraint
-- checks the FINAL version of the receipt at COMMIT.
CREATE FUNCTION smd_ledger_posting_must_seal() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM smd_ledger_postings p
  WHERE p.organisation_id=NEW.organisation_id
    AND p.operation_id=NEW.operation_id AND p.sealed
 ) THEN
   RAISE EXCEPTION 'Ledger posting cannot commit before sealing';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER smd_ledger_posting_must_seal
AFTER INSERT ON smd_ledger_postings
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION smd_ledger_posting_must_seal();
COMMIT;
