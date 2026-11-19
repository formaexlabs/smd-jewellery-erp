BEGIN;
-- PostgreSQL 16+ provides gen_random_uuid() without an extension.

CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 160),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_lowercase_email CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email_unique ON users (email);
CREATE TABLE memberships (
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('ADMIN','STOCK_OPERATOR','VIEWER')),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (organisation_id,user_id),
  UNIQUE (user_id) -- one unambiguous organisation per login in this initial release

);
CREATE TABLE operator_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  target_user_id uuid NOT NULL REFERENCES users(id),
  actor_user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('CREATED','UPDATED','PASSWORD_CHANGED')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id,actor_user_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX operator_events_org_idx ON operator_events(organisation_id,occurred_at DESC);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organisation_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id,user_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  tag_code varchar(64) NOT NULL,
  description varchar(200) NOT NULL CHECK (length(trim(description)) >= 2),
  category varchar(64) NOT NULL,
  metal text NOT NULL CHECK (metal IN ('GOLD','SILVER','PLATINUM')),
  purity_permille numeric(5,1) NOT NULL CHECK (purity_permille > 0 AND purity_permille <= 1000),
  gross_weight_g numeric(18,3) NOT NULL CHECK (gross_weight_g > 0),
  deduction_weight_g numeric(18,3) NOT NULL DEFAULT 0 CHECK (deduction_weight_g >= 0),
  net_metal_weight_g numeric(18,3) GENERATED ALWAYS AS (gross_weight_g - deduction_weight_g) STORED,
  fine_metal_weight_g numeric(18,3) GENERATED ALWAYS AS (round((gross_weight_g - deduction_weight_g) * purity_permille / 1000, 3)) STORED,
  location varchar(120) NOT NULL,
  status text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','VOIDED')),
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id,created_by) REFERENCES memberships(organisation_id,user_id),
  CHECK (deduction_weight_g <= gross_weight_g),
  UNIQUE (organisation_id, tag_code),
  UNIQUE (organisation_id, id)
);
CREATE INDEX inventory_org_location_idx ON inventory_items(organisation_id,location);
CREATE INDEX inventory_org_category_idx ON inventory_items(organisation_id,category);
CREATE INDEX inventory_org_date_idx ON inventory_items(organisation_id,status,created_at DESC,id DESC);

CREATE TABLE inventory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  item_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('RECEIVED','RELOCATED','VOIDED')),
  location_before text,
  location_after text NOT NULL,
  note varchar(300) NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  FOREIGN KEY (organisation_id,actor_id) REFERENCES memberships(organisation_id,user_id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id,item_id) REFERENCES inventory_items(organisation_id,id)
);
CREATE INDEX inventory_events_item_idx ON inventory_events (organisation_id,item_id,occurred_at DESC);

CREATE TABLE operation_receipts (
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  request_key varchar(128) NOT NULL,
  request_sha256 char(64) NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id,actor_id,request_key)
);
CREATE INDEX operation_receipts_created_idx ON operation_receipts(created_at);

CREATE FUNCTION smd_block_posted_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted inventory history is immutable: use a compensating event';
END $$;
CREATE TRIGGER inventory_events_immutable
BEFORE UPDATE OR DELETE ON inventory_events
FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
CREATE TRIGGER operator_events_immutable
BEFORE UPDATE OR DELETE ON operator_events
FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();
COMMIT;
