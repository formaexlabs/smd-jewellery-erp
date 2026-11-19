-- SMD physical bullion, metal provenance and karigar custody.
-- Run after 001-003 on a NEW non-production development database only.
BEGIN;

CREATE TABLE bullion_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  lot_code varchar(64) NOT NULL CHECK(lot_code ~ '^[A-Z0-9][A-Z0-9._/-]+$'),
  metal varchar(10) NOT NULL CHECK(metal IN ('GOLD','SILVER','PLATINUM')),
  purity_permille numeric(5,1) NOT NULL CHECK(purity_permille > 0 AND purity_permille <= 1000),
  received_weight_g numeric(18,3) NOT NULL CHECK(received_weight_g > 0),
  available_weight_g numeric(18,3) NOT NULL CHECK(available_weight_g >= 0 AND available_weight_g <= received_weight_g),
  location varchar(120) NOT NULL CHECK(length(trim(location)) >= 2),
  note varchar(300) NOT NULL CHECK(length(trim(note)) >= 4),
  row_version integer NOT NULL DEFAULT 1 CHECK(row_version >= 1),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,lot_code),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,created_by) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX bullion_lots_org_metal_idx ON bullion_lots(organisation_id,metal,created_at DESC,id DESC);

CREATE TABLE karigars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  karigar_code varchar(64) NOT NULL CHECK(karigar_code ~ '^[A-Z0-9][A-Z0-9._/-]+$'),
  name varchar(160) NOT NULL CHECK(length(trim(name)) >= 2),
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,karigar_code),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,created_by) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX karigars_org_idx ON karigars(organisation_id,created_at DESC);

CREATE TABLE karigar_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  job_code varchar(64) NOT NULL CHECK(job_code ~ '^[A-Z0-9][A-Z0-9._/-]+$'),
  karigar_id uuid NOT NULL,
  description varchar(240) NOT NULL CHECK(length(trim(description)) >= 4),
  status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RECONCILED')),
  row_version integer NOT NULL DEFAULT 1 CHECK(row_version >= 1),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE(organisation_id,job_code),
  UNIQUE(organisation_id,id),
  FOREIGN KEY(organisation_id,karigar_id) REFERENCES karigars(organisation_id,id),
  FOREIGN KEY(organisation_id,created_by) REFERENCES memberships(organisation_id,user_id),
  CHECK((status='OPEN' AND closed_at IS NULL) OR (status='RECONCILED' AND closed_at IS NOT NULL))
);
CREATE INDEX karigar_jobs_org_idx ON karigar_jobs(organisation_id,status,created_at DESC,id DESC);

-- Issued metal remains assigned to a karigar until explicitly returned.
CREATE TABLE karigar_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  job_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  weight_g numeric(18,3) NOT NULL CHECK(weight_g > 0),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 8),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,id),
  UNIQUE(organisation_id,operation_id),
  FOREIGN KEY(organisation_id,job_id) REFERENCES karigar_jobs(organisation_id,id),
  FOREIGN KEY(organisation_id,lot_id) REFERENCES bullion_lots(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX karigar_issues_job_idx ON karigar_issues(organisation_id,job_id,occurred_at DESC);

CREATE TABLE karigar_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  issue_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  weight_g numeric(18,3) NOT NULL CHECK(weight_g > 0),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 8),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,operation_id),
  FOREIGN KEY(organisation_id,issue_id) REFERENCES karigar_issues(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX karigar_returns_issue_idx ON karigar_returns(organisation_id,issue_id);

-- A physical transfer from an available source lot into a measured jewellery item.
CREATE TABLE bullion_jewellery_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  jewellery_item_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  weight_g numeric(18,3) NOT NULL CHECK(weight_g > 0),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 8),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id,operation_id),
  FOREIGN KEY(organisation_id,lot_id) REFERENCES bullion_lots(organisation_id,id),
  FOREIGN KEY(organisation_id,jewellery_item_id) REFERENCES inventory_items(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX bullion_item_allocations_idx ON bullion_jewellery_allocations(organisation_id,jewellery_item_id,occurred_at);

CREATE TABLE bullion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  lot_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN ('RECEIVED','KARIGAR_ISSUE','KARIGAR_RETURN','JEWELLERY_ALLOCATED')),
  weight_delta_g numeric(18,3) NOT NULL CHECK(weight_delta_g <> 0),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 4),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(organisation_id,lot_id) REFERENCES bullion_lots(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id),
  CHECK(
    (event_type IN ('RECEIVED','KARIGAR_RETURN') AND weight_delta_g > 0)
    OR (event_type IN ('KARIGAR_ISSUE','JEWELLERY_ALLOCATED') AND weight_delta_g < 0)
  )
);
CREATE INDEX bullion_events_lot_idx ON bullion_events(organisation_id,lot_id,occurred_at DESC,id DESC);
CREATE INDEX bullion_events_operation_idx ON bullion_events(organisation_id,operation_id);

CREATE TABLE karigar_job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  job_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type='RECONCILED'),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 8),
  actor_id uuid NOT NULL REFERENCES users(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(organisation_id,job_id) REFERENCES karigar_jobs(organisation_id,id),
  FOREIGN KEY(organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id)
);

CREATE TRIGGER bullion_events_immutable BEFORE UPDATE OR DELETE ON bullion_events
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER karigar_issues_immutable BEFORE UPDATE OR DELETE ON karigar_issues
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER karigar_returns_immutable BEFORE UPDATE OR DELETE ON karigar_returns
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER bullion_jewellery_allocations_immutable BEFORE UPDATE OR DELETE ON bullion_jewellery_allocations
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER karigar_job_events_immutable BEFORE UPDATE OR DELETE ON karigar_job_events
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
COMMIT;
