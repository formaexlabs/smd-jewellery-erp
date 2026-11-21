-- Stage 6: local durable sync outbox / remote journal inbox.
-- Apply AFTER 001-005 on a disposable development PostgreSQL database.
-- Captures audit NOTICES only; does NOT replicate authoritative stock.
BEGIN;

CREATE TABLE smd_sync_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  source_table varchar(64) NOT NULL CHECK(source_table IN (
    'inventory_events','stone_packet_events','bullion_events',
    'karigar_production_vouchers','manufacturing_qc_events')),
  source_row_id uuid NOT NULL,
  local_actor_id uuid NOT NULL,
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND pg_column_size(payload)<=2048),
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACKED','BLOCKED')),
  remote_sequence bigint CHECK(remote_sequence > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  acked_at timestamptz,
  UNIQUE(organisation_id,source_table,source_row_id),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,local_actor_id)
    REFERENCES memberships(organisation_id,user_id),
  CHECK ((status='ACKED' AND remote_sequence IS NOT NULL AND acked_at IS NOT NULL)
    OR (status<>'ACKED' AND remote_sequence IS NULL AND acked_at IS NULL))
);
CREATE INDEX smd_sync_outbox_ready_idx
  ON smd_sync_outbox(organisation_id,next_attempt_at,created_at,id)
  WHERE status='PENDING';
CREATE INDEX smd_sync_outbox_state_idx
  ON smd_sync_outbox(organisation_id,status);

CREATE TABLE smd_sync_inbox (
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  remote_sequence bigint NOT NULL CHECK(remote_sequence > 0),
  event_id uuid NOT NULL,
  relay_cloud_user_id uuid NOT NULL,
  device_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind='AUDIT_NOTICE_V1'),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND pg_column_size(payload)<=2048),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organisation_id,remote_sequence),
  UNIQUE(organisation_id,event_id)
);

-- The cloud identity must be bound to a local authenticated member,
-- with matching verified email and exactly the same organisation UUID.
CREATE TABLE smd_sync_bindings (
  organisation_id uuid NOT NULL,
  local_user_id uuid NOT NULL,
  cloud_user_id uuid NOT NULL,
  cloud_email text NOT NULL CHECK(cloud_email=lower(cloud_email)),
  device_id uuid NOT NULL,
  cursor bigint NOT NULL DEFAULT 0 CHECK(cursor>=0),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  PRIMARY KEY(organisation_id,local_user_id),
  UNIQUE(organisation_id,cloud_user_id,device_id),
  FOREIGN KEY(organisation_id,local_user_id)
    REFERENCES memberships(organisation_id,user_id)
);

-- Audit entries and the outbox are inserted in ONE LOCAL transaction.
-- No remote HTTP call is made inside a stock/money transaction.
CREATE FUNCTION smd_sync_capture_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_row jsonb := to_jsonb(NEW);
        v_actor uuid;
        v_kind text;
        v_time text;
BEGIN
  v_actor := COALESCE(v_row->>'actor_id',v_row->>'posted_by')::uuid;
  v_kind := COALESCE(v_row->>'event_type',v_row->>'type',v_row->>'action','PRODUCED');
  v_time := COALESCE(v_row->>'occurred_at',v_row->>'posted_at');
  INSERT INTO smd_sync_outbox(
    organisation_id,source_table,source_row_id,local_actor_id,payload)
  VALUES(
    NEW.organisation_id,TG_TABLE_NAME,NEW.id,v_actor,
    jsonb_build_object(
      'source',TG_TABLE_NAME,
      'local_event_id',NEW.id,
      'local_actor_id',v_actor,
      'event_type',v_kind,
      'occurred_at',v_time
    )
  );
  RETURN NEW;
END;
$$;
CREATE TRIGGER smd_sync_inventory_insert
  AFTER INSERT ON inventory_events
  FOR EACH ROW EXECUTE FUNCTION smd_sync_capture_audit();
CREATE TRIGGER smd_sync_stone_insert
  AFTER INSERT ON stone_packet_events
  FOR EACH ROW EXECUTE FUNCTION smd_sync_capture_audit();
CREATE TRIGGER smd_sync_bullion_insert
  AFTER INSERT ON bullion_events
  FOR EACH ROW EXECUTE FUNCTION smd_sync_capture_audit();
CREATE TRIGGER smd_sync_production_insert
  AFTER INSERT ON karigar_production_vouchers
  FOR EACH ROW EXECUTE FUNCTION smd_sync_capture_audit();
CREATE TRIGGER smd_sync_qc_insert
  AFTER INSERT ON manufacturing_qc_events
  FOR EACH ROW EXECUTE FUNCTION smd_sync_capture_audit();

-- No deletion of the local audit outbox (including already-ACKED rows).
CREATE FUNCTION smd_sync_prevent_outbox_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Sync history cannot be deleted' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER smd_sync_outbox_no_delete
  BEFORE DELETE ON smd_sync_outbox
  FOR EACH ROW EXECUTE FUNCTION smd_sync_prevent_outbox_delete();

COMMIT;
