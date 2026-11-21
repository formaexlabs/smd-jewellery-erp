-- Cloud-authoritative physical stock command PILOT (receipt and relocation only).
-- STAGED FOR AN ISOLATED DEVELOPMENT SUPABASE PROJECT. Not applied to production.
-- Run AFTER cloud/smd_sync_foundation.sql. No legacy erp or erp_control writes.
-- No invoices, ownership valuation, bullion issues, manufacturing or local
-- inventory_items are affected by this quarantined test workbench.
BEGIN;

CREATE SCHEMA IF NOT EXISTS smd_internal;
REVOKE ALL ON SCHEMA smd_internal FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA smd_internal TO authenticated;

CREATE TABLE public.smd_pilot_stock_heads (
 organisation_id uuid PRIMARY KEY REFERENCES public.smd_sync_organisations(id),
 last_sequence bigint NOT NULL DEFAULT 0 CHECK(last_sequence>=0)
);
CREATE TABLE public.smd_pilot_stock_items (
 organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 tag_code varchar(64) NOT NULL CHECK(tag_code ~ '^[A-Z0-9][A-Z0-9._/-]{1,63}$'),
 description varchar(200) NOT NULL CHECK(length(trim(description))>=2),
 category varchar(64) NOT NULL CHECK(length(trim(category))>=2),
 metal text NOT NULL CHECK(metal IN ('GOLD','SILVER','PLATINUM')),
 purity_permille numeric(5,1) NOT NULL CHECK(purity_permille>0 AND purity_permille<=1000),
 gross_weight_g numeric(18,3) NOT NULL CHECK(gross_weight_g>0),
 deduction_weight_g numeric(18,3) NOT NULL CHECK(deduction_weight_g>=0),
 net_metal_weight_g numeric(18,3)
   GENERATED ALWAYS AS (gross_weight_g-deduction_weight_g) STORED,
 fine_metal_weight_g numeric(18,3)
   GENERATED ALWAYS AS (round((gross_weight_g-deduction_weight_g)*purity_permille/1000,3)) STORED,
 location varchar(120) NOT NULL CHECK(length(trim(location))>=2),
 status text NOT NULL DEFAULT 'QC_HOLD' CHECK(status='QC_HOLD'),
 row_version integer NOT NULL DEFAULT 1 CHECK(row_version>=1),
 created_by uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,id),
 UNIQUE(organisation_id,tag_code),
 FOREIGN KEY(organisation_id,created_by)
   REFERENCES public.smd_sync_memberships(organisation_id,user_id),
 CHECK(deduction_weight_g<gross_weight_g)
);
CREATE INDEX smd_pilot_stock_list_idx
 ON public.smd_pilot_stock_items(organisation_id,created_at DESC,id DESC);

-- Cloud sequence is allocated under a per-organisation row lock, not a
-- PostgreSQL SEQUENCE: failed transactions leave no phantom cursor gaps.
CREATE TABLE public.smd_pilot_stock_events (
 organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
 sequence bigint NOT NULL CHECK(sequence>0),
 event_id uuid NOT NULL DEFAULT gen_random_uuid(),
 operation_id uuid NOT NULL,
 item_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('RECEIVED','RELOCATED')),
 row_version integer NOT NULL CHECK(row_version>=1),
 item_snapshot jsonb NOT NULL CHECK(jsonb_typeof(item_snapshot)='object'),
 actor_user_id uuid NOT NULL REFERENCES auth.users(id),
 device_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,sequence),
 UNIQUE(organisation_id,event_id),
 UNIQUE(organisation_id,operation_id),
 FOREIGN KEY(organisation_id,item_id)
   REFERENCES public.smd_pilot_stock_items(organisation_id,id),
 FOREIGN KEY(organisation_id,device_id)
   REFERENCES public.smd_sync_devices(organisation_id,device_id),
 FOREIGN KEY(organisation_id,actor_user_id)
   REFERENCES public.smd_sync_memberships(organisation_id,user_id)
);
CREATE INDEX smd_pilot_stock_item_events_idx
 ON public.smd_pilot_stock_events(organisation_id,item_id,sequence DESC);

-- Operation receipts make retries return the originally committed result,
-- including after lost HTTP responses and app power loss.
CREATE TABLE public.smd_pilot_stock_operations (
 organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
 operation_id uuid NOT NULL,
 device_id uuid NOT NULL,
 actor_user_id uuid NOT NULL REFERENCES auth.users(id),
 command jsonb NOT NULL CHECK(jsonb_typeof(command)='object'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organisation_id,operation_id),
 FOREIGN KEY(organisation_id,device_id)
   REFERENCES public.smd_sync_devices(organisation_id,device_id),
 FOREIGN KEY(organisation_id,actor_user_id)
   REFERENCES public.smd_sync_memberships(organisation_id,user_id)
);

CREATE TRIGGER smd_pilot_stock_events_immutable
 BEFORE UPDATE OR DELETE ON public.smd_pilot_stock_events
 FOR EACH ROW EXECUTE FUNCTION public.smd_sync_block_mutation();
CREATE TRIGGER smd_pilot_stock_operations_immutable
 BEFORE UPDATE OR DELETE ON public.smd_pilot_stock_operations
 FOR EACH ROW EXECUTE FUNCTION public.smd_sync_block_mutation();

REVOKE ALL ON TABLE
 public.smd_pilot_stock_heads,public.smd_pilot_stock_items,
 public.smd_pilot_stock_events,public.smd_pilot_stock_operations
 FROM PUBLIC,anon,authenticated;
GRANT SELECT ON TABLE public.smd_pilot_stock_items,
 public.smd_pilot_stock_events TO authenticated;
ALTER TABLE public.smd_pilot_stock_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_pilot_stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_pilot_stock_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_pilot_stock_operations ENABLE ROW LEVEL SECURITY;

CREATE POLICY smd_pilot_stock_items_member_read
 ON public.smd_pilot_stock_items FOR SELECT TO authenticated
 USING(EXISTS(
   SELECT 1 FROM public.smd_sync_memberships m
   WHERE m.organisation_id=smd_pilot_stock_items.organisation_id
     AND m.user_id=(SELECT auth.uid()) AND m.active
 ));
CREATE POLICY smd_pilot_stock_events_member_read
 ON public.smd_pilot_stock_events FOR SELECT TO authenticated
 USING(EXISTS(
   SELECT 1 FROM public.smd_sync_memberships m
   WHERE m.organisation_id=smd_pilot_stock_events.organisation_id
     AND m.user_id=(SELECT auth.uid()) AND m.active
 ));

-- The security-definer implementation is hidden in a non-exposed schema.
-- It never trusts JWT user_metadata, a client-supplied role, or an actor ID.
CREATE FUNCTION smd_internal.apply_stock(
 p_org uuid,p_device uuid,p_operation uuid,p_command jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_user uuid := (SELECT auth.uid());
 v_session_text text := (SELECT auth.jwt()->>'session_id');
 v_last bigint;
 v_previous public.smd_pilot_stock_operations%ROWTYPE;
 v_item public.smd_pilot_stock_items%ROWTYPE;
 v_kind text;
 v_tag text;
 v_description text;
 v_category text;
 v_metal text;
 v_location text;
 v_note text;
 v_gross_text text;
 v_deduction_text text;
 v_purity_text text;
 v_expected_text text;
 v_item_id_text text;
 v_item_id uuid;
 v_event_id uuid := gen_random_uuid();
 v_response jsonb;
 v_snapshot jsonb;
BEGIN
 IF v_user IS NULL OR p_org IS NULL OR p_device IS NULL OR p_operation IS NULL
  THEN RAISE EXCEPTION 'Authenticated business/device/operation required' USING ERRCODE='42501';
 END IF;
 -- Sensitive stock writes reject signed-out (but not yet JWT-expired) sessions.
 IF v_session_text IS NULL OR
    v_session_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 THEN RAISE EXCEPTION 'Cloud Auth session identifier is invalid'
   USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(
   SELECT 1 FROM auth.sessions s
   WHERE s.id=v_session_text::uuid AND s.user_id=v_user
 ) THEN RAISE EXCEPTION 'Cloud Auth session has ended; sign in again'
   USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.smd_sync_memberships
  WHERE organisation_id=p_org AND user_id=v_user AND active
    AND role IN ('ADMIN','STOCK_OPERATOR')
 ) THEN RAISE EXCEPTION 'Not authorised for this SMD business' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.smd_sync_devices
  WHERE organisation_id=p_org AND device_id=p_device AND owner_id=v_user AND active
 ) THEN RAISE EXCEPTION 'Device is not active for this operator' USING ERRCODE='42501'; END IF;
 IF p_command IS NULL OR jsonb_typeof(p_command)<>'object'
    OR pg_column_size(p_command)>4096
 THEN RAISE EXCEPTION 'Malformed command' USING ERRCODE='22023'; END IF;

 -- Org row lock prevents multiple replicas from accepting conflicting stock
 -- commands out of sequence. It is held until the transaction commits.
 SELECT last_sequence INTO v_last FROM public.smd_pilot_stock_heads
  WHERE organisation_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business is not provisioned for stock pilot' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_previous FROM public.smd_pilot_stock_operations
  WHERE organisation_id=p_org AND operation_id=p_operation;
 IF FOUND THEN
  IF v_previous.actor_user_id<>v_user OR v_previous.device_id<>p_device
    OR v_previous.command<>p_command
   THEN RAISE EXCEPTION 'Operation ID reused with different command' USING ERRCODE='23505'; END IF;
  RETURN v_previous.result;
 END IF;
 v_kind:=p_command->>'kind';

 IF v_kind='RECEIVE' THEN
  IF NOT (p_command ?& ARRAY['kind','tagCode','description','category',
       'metal','purityPermille','grossWeightG','deductionWeightG','location'])
    OR p_command-ARRAY['kind','tagCode','description','category','metal',
       'purityPermille','grossWeightG','deductionWeightG','location']<>'{}'::jsonb
  THEN RAISE EXCEPTION 'Unexpected receipt fields' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p_command->'tagCode')<>'string'
     OR jsonb_typeof(p_command->'description')<>'string'
     OR jsonb_typeof(p_command->'category')<>'string'
     OR jsonb_typeof(p_command->'metal')<>'string'
     OR jsonb_typeof(p_command->'purityPermille')<>'string'
     OR jsonb_typeof(p_command->'grossWeightG')<>'string'
     OR jsonb_typeof(p_command->'deductionWeightG')<>'string'
     OR jsonb_typeof(p_command->'location')<>'string'
  THEN RAISE EXCEPTION 'Receipt needs exact textual measurements' USING ERRCODE='22023'; END IF;
  v_tag:=btrim(p_command->>'tagCode');
  v_description:=btrim(p_command->>'description');
  v_category:=btrim(p_command->>'category');
  v_metal:=p_command->>'metal';
  v_location:=btrim(p_command->>'location');
  v_gross_text:=p_command->>'grossWeightG';
  v_deduction_text:=p_command->>'deductionWeightG';
  v_purity_text:=p_command->>'purityPermille';
  IF v_tag !~ '^[A-Z0-9][A-Z0-9._/-]{1,63}$'
   OR length(v_description) NOT BETWEEN 2 AND 200
   OR length(v_category) NOT BETWEEN 2 AND 64
   OR v_metal NOT IN ('GOLD','SILVER','PLATINUM')
   OR length(v_location) NOT BETWEEN 2 AND 120
   OR v_gross_text !~ '^(0|[1-9][0-9]{0,11})([.][0-9]{1,3})?$'
   OR v_deduction_text !~ '^(0|[1-9][0-9]{0,11})([.][0-9]{1,3})?$'
   OR v_purity_text !~ '^[0-9]{1,4}([.][0-9])?$'
  THEN RAISE EXCEPTION 'Invalid measured receipt' USING ERRCODE='22023'; END IF;
  IF v_gross_text::numeric<=v_deduction_text::numeric
     OR v_purity_text::numeric<=0 OR v_purity_text::numeric>1000
   THEN RAISE EXCEPTION 'Gross, deduction or assay is invalid' USING ERRCODE='23514'; END IF;
  INSERT INTO public.smd_pilot_stock_items(
   organisation_id,tag_code,description,category,metal,purity_permille,
   gross_weight_g,deduction_weight_g,location,created_by
  ) VALUES(p_org,v_tag,v_description,v_category,v_metal,v_purity_text::numeric,
   v_gross_text::numeric,v_deduction_text::numeric,v_location,v_user)
  RETURNING * INTO v_item;

 ELSIF v_kind='RELOCATE' THEN
  IF NOT (p_command ?& ARRAY['kind','itemId','expectedVersion','location','note'])
     OR p_command-ARRAY['kind','itemId','expectedVersion','location','note']<>'{}'::jsonb
  THEN RAISE EXCEPTION 'Unexpected relocation fields' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p_command->'itemId')<>'string'
     OR jsonb_typeof(p_command->'expectedVersion')<>'number'
     OR jsonb_typeof(p_command->'location')<>'string'
     OR jsonb_typeof(p_command->'note')<>'string'
  THEN RAISE EXCEPTION 'Invalid relocation types' USING ERRCODE='22023'; END IF;
  v_item_id_text:=p_command->>'itemId';
  v_expected_text:=p_command->>'expectedVersion';
  v_location:=btrim(p_command->>'location');
  v_note:=btrim(p_command->>'note');
  IF v_item_id_text !~ '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    OR v_expected_text !~ '^[1-9][0-9]{0,8}$'
    OR length(v_location) NOT BETWEEN 2 AND 120
    OR length(v_note) NOT BETWEEN 4 AND 300
  THEN RAISE EXCEPTION 'Invalid relocation parameters' USING ERRCODE='22023'; END IF;
  v_item_id:=v_item_id_text::uuid;
  SELECT * INTO v_item FROM public.smd_pilot_stock_items
   WHERE organisation_id=p_org AND id=v_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock item unavailable in this business'
   USING ERRCODE='P0002'; END IF;
  IF v_item.row_version<>v_expected_text::integer
  THEN RAISE EXCEPTION 'Stock version changed; reload and retry'
    USING ERRCODE='23505'; END IF;
  IF v_item.location=v_location
  THEN RAISE EXCEPTION 'Stock already recorded at that location'
    USING ERRCODE='23514'; END IF;
  UPDATE public.smd_pilot_stock_items SET location=v_location,
   row_version=row_version+1,updated_at=now()
   WHERE organisation_id=p_org AND id=v_item_id RETURNING * INTO v_item;
 ELSE
  RAISE EXCEPTION 'Unsupported stock command' USING ERRCODE='22023';
 END IF;

 -- Exact NUMERIC quantities must remain text across JSON/JavaScript
 -- boundaries to avoid floating-point corruption.
 v_snapshot:=jsonb_build_object(
  'organisation_id',v_item.organisation_id,
  'id',v_item.id,
  'tag_code',v_item.tag_code,
  'description',v_item.description,
  'category',v_item.category,
  'metal',v_item.metal,
  'purity_permille',v_item.purity_permille::text,
  'gross_weight_g',v_item.gross_weight_g::text,
  'deduction_weight_g',v_item.deduction_weight_g::text,
  'net_metal_weight_g',v_item.net_metal_weight_g::text,
  'fine_metal_weight_g',v_item.fine_metal_weight_g::text,
  'location',v_item.location,
  'status',v_item.status,
  'row_version',v_item.row_version,
  'created_at',v_item.created_at,
  'updated_at',v_item.updated_at
 );
 UPDATE public.smd_pilot_stock_heads SET last_sequence=v_last+1
  WHERE organisation_id=p_org;
 INSERT INTO public.smd_pilot_stock_events(
  organisation_id,sequence,event_id,operation_id,item_id,kind,row_version,
  item_snapshot,actor_user_id,device_id)
 VALUES(p_org,v_last+1,v_event_id,p_operation,v_item.id,
  CASE WHEN v_kind='RECEIVE' THEN 'RECEIVED' ELSE 'RELOCATED' END,
  v_item.row_version,v_snapshot,v_user,p_device);
 v_response:=jsonb_build_object(
  'organisationId',p_org,'operationId',p_operation,
  'eventId',v_event_id,'sequence',v_last+1,
  'kind',CASE WHEN v_kind='RECEIVE' THEN 'RECEIVED' ELSE 'RELOCATED' END,
  'item',v_snapshot,'pilotOnly',true
 );
 INSERT INTO public.smd_pilot_stock_operations(
  organisation_id,operation_id,device_id,actor_user_id,command,result)
 VALUES(p_org,p_operation,p_device,v_user,p_command,v_response);
 RETURN v_response;
END;
$$;

-- Publicly exposed RPC is INVOKER; all privileged SQL is inside the private
-- narrow definer function, which checks current Auth membership and device.
CREATE FUNCTION public.smd_pilot_stock_command(
 p_organisation_id uuid,p_device_id uuid,p_operation_id uuid,p_command jsonb
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $$
 SELECT smd_internal.apply_stock(
  p_organisation_id,p_device_id,p_operation_id,p_command
 );
$$;
REVOKE ALL ON FUNCTION smd_internal.apply_stock(uuid,uuid,uuid,jsonb)
 FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_pilot_stock_command(uuid,uuid,uuid,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION smd_internal.apply_stock(uuid,uuid,uuid,jsonb)
 TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_pilot_stock_command(uuid,uuid,uuid,jsonb)
 TO authenticated;
COMMIT;
