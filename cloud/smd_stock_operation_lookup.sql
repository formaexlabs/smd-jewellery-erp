-- Phase 9 (STAGED): read-only recovery of possibly committed pilot stock
-- operations. Apply ONLY to an isolated development Supabase project, AFTER
-- cloud/smd_stock_command_pilot.sql. This migration is NOT deployed.
--
-- No table GRANT SELECT is added. In particular, end users cannot inspect
-- another operator's operation receipt via the Data API.
BEGIN;
-- Privileged reader is private, not directly exposed by the Data API.
CREATE FUNCTION smd_internal.read_stock_operation(
 p_organisation_id uuid,p_device_id uuid,p_operation_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE
 v_user uuid := (SELECT auth.uid());
 v_session_text text := (SELECT auth.jwt()->>'session_id');
 v_receipt jsonb;
BEGIN
 IF v_user IS NULL OR p_organisation_id IS NULL OR
    p_device_id IS NULL OR p_operation_id IS NULL
 THEN
  RAISE EXCEPTION 'Authenticated SMD operation lookup required'
   USING ERRCODE='42501';
 END IF;
 -- Do not accept previously signed JWTs for sessions that have since ended.
 IF v_session_text IS NULL OR
    v_session_text !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 THEN
  RAISE EXCEPTION 'Current cloud session is invalid'
    USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(
   SELECT 1 FROM auth.sessions s
   WHERE s.id=v_session_text::uuid AND s.user_id=v_user
 ) THEN
   RAISE EXCEPTION 'Cloud session was revoked'
     USING ERRCODE='42501';
 END IF;

 -- Read-only status is permissible after a legitimate operator's role
 -- becomes VIEWER, but not after membership deactivation.
 IF NOT EXISTS(
   SELECT 1 FROM public.smd_sync_memberships m
   WHERE m.organisation_id=p_organisation_id AND m.user_id=v_user AND m.active
 ) THEN
   RAISE EXCEPTION 'Not a current member of this SMD business'
     USING ERRCODE='42501';
 END IF;

 -- An archived/device-revoked operator can inspect an operation THEY
 -- originally submitted, but not another person's or another device's.
 -- No client-supplied actor ID or JWT user_metadata is trusted.
 SELECT o.result INTO v_receipt
 FROM public.smd_pilot_stock_operations o
 WHERE o.organisation_id=p_organisation_id
   AND o.operation_id=p_operation_id
   AND o.actor_user_id=v_user
   AND o.device_id=p_device_id;

 -- NULL means "no matching committed operation visible", not "rejected".
 RETURN v_receipt;
END;
$$;

-- Public RPC is an invoker wrapper, with all privileged SQL private.
CREATE FUNCTION public.smd_pilot_stock_operation_status(
 p_organisation_id uuid,p_device_id uuid,p_operation_id uuid
) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $$
 SELECT smd_internal.read_stock_operation(
  p_organisation_id,p_device_id,p_operation_id
 );
$$;
REVOKE ALL ON FUNCTION smd_internal.read_stock_operation(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.smd_pilot_stock_operation_status(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION smd_internal.read_stock_operation(uuid,uuid,uuid)
 TO authenticated;
GRANT EXECUTE ON FUNCTION public.smd_pilot_stock_operation_status(uuid,uuid,uuid)
 TO authenticated;
COMMENT ON FUNCTION public.smd_pilot_stock_operation_status(uuid,uuid,uuid) IS
 'Invoker-only API; private helper validates original actor, tenant, device and live session; NULL never proves rejection.';
COMMIT;
