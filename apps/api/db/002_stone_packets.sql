-- SMD loose-stone packet foundation; apply ONLY after 001 in a new/dedicated database.
BEGIN;
CREATE TABLE stone_packets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  packet_code varchar(64) NOT NULL CHECK (packet_code ~ '^[A-Z0-9][A-Z0-9._/-]+$'),
  family text NOT NULL CHECK (family IN ('NATURAL_DIAMOND','LAB_GROWN_DIAMOND','GEMSTONE','SIMULANT')),
  stone_type varchar(60) NOT NULL CHECK (length(trim(stone_type)) >= 2),
  shape varchar(40) NOT NULL CHECK (length(trim(shape)) >= 2),
  sieve_size varchar(40),
  color_grade varchar(30),
  clarity_grade varchar(30),
  cut_grade varchar(30),
  certificate_number varchar(100),
  pieces integer NOT NULL CHECK (pieces BETWEEN 0 AND 10000000),
  carats numeric(18,3) NOT NULL CHECK (carats BETWEEN 0 AND 999999999999),
  location varchar(120) NOT NULL CHECK (length(trim(location)) >= 2),
  status text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','MERGED','ALLOCATED')),
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status='AVAILABLE' AND pieces > 0 AND carats > 0)
      OR (status IN ('MERGED','ALLOCATED') AND pieces=0 AND carats=0)),
  CHECK (certificate_number IS NULL OR (status='AVAILABLE' AND pieces=1)
      OR (status='ALLOCATED' AND pieces=0 AND carats=0)),
  UNIQUE(organisation_id,packet_code),
  UNIQUE(organisation_id,id),
  FOREIGN KEY (organisation_id,created_by) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX stone_packets_stock_idx
  ON stone_packets(organisation_id,status,created_at DESC,id DESC);
CREATE INDEX stone_packets_type_idx
  ON stone_packets(organisation_id,family,stone_type,shape);
CREATE TABLE stone_packet_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  packet_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN
    ('RECEIVED','SPLIT_OUT','SPLIT_IN','MERGE_OUT','MERGE_IN','RELOCATED','BOM_OUT')),
  pieces_delta integer NOT NULL,
  carats_delta numeric(18,3) NOT NULL,
  location_before varchar(120),
  location_after varchar(120) NOT NULL,
  reason varchar(300) NOT NULL CHECK (length(trim(reason)) >= 4),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(organisation_id,packet_id) REFERENCES stone_packets(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id),
  CHECK(
    ((event_type IN ('RECEIVED','SPLIT_IN','MERGE_IN')) AND pieces_delta>0 AND carats_delta>0)
    OR ((event_type IN ('SPLIT_OUT','MERGE_OUT','BOM_OUT')) AND pieces_delta<0 AND carats_delta<0)
    OR (event_type='RELOCATED' AND pieces_delta=0 AND carats_delta=0)
  )
);
CREATE INDEX stone_events_packet_idx
  ON stone_packet_events(organisation_id,packet_id,occurred_at DESC,id DESC);
CREATE INDEX stone_events_operation_idx
  ON stone_packet_events(organisation_id,operation_id);
CREATE TRIGGER stone_events_immutable
  BEFORE UPDATE OR DELETE ON stone_packet_events
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
COMMIT;
