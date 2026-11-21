BEGIN;
-- Isolated, LOCAL-ONLY Jangad custody pilot. NO public API or cloud sync.
-- A custody issue does NOT transfer ownership or post an INR/GST sale.
CREATE TABLE smd_jangad_parties (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 party_code varchar(64) NOT NULL CHECK(party_code ~ '^[A-Z0-9][A-Z0-9._/-]{1,63}$'),
 display_name varchar(160) NOT NULL CHECK(length(trim(display_name)) BETWEEN 2 AND 160),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,id),
 UNIQUE(organisation_id,party_code),
 FOREIGN KEY(organisation_id,created_by) REFERENCES memberships(organisation_id,user_id)
);
CREATE TABLE smd_jangad_vouchers (
 organisation_id uuid NOT NULL REFERENCES organisations(id),
 id uuid NOT NULL,
 voucher_code varchar(64) NOT NULL CHECK(voucher_code ~ '^[A-Z0-9][A-Z0-9._/-]{1,63}$'),
 party_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('SAMPLE','EXHIBITION','APPROVAL')),
 due_at timestamptz,
 note varchar(300) NOT NULL CHECK(length(trim(note)) BETWEEN 8 AND 300),
 actor_id uuid NOT NULL,
 fingerprint char(64) NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 canonical jsonb NOT NULL,
 sealed boolean NOT NULL DEFAULT false,
 issued_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,id),
 UNIQUE(organisation_id,voucher_code),
 FOREIGN KEY(organisation_id,party_id) REFERENCES smd_jangad_parties(organisation_id,id),
 FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX smd_jangad_vouchers_party_idx
 ON smd_jangad_vouchers(organisation_id,party_id,issued_at DESC);

CREATE TABLE smd_jangad_issue_lines (
 organisation_id uuid NOT NULL,
 voucher_id uuid NOT NULL,
 item_id uuid NOT NULL,
 line_index smallint NOT NULL CHECK(line_index BETWEEN 0 AND 99),
 tag_code varchar(64) NOT NULL,
 source_version integer NOT NULL CHECK(source_version>=1),
 -- Authoritative snapshot captured by BEFORE INSERT trigger, never the client.
 stock_snapshot jsonb NOT NULL,
 PRIMARY KEY(organisation_id,voucher_id,item_id),
 UNIQUE(organisation_id,voucher_id,line_index),
 FOREIGN KEY(organisation_id,voucher_id)
   REFERENCES smd_jangad_vouchers(organisation_id,id),
 FOREIGN KEY(organisation_id,item_id)
   REFERENCES inventory_items(organisation_id,id)
);
-- A single tagged piece cannot be out on two different Jangads at once.
-- A tag's full custody history must remain searchable without a
-- scan across every voucher issued by the same organisation.
CREATE INDEX smd_jangad_item_history_idx
 ON smd_jangad_issue_lines(organisation_id,item_id,voucher_id);

CREATE TABLE smd_jangad_active_items (
 organisation_id uuid NOT NULL,
 item_id uuid NOT NULL,
 voucher_id uuid NOT NULL,
 PRIMARY KEY(organisation_id,item_id),
 FOREIGN KEY(organisation_id,voucher_id,item_id)
   REFERENCES smd_jangad_issue_lines(organisation_id,voucher_id,item_id)
);
CREATE INDEX smd_jangad_active_voucher_idx
 ON smd_jangad_active_items(organisation_id,voucher_id);

CREATE TABLE smd_jangad_returns (
 organisation_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 voucher_id uuid NOT NULL,
 item_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 condition text NOT NULL CHECK(condition='GOOD'),
 note varchar(300) NOT NULL CHECK(length(trim(note)) BETWEEN 8 AND 300),
 fingerprint char(64) NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 canonical jsonb NOT NULL,
 returned_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,operation_id),
 UNIQUE(organisation_id,voucher_id,item_id),
 FOREIGN KEY(organisation_id,voucher_id,item_id)
   REFERENCES smd_jangad_issue_lines(organisation_id,voucher_id,item_id),
 FOREIGN KEY(organisation_id,actor_id)
   REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX smd_jangad_returns_voucher_idx
 ON smd_jangad_returns(organisation_id,voucher_id,returned_at DESC);

-- Active reservations are derived from issued history minus an actual
-- immutable return. Direct SQL must not delete an outstanding reservation
-- or recreate one after its recorded return.
CREATE FUNCTION smd_jangad_active_integrity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  RAISE EXCEPTION 'Jangad active custody reservation cannot be modified';
 END IF;
 IF TG_OP='INSERT' THEN
  -- Lock the SAME physical item as a return before reading immutable
  -- return history. Prevents a waiting uniqueness check from accepting
  -- a stale INSERT after the return has removed its reservation.
  PERFORM 1 FROM inventory_items
   WHERE organisation_id=NEW.organisation_id AND id=NEW.item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reservation source stock missing'; END IF;
  IF EXISTS(SELECT 1 FROM smd_jangad_returns
    WHERE organisation_id=NEW.organisation_id AND voucher_id=NEW.voucher_id
      AND item_id=NEW.item_id) THEN
   RAISE EXCEPTION 'Already returned Jangad piece cannot be reserved again';
  END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM smd_jangad_returns
    WHERE organisation_id=OLD.organisation_id AND voucher_id=OLD.voucher_id
      AND item_id=OLD.item_id) THEN
   RAISE EXCEPTION 'Cannot release Jangad custody without an immutable return';
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER smd_jangad_active_integrity
 BEFORE INSERT OR UPDATE OR DELETE ON smd_jangad_active_items
 FOR EACH ROW EXECUTE FUNCTION smd_jangad_active_integrity();


CREATE TRIGGER smd_jangad_issues_immutable
 BEFORE UPDATE OR DELETE ON smd_jangad_issue_lines
 FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER smd_jangad_returns_immutable
 BEFORE UPDATE OR DELETE ON smd_jangad_returns
 FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();

-- Preserve original measured jewellery attributes at the issue timestamp.
-- This is captured from the locked inventory row, not trusted caller JSON.
CREATE FUNCTION smd_jangad_capture_stock_snapshot() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE source_item record;
BEGIN
 SELECT id,tag_code,row_version,status,category,metal,purity_permille,
        gross_weight_g,deduction_weight_g,net_metal_weight_g,
        fine_metal_weight_g,location
 INTO source_item FROM inventory_items
 WHERE organisation_id=NEW.organisation_id AND id=NEW.item_id FOR UPDATE;
 IF NOT FOUND OR source_item.status<>'AVAILABLE' OR
    source_item.tag_code IS DISTINCT FROM NEW.tag_code OR
    source_item.row_version IS DISTINCT FROM NEW.source_version
 THEN RAISE EXCEPTION 'Jangad stock source changed before snapshot'; END IF;
 NEW.stock_snapshot:=jsonb_build_object(
  'tagCode',source_item.tag_code,
  'sourceVersion',source_item.row_version,
  'category',source_item.category,
  'metal',source_item.metal,
  'purityPermille',source_item.purity_permille::text,
  'grossWeightG',source_item.gross_weight_g::text,
  'deductionWeightG',source_item.deduction_weight_g::text,
  'netMetalWeightG',source_item.net_metal_weight_g::text,
  'fineMetalWeightG',source_item.fine_metal_weight_g::text,
  'location',source_item.location
 );
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_capture_stock_snapshot
 BEFORE INSERT ON smd_jangad_issue_lines FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_capture_stock_snapshot();

-- Serialize custody reservations with inventory relocate/void updates.
CREATE FUNCTION smd_jangad_issue_reserve() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_item record; v_sealed boolean;
BEGIN
 SELECT sealed INTO v_sealed FROM smd_jangad_vouchers
 WHERE organisation_id=NEW.organisation_id AND id=NEW.voucher_id FOR UPDATE;
 IF v_sealed IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'Jangad lines require an unsealed voucher';
 END IF;
 SELECT tag_code,row_version,status INTO v_item FROM inventory_items
 WHERE organisation_id=NEW.organisation_id AND id=NEW.item_id FOR UPDATE;
 IF NOT FOUND OR v_item.status<>'AVAILABLE' OR
    v_item.tag_code IS DISTINCT FROM NEW.tag_code OR
    v_item.row_version IS DISTINCT FROM NEW.source_version THEN
  RAISE EXCEPTION 'Jangad piece changed or is unavailable';
 END IF;
 INSERT INTO smd_jangad_active_items(organisation_id,item_id,voucher_id)
 VALUES(NEW.organisation_id,NEW.item_id,NEW.voucher_id);
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_issue_reserve
 AFTER INSERT ON smd_jangad_issue_lines FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_issue_reserve();

-- Even legacy inventory routes cannot relocate or void a reserved piece.
-- Inventory row-level lock plus reservation trigger closes the update race.
CREATE FUNCTION smd_jangad_block_reserved_stock_edits() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 -- A custody reservation or return increments the *same inventory row*
 -- that normal stock edits lock/write. At REPEATABLE READ, a stock writer
 -- with a pre-issue snapshot now receives serialization failure rather
 -- than silently modifying a newly reserved piece.
 -- Permit ONLY the internal nested, version-only custody transition.
 -- No location, metal, owner, mass, status or other field may change.
 IF TG_OP='UPDATE' THEN
  IF pg_trigger_depth()>1 AND
    NEW.row_version=OLD.row_version+1 AND
    (to_jsonb(NEW)-'row_version'-'updated_at')
      IS NOT DISTINCT FROM (to_jsonb(OLD)-'row_version'-'updated_at') THEN
    RETURN NEW;
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM smd_jangad_active_items
           WHERE organisation_id=OLD.organisation_id AND item_id=OLD.id) THEN
  RAISE EXCEPTION 'Stock item is issued on Jangad; reconcile custody first' USING ERRCODE='SMD01';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_block_reserved_stock_edits
 BEFORE UPDATE OR DELETE ON inventory_items FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_block_reserved_stock_edits();

-- Each custody transition writes inventory_items, invalidating any
-- concurrent stale REPEATABLE READ stock-edit snapshot or cached version.
-- This occurs within the SAME issue/return transaction.
CREATE FUNCTION smd_jangad_bump_stock_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  UPDATE inventory_items SET row_version=row_version+1,updated_at=now()
   WHERE organisation_id=NEW.organisation_id AND id=NEW.item_id;
 ELSE
  UPDATE inventory_items SET row_version=row_version+1,updated_at=now()
   WHERE organisation_id=OLD.organisation_id AND id=OLD.item_id;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Jangad custody stock revision failed'; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER smd_jangad_bump_stock_version
 AFTER INSERT OR DELETE ON smd_jangad_active_items FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_bump_stock_version();

-- A forged directly-inserted "already sealed" voucher must never bypass
-- the balance/source and active-reservation checks on the seal transition.
CREATE FUNCTION smd_jangad_voucher_insert_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.sealed THEN
  RAISE EXCEPTION 'New Jangad vouchers must begin unsealed';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_voucher_insert_guard
 BEFORE INSERT ON smd_jangad_vouchers FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_voucher_insert_guard();

-- The source and all tag/version snapshots must agree before seal.
CREATE FUNCTION smd_jangad_seal_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_count integer;
BEGIN
 IF TG_OP='DELETE' THEN
  RAISE EXCEPTION 'Jangad issue receipt is immutable';
 END IF;
 IF OLD.sealed OR NOT NEW.sealed OR
  (to_jsonb(OLD)-'sealed') IS DISTINCT FROM (to_jsonb(NEW)-'sealed') THEN
  RAISE EXCEPTION 'Jangad issue receipt is immutable';
 END IF;
 SELECT count(*)::int INTO v_count FROM smd_jangad_issue_lines
 WHERE organisation_id=NEW.organisation_id AND voucher_id=NEW.id;
 IF v_count<1 OR v_count>100 OR
    jsonb_typeof(NEW.canonical) IS DISTINCT FROM 'object' OR
    NEW.canonical->>'schema' IS DISTINCT FROM 'SMD_JANGAD_ISSUE_V1' OR
    NEW.canonical->>'organisationId' IS DISTINCT FROM NEW.organisation_id::text OR
    NEW.canonical->>'voucherId' IS DISTINCT FROM NEW.id::text OR
    NEW.canonical->>'actorId' IS DISTINCT FROM NEW.actor_id::text OR
    NEW.canonical->>'partyId' IS DISTINCT FROM NEW.party_id::text OR
    NEW.canonical->>'voucherCode' IS DISTINCT FROM NEW.voucher_code OR
    NEW.canonical->>'purpose' IS DISTINCT FROM NEW.purpose OR
    NEW.canonical->>'note' IS DISTINCT FROM NEW.note OR
    (NULLIF(NEW.canonical->>'dueAt','')::timestamptz)
      IS DISTINCT FROM NEW.due_at OR
    jsonb_typeof(NEW.canonical->'lines') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'Jangad voucher metadata and source disagree';
 END IF;
 IF jsonb_array_length(NEW.canonical->'lines')<>v_count OR EXISTS(
   SELECT 1 FROM smd_jangad_issue_lines l
   WHERE l.organisation_id=NEW.organisation_id AND l.voucher_id=NEW.id
   AND (
     (NEW.canonical->'lines'->(l.line_index::int))->>'itemId'
       IS DISTINCT FROM l.item_id::text OR
     (NEW.canonical->'lines'->(l.line_index::int))->>'tagCode'
       IS DISTINCT FROM l.tag_code OR
     (NEW.canonical->'lines'->(l.line_index::int))->>'expectedVersion'
       IS DISTINCT FROM l.source_version::text OR
     NOT EXISTS (SELECT 1 FROM smd_jangad_active_items r
       WHERE r.organisation_id=l.organisation_id AND r.item_id=l.item_id
         AND r.voucher_id=l.voucher_id)
   )
 ) THEN
  RAISE EXCEPTION 'Jangad voucher pieces disagree with source or custody';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_seal_guard
 BEFORE UPDATE OR DELETE ON smd_jangad_vouchers FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_seal_guard();

CREATE FUNCTION smd_jangad_must_seal() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM smd_jangad_vouchers
  WHERE organisation_id=NEW.organisation_id AND id=NEW.id AND sealed)
 THEN RAISE EXCEPTION 'Jangad voucher cannot commit unsealed'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER smd_jangad_must_seal
 AFTER INSERT ON smd_jangad_vouchers DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION smd_jangad_must_seal();

-- A return is a single immutable event and atomically releases custody.
-- Hold and damaged conditions need an explicit QC state machine later:
-- they are NOT treated as clean returns.
CREATE FUNCTION smd_jangad_return_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_sealed boolean; v_item uuid;
BEGIN
 SELECT id INTO v_item FROM inventory_items
 WHERE organisation_id=NEW.organisation_id AND id=NEW.item_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Jangad return item is missing'; END IF;
 SELECT sealed INTO v_sealed FROM smd_jangad_vouchers
 WHERE organisation_id=NEW.organisation_id AND id=NEW.voucher_id FOR SHARE;
 IF v_sealed IS DISTINCT FROM true OR
   NOT EXISTS(SELECT 1 FROM smd_jangad_active_items
    WHERE organisation_id=NEW.organisation_id AND item_id=NEW.item_id
      AND voucher_id=NEW.voucher_id)
 THEN RAISE EXCEPTION 'Jangad return requires active issued custody'; END IF;
 IF jsonb_typeof(NEW.canonical) IS DISTINCT FROM 'object' OR
    NEW.canonical->>'schema' IS DISTINCT FROM 'SMD_JANGAD_RETURN_V1' OR
    NEW.canonical->>'organisationId' IS DISTINCT FROM NEW.organisation_id::text OR
    NEW.canonical->>'operationId' IS DISTINCT FROM NEW.operation_id::text OR
    NEW.canonical->>'voucherId' IS DISTINCT FROM NEW.voucher_id::text OR
    NEW.canonical->>'itemId' IS DISTINCT FROM NEW.item_id::text OR
    NEW.canonical->>'actorId' IS DISTINCT FROM NEW.actor_id::text OR
    NEW.canonical->>'condition' IS DISTINCT FROM NEW.condition OR
    NEW.canonical->>'note' IS DISTINCT FROM NEW.note
 THEN RAISE EXCEPTION 'Jangad return and canonical source disagree'; END IF;
 DELETE FROM smd_jangad_active_items WHERE organisation_id=NEW.organisation_id
   AND item_id=NEW.item_id AND voucher_id=NEW.voucher_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Jangad active reservation disappeared'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER smd_jangad_return_guard
 AFTER INSERT ON smd_jangad_returns FOR EACH ROW
 EXECUTE FUNCTION smd_jangad_return_guard();

COMMIT;
