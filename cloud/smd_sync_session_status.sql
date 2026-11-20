-- STAGING ONLY: install AFTER smd_sync_foundation.sql in a disposable
-- Supabase project. Do not alter existing customer Auth sessions or records.
BEGIN;
CREATE FUNCTION public.smd_sync_current_session_active()
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE v_uid uuid := (SELECT auth.uid());
        v_session text := (SELECT auth.jwt()->>'session_id');
BEGIN
 IF v_uid IS NULL OR v_session IS NULL OR
    v_session !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 THEN RAISE EXCEPTION 'A valid signed Supabase session is required'
  USING ERRCODE='42501'; END IF;
 -- The caller can only query whether THEIR OWN JWT session still
 -- exists. No other user's session metadata is exposed.
 RETURN EXISTS(
  SELECT 1 FROM auth.sessions s
  WHERE s.id=v_session::uuid AND s.user_id=v_uid
 );
END;
$$;
REVOKE ALL ON FUNCTION public.smd_sync_current_session_active()
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.smd_sync_current_session_active()
 TO authenticated;
COMMENT ON FUNCTION public.smd_sync_current_session_active() IS
 'Read-only authenticated original JWT session existence; false means session revoked. Does not create, delete or modify any Auth record.';
COMMIT;
