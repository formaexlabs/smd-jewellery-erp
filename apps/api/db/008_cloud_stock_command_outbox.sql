-- Phase 8: durable offline cloud-stock command requests; PILOT ONLY.
-- Apply after 001-007 on an ISOLATED local PostgreSQL test database.
-- These are unconfirmed requests, never sellable/local inventory movements.
BEGIN;
-- The cloud device and operator on each queued command must correspond to the
-- immutable local-to-cloud identity binding established during paired login.
ALTER TABLE smd_sync_bindings
 ADD CONSTRAINT smd_sync_binding_identity
 UNIQUE(organisation_id,local_user_id,cloud_user_id,device_id);
CREATE TABLE smd_cloud_stock_command_outbox (
 organisation_id uuid NOT NULL,
 operation_id uuid NOT NULL,
 local_user_id uuid NOT NULL,
 cloud_user_id uuid NOT NULL,
 device_id uuid NOT NULL,
 command jsonb NOT NULL CHECK(
   jsonb_typeof(command)='object' AND pg_column_size(command)<=4096
   AND (command->>'kind') IN ('RECEIVE','RELOCATE')),
 state text NOT NULL DEFAULT 'PENDING'
   CHECK(state IN ('PENDING','ACKED','BLOCKED')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 last_error varchar(400),
 cloud_sequence bigint CHECK(cloud_sequence>0),
 cloud_response jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 acked_at timestamptz,
 PRIMARY KEY(organisation_id,operation_id),
 FOREIGN KEY(organisation_id,local_user_id)
   REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(organisation_id,local_user_id,cloud_user_id,device_id)
   REFERENCES smd_sync_bindings(
     organisation_id,local_user_id,cloud_user_id,device_id),
 CHECK((state='ACKED' AND cloud_sequence IS NOT NULL
   AND cloud_response IS NOT NULL AND acked_at IS NOT NULL)
   OR (state<>'ACKED' AND cloud_sequence IS NULL
   AND cloud_response IS NULL AND acked_at IS NULL))
);
CREATE INDEX smd_pilot_cmd_ready_idx ON smd_cloud_stock_command_outbox(
 organisation_id,local_user_id,cloud_user_id,device_id,next_attempt_at,created_at,operation_id)
 WHERE state='PENDING';
CREATE INDEX smd_pilot_cmd_state_idx ON smd_cloud_stock_command_outbox(
 organisation_id,local_user_id,state,created_at DESC);

-- Protect the original customer command, tenant and exact identity evidence.
-- Only retry/error/acknowledgement fields may change.
CREATE FUNCTION smd_cloud_stock_command_protect() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
  RAISE EXCEPTION 'Cloud stock command history cannot be deleted'
    USING ERRCODE='23514';
 END IF;
 IF NEW.organisation_id IS DISTINCT FROM OLD.organisation_id
  OR NEW.operation_id IS DISTINCT FROM OLD.operation_id
  OR NEW.local_user_id IS DISTINCT FROM OLD.local_user_id
  OR NEW.cloud_user_id IS DISTINCT FROM OLD.cloud_user_id
  OR NEW.device_id IS DISTINCT FROM OLD.device_id
  OR NEW.command IS DISTINCT FROM OLD.command
  OR NEW.created_at IS DISTINCT FROM OLD.created_at
  OR (OLD.state='ACKED' AND NEW IS DISTINCT FROM OLD)
  OR (OLD.state='BLOCKED' AND NEW.state<>'BLOCKED')
  OR NEW.attempts<OLD.attempts
 THEN
  RAISE EXCEPTION 'Immutable pilot cloud command cannot be rewritten'
    USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER smd_pilot_cmd_protect
 BEFORE UPDATE OR DELETE ON smd_cloud_stock_command_outbox
 FOR EACH ROW EXECUTE FUNCTION smd_cloud_stock_command_protect();

COMMENT ON TABLE smd_cloud_stock_command_outbox IS
 'Development-only pending cloud stock requests. Never part of actual inventory; queued != accepted.';
COMMIT;
