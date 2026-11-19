-- SMD Jewellery ERP: isolated cloud synchronization journal.
-- STAGED ONLY. Do not apply to an existing production project before
-- dedicated RLS, authentication, concurrent-commit and recovery tests pass.
-- This is NOT the authoritative financial/physical stock state machine.
-- The existing private erp and erp_control schemas are not modified.
BEGIN;

CREATE TABLE public.smd_sync_organisations (
  id uuid PRIMARY KEY,
  name varchar(160) NOT NULL CHECK (length(trim(name)) >= 2),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Explicitly provisioned by a trusted organisation administrator.
-- Never accept role or organisation IDs from user-editable JWT metadata.
CREATE TABLE public.smd_sync_memberships (
  organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  role text NOT NULL CHECK(role IN ('ADMIN','STOCK_OPERATOR','VIEWER')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organisation_id,user_id)
);
CREATE INDEX smd_sync_memberships_user_idx
  ON public.smd_sync_memberships(user_id,organisation_id) WHERE active;

CREATE TABLE public.smd_sync_devices (
  organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
  device_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  active boolean NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organisation_id,device_id),
  FOREIGN KEY(organisation_id,owner_id)
    REFERENCES public.smd_sync_memberships(organisation_id,user_id)
);

-- Every organisation gets a separate monotonic commit-order cursor.
-- The row is locked during each append; PostgreSQL sequence gaps are
-- deliberately not used as a sync cursor.
CREATE TABLE public.smd_sync_heads (
  organisation_id uuid PRIMARY KEY REFERENCES public.smd_sync_organisations(id),
  last_sequence bigint NOT NULL DEFAULT 0 CHECK(last_sequence >= 0)
);

CREATE TABLE public.smd_sync_events (
  organisation_id uuid NOT NULL REFERENCES public.smd_sync_organisations(id),
  sequence bigint NOT NULL CHECK(sequence > 0),
  event_id uuid NOT NULL,
  device_id uuid NOT NULL,
  -- This is the authenticated UPLOADER, not the original local operator.
  -- The local_actor_id field in payload is unverified device-submitted metadata.
  relay_user_id uuid NOT NULL REFERENCES auth.users(id),
  kind text NOT NULL CHECK(kind='AUDIT_NOTICE_V1'),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND pg_column_size(payload)<=2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organisation_id,sequence),
  UNIQUE(organisation_id,event_id),
  FOREIGN KEY(organisation_id,device_id)
    REFERENCES public.smd_sync_devices(organisation_id,device_id),
  FOREIGN KEY(organisation_id,relay_user_id)
    REFERENCES public.smd_sync_memberships(organisation_id,user_id)
);
CREATE INDEX smd_sync_event_by_actor_idx
  ON public.smd_sync_events(organisation_id,relay_user_id,sequence DESC);

-- Strictly append-only on the server; applications cannot rewrite history.
CREATE FUNCTION public.smd_sync_block_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RAISE EXCEPTION 'Posted cloud sync history is immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER smd_sync_events_immutable
  BEFORE UPDATE OR DELETE ON public.smd_sync_events
  FOR EACH ROW EXECUTE FUNCTION public.smd_sync_block_mutation();

-- Never depend on default PUBLIC grants in a Supabase exposed schema.
REVOKE ALL ON TABLE
  public.smd_sync_organisations,
  public.smd_sync_memberships,
  public.smd_sync_devices,
  public.smd_sync_heads,
  public.smd_sync_events
  FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.smd_sync_organisations,
  public.smd_sync_memberships,
  public.smd_sync_devices,
  public.smd_sync_events TO authenticated;

ALTER TABLE public.smd_sync_organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_sync_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_sync_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_sync_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smd_sync_events ENABLE ROW LEVEL SECURITY;

-- Avoid recursively querying memberships in a membership policy.
CREATE POLICY smd_sync_membership_self
  ON public.smd_sync_memberships FOR SELECT TO authenticated
  USING(user_id=(SELECT auth.uid()));
CREATE POLICY smd_sync_organisations_read
  ON public.smd_sync_organisations FOR SELECT TO authenticated
  USING(EXISTS (
    SELECT 1 FROM public.smd_sync_memberships m
    WHERE m.organisation_id=id AND m.user_id=(SELECT auth.uid()) AND m.active
  ));
CREATE POLICY smd_sync_device_self
  ON public.smd_sync_devices FOR SELECT TO authenticated
  USING(owner_id=(SELECT auth.uid()) AND EXISTS(
    SELECT 1 FROM public.smd_sync_memberships m
    WHERE m.organisation_id=smd_sync_devices.organisation_id
      AND m.user_id=(SELECT auth.uid()) AND m.active
  ));
CREATE POLICY smd_sync_events_read
  ON public.smd_sync_events FOR SELECT TO authenticated
  USING(EXISTS (
    SELECT 1 FROM public.smd_sync_memberships m
    WHERE m.organisation_id=smd_sync_events.organisation_id
      AND m.user_id=(SELECT auth.uid()) AND m.active
  ));

-- Only a signed-in, active member can enrol their own device. The device
-- cannot be moved between organisations or owners by a second caller.
CREATE FUNCTION public.smd_sync_register_device(
  p_organisation_id uuid,p_device_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
        v_session_text text := (SELECT auth.jwt()->>'session_id');
        v_owner uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
  -- A signed-out but unexpired JWT must NOT enrol a new device.
  IF v_session_text IS NULL OR
     v_session_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}
  IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid AND active
  ) THEN RAISE EXCEPTION 'Not a member of this organisation' USING ERRCODE='42501'; END IF;
  INSERT INTO public.smd_sync_devices(organisation_id,device_id,owner_id)
    VALUES(p_organisation_id,p_device_id,v_uid)
    ON CONFLICT(organisation_id,device_id) DO NOTHING;
  SELECT owner_id INTO v_owner FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id AND active;
  IF v_owner IS DISTINCT FROM v_uid
    THEN RAISE EXCEPTION 'Device belongs to another member or is revoked' USING ERRCODE='42501';
  END IF;
  RETURN true;
END;
$$;

-- Definer is necessary because there is intentionally NO table INSERT
-- or UPDATE grant to authenticated. Explicit auth checks and narrow
-- event validation replace implicit RLS for this one callable operation.
CREATE FUNCTION public.smd_sync_append_audit(
 p_organisation_id uuid,p_event_id uuid,p_device_id uuid,
 p_payload jsonb
) RETURNS TABLE(sequence bigint,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
        v_session_text text := (SELECT auth.jwt()->>'session_id');
        v_last bigint;
        v_old public.smd_sync_events%ROWTYPE;
        v_source text;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 -- Reject replay of previously signed JWTs whose Auth session was revoked.
 IF v_session_text IS NULL OR
    v_session_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid
      AND active AND role IN ('ADMIN','STOCK_OPERATOR')
 ) THEN RAISE EXCEPTION 'Not authorised to sync this business' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id
      AND owner_id=v_uid AND active
 ) THEN RAISE EXCEPTION 'Device is not registered for this business' USING ERRCODE='42501'; END IF;
 v_source := p_payload->>'source';
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR pg_column_size(p_payload)>2048
    OR v_source IS NULL
    OR v_source NOT IN ('inventory_events','stone_packet_events',
      'bullion_events','karigar_production_vouchers','manufacturing_qc_events')
    OR p_payload->>'local_event_id' IS NULL
    OR p_payload->>'local_event_id' !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 THEN RAISE EXCEPTION 'Unsupported audit manifest' USING ERRCODE='22023'; END IF;

 -- Lock serializes sequence assignment and idempotent replays.
 SELECT h.last_sequence INTO v_last
 FROM public.smd_sync_heads h
 WHERE h.organisation_id=p_organisation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business is not provisioned for sync' USING ERRCODE='42501'; END IF;
 SELECT e.* INTO v_old FROM public.smd_sync_events e
 WHERE e.organisation_id=p_organisation_id AND e.event_id=p_event_id;
 IF FOUND THEN
   IF v_old.relay_user_id<>v_uid OR v_old.device_id<>p_device_id
      OR v_old.kind<>'AUDIT_NOTICE_V1' OR v_old.payload<>p_payload
   THEN RAISE EXCEPTION 'Event ID reused with conflicting content' USING ERRCODE='23505'; END IF;
   sequence:=v_old.sequence;replayed:=true;RETURN NEXT;RETURN;
 END IF;
 UPDATE public.smd_sync_heads
    SET last_sequence=v_last+1 WHERE organisation_id=p_organisation_id;
 INSERT INTO public.smd_sync_events(
   organisation_id,sequence,event_id,device_id,relay_user_id,kind,payload)
 VALUES(p_organisation_id,v_last+1,p_event_id,p_device_id,v_uid,
   'AUDIT_NOTICE_V1',p_payload);
 sequence:=v_last+1;replayed:=false;RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.smd_sync_block_mutation() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  TO authenticated;

-- Cloud organisation membership must be provisioned by a trusted backend
-- after binding the preexisting local organisation UUID to a Supabase Auth
-- user. Do not grant clients CREATE/UPDATE privileges on memberships.
COMMIT;
 OR
     NOT EXISTS (SELECT 1 FROM auth.sessions s
        WHERE s.id=v_session_text::uuid AND s.user_id=v_uid)
  THEN RAISE EXCEPTION 'Cloud Auth session is no longer active'
    USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid AND active
  ) THEN RAISE EXCEPTION 'Not a member of this organisation' USING ERRCODE='42501'; END IF;
  INSERT INTO public.smd_sync_devices(organisation_id,device_id,owner_id)
    VALUES(p_organisation_id,p_device_id,v_uid)
    ON CONFLICT(organisation_id,device_id) DO NOTHING;
  SELECT owner_id INTO v_owner FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id AND active;
  IF v_owner IS DISTINCT FROM v_uid
    THEN RAISE EXCEPTION 'Device belongs to another member or is revoked' USING ERRCODE='42501';
  END IF;
  RETURN true;
END;
$$;

-- Definer is necessary because there is intentionally NO table INSERT
-- or UPDATE grant to authenticated. Explicit auth checks and narrow
-- event validation replace implicit RLS for this one callable operation.
CREATE FUNCTION public.smd_sync_append_audit(
 p_organisation_id uuid,p_event_id uuid,p_device_id uuid,
 p_payload jsonb
) RETURNS TABLE(sequence bigint,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
        v_last bigint;
        v_old public.smd_sync_events%ROWTYPE;
        v_source text;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid
      AND active AND role IN ('ADMIN','STOCK_OPERATOR')
 ) THEN RAISE EXCEPTION 'Not authorised to sync this business' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id
      AND owner_id=v_uid AND active
 ) THEN RAISE EXCEPTION 'Device is not registered for this business' USING ERRCODE='42501'; END IF;
 v_source := p_payload->>'source';
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR pg_column_size(p_payload)>2048
    OR v_source IS NULL
    OR v_source NOT IN ('inventory_events','stone_packet_events',
      'bullion_events','karigar_production_vouchers','manufacturing_qc_events')
    OR p_payload->>'local_event_id' IS NULL
    OR p_payload->>'local_event_id' !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 THEN RAISE EXCEPTION 'Unsupported audit manifest' USING ERRCODE='22023'; END IF;

 -- Lock serializes sequence assignment and idempotent replays.
 SELECT h.last_sequence INTO v_last
 FROM public.smd_sync_heads h
 WHERE h.organisation_id=p_organisation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business is not provisioned for sync' USING ERRCODE='42501'; END IF;
 SELECT e.* INTO v_old FROM public.smd_sync_events e
 WHERE e.organisation_id=p_organisation_id AND e.event_id=p_event_id;
 IF FOUND THEN
   IF v_old.relay_user_id<>v_uid OR v_old.device_id<>p_device_id
      OR v_old.kind<>'AUDIT_NOTICE_V1' OR v_old.payload<>p_payload
   THEN RAISE EXCEPTION 'Event ID reused with conflicting content' USING ERRCODE='23505'; END IF;
   sequence:=v_old.sequence;replayed:=true;RETURN NEXT;RETURN;
 END IF;
 UPDATE public.smd_sync_heads
    SET last_sequence=v_last+1 WHERE organisation_id=p_organisation_id;
 INSERT INTO public.smd_sync_events(
   organisation_id,sequence,event_id,device_id,relay_user_id,kind,payload)
 VALUES(p_organisation_id,v_last+1,p_event_id,p_device_id,v_uid,
   'AUDIT_NOTICE_V1',p_payload);
 sequence:=v_last+1;replayed:=false;RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.smd_sync_block_mutation() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  TO authenticated;

-- Cloud organisation membership must be provisioned by a trusted backend
-- after binding the preexisting local organisation UUID to a Supabase Auth
-- user. Do not grant clients CREATE/UPDATE privileges on memberships.
COMMIT;
 OR
    NOT EXISTS (SELECT 1 FROM auth.sessions s
       WHERE s.id=v_session_text::uuid AND s.user_id=v_uid)
 THEN RAISE EXCEPTION 'Cloud Auth session is no longer active'
   USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid
      AND active AND role IN ('ADMIN','STOCK_OPERATOR')
 ) THEN RAISE EXCEPTION 'Not authorised to sync this business' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id
      AND owner_id=v_uid AND active
 ) THEN RAISE EXCEPTION 'Device is not registered for this business' USING ERRCODE='42501'; END IF;
 v_source := p_payload->>'source';
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR pg_column_size(p_payload)>2048
    OR v_source IS NULL
    OR v_source NOT IN ('inventory_events','stone_packet_events',
      'bullion_events','karigar_production_vouchers','manufacturing_qc_events')
    OR p_payload->>'local_event_id' IS NULL
    OR p_payload->>'local_event_id' !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 THEN RAISE EXCEPTION 'Unsupported audit manifest' USING ERRCODE='22023'; END IF;

 -- Lock serializes sequence assignment and idempotent replays.
 SELECT h.last_sequence INTO v_last
 FROM public.smd_sync_heads h
 WHERE h.organisation_id=p_organisation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business is not provisioned for sync' USING ERRCODE='42501'; END IF;
 SELECT e.* INTO v_old FROM public.smd_sync_events e
 WHERE e.organisation_id=p_organisation_id AND e.event_id=p_event_id;
 IF FOUND THEN
   IF v_old.relay_user_id<>v_uid OR v_old.device_id<>p_device_id
      OR v_old.kind<>'AUDIT_NOTICE_V1' OR v_old.payload<>p_payload
   THEN RAISE EXCEPTION 'Event ID reused with conflicting content' USING ERRCODE='23505'; END IF;
   sequence:=v_old.sequence;replayed:=true;RETURN NEXT;RETURN;
 END IF;
 UPDATE public.smd_sync_heads
    SET last_sequence=v_last+1 WHERE organisation_id=p_organisation_id;
 INSERT INTO public.smd_sync_events(
   organisation_id,sequence,event_id,device_id,relay_user_id,kind,payload)
 VALUES(p_organisation_id,v_last+1,p_event_id,p_device_id,v_uid,
   'AUDIT_NOTICE_V1',p_payload);
 sequence:=v_last+1;replayed:=false;RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.smd_sync_block_mutation() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  TO authenticated;

-- Cloud organisation membership must be provisioned by a trusted backend
-- after binding the preexisting local organisation UUID to a Supabase Auth
-- user. Do not grant clients CREATE/UPDATE privileges on memberships.
COMMIT;
 OR
     NOT EXISTS (SELECT 1 FROM auth.sessions s
        WHERE s.id=v_session_text::uuid AND s.user_id=v_uid)
  THEN RAISE EXCEPTION 'Cloud Auth session is no longer active'
    USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid AND active
  ) THEN RAISE EXCEPTION 'Not a member of this organisation' USING ERRCODE='42501'; END IF;
  INSERT INTO public.smd_sync_devices(organisation_id,device_id,owner_id)
    VALUES(p_organisation_id,p_device_id,v_uid)
    ON CONFLICT(organisation_id,device_id) DO NOTHING;
  SELECT owner_id INTO v_owner FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id AND active;
  IF v_owner IS DISTINCT FROM v_uid
    THEN RAISE EXCEPTION 'Device belongs to another member or is revoked' USING ERRCODE='42501';
  END IF;
  RETURN true;
END;
$$;

-- Definer is necessary because there is intentionally NO table INSERT
-- or UPDATE grant to authenticated. Explicit auth checks and narrow
-- event validation replace implicit RLS for this one callable operation.
CREATE FUNCTION public.smd_sync_append_audit(
 p_organisation_id uuid,p_event_id uuid,p_device_id uuid,
 p_payload jsonb
) RETURNS TABLE(sequence bigint,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
        v_last bigint;
        v_old public.smd_sync_events%ROWTYPE;
        v_source text;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_memberships
    WHERE organisation_id=p_organisation_id AND user_id=v_uid
      AND active AND role IN ('ADMIN','STOCK_OPERATOR')
 ) THEN RAISE EXCEPTION 'Not authorised to sync this business' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.smd_sync_devices
    WHERE organisation_id=p_organisation_id AND device_id=p_device_id
      AND owner_id=v_uid AND active
 ) THEN RAISE EXCEPTION 'Device is not registered for this business' USING ERRCODE='42501'; END IF;
 v_source := p_payload->>'source';
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR pg_column_size(p_payload)>2048
    OR v_source IS NULL
    OR v_source NOT IN ('inventory_events','stone_packet_events',
      'bullion_events','karigar_production_vouchers','manufacturing_qc_events')
    OR p_payload->>'local_event_id' IS NULL
    OR p_payload->>'local_event_id' !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 THEN RAISE EXCEPTION 'Unsupported audit manifest' USING ERRCODE='22023'; END IF;

 -- Lock serializes sequence assignment and idempotent replays.
 SELECT h.last_sequence INTO v_last
 FROM public.smd_sync_heads h
 WHERE h.organisation_id=p_organisation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business is not provisioned for sync' USING ERRCODE='42501'; END IF;
 SELECT e.* INTO v_old FROM public.smd_sync_events e
 WHERE e.organisation_id=p_organisation_id AND e.event_id=p_event_id;
 IF FOUND THEN
   IF v_old.relay_user_id<>v_uid OR v_old.device_id<>p_device_id
      OR v_old.kind<>'AUDIT_NOTICE_V1' OR v_old.payload<>p_payload
   THEN RAISE EXCEPTION 'Event ID reused with conflicting content' USING ERRCODE='23505'; END IF;
   sequence:=v_old.sequence;replayed:=true;RETURN NEXT;RETURN;
 END IF;
 UPDATE public.smd_sync_heads
    SET last_sequence=v_last+1 WHERE organisation_id=p_organisation_id;
 INSERT INTO public.smd_sync_events(
   organisation_id,sequence,event_id,device_id,relay_user_id,kind,payload)
 VALUES(p_organisation_id,v_last+1,p_event_id,p_device_id,v_uid,
   'AUDIT_NOTICE_V1',p_payload);
 sequence:=v_last+1;replayed:=false;RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.smd_sync_block_mutation() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_register_device(uuid,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)
  TO authenticated;

-- Cloud organisation membership must be provisioned by a trusted backend
-- after binding the preexisting local organisation UUID to a Supabase Auth
-- user. Do not grant clients CREATE/UPDATE privileges on memberships.
COMMIT;
