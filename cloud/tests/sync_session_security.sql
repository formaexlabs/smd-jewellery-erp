-- DISPOSABLE SMD SUPABASE STAGING ONLY.
-- Read-only SQL catalog preflight; does not create fixtures or mutate records.
-- Apply cloud/smd_sync_foundation.sql in an isolated Supabase branch first.
BEGIN;
DO $verify$
DECLARE
  fn text;
  ident regprocedure;
  is_definer boolean;
  saved_path text[];
  body text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.smd_sync_register_device(uuid,uuid)',
    'public.smd_sync_append_audit(uuid,uuid,uuid,jsonb)'
  ]
  LOOP
    ident := to_regprocedure(fn);
    IF ident IS NULL THEN
      RAISE EXCEPTION 'Required staged cloud RPC missing: %',fn;
    END IF;
    SELECT prosecdef,proconfig,prosrc
      INTO is_definer,saved_path,body FROM pg_catalog.pg_proc WHERE oid=ident;
    IF is_definer IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Cloud RPC must use reviewed privileged function: %',fn;
    END IF;
    IF NOT ('search_path=""'=ANY(coalesce(saved_path,ARRAY[]::text[])) OR
            'search_path='=ANY(coalesce(saved_path,ARRAY[]::text[]))) THEN
      RAISE EXCEPTION 'Cloud RPC search_path must be explicitly empty: %',fn;
    END IF;
    IF position('session_id' IN body)=0 OR
       position('auth.sessions' IN body)=0 OR
       position('v_session_text::uuid' IN body)=0 OR
       position('smd_sync_memberships' IN body)=0 THEN
      RAISE EXCEPTION 'Cloud RPC missing active-session / tenant guard: %',fn;
    END IF;
    IF has_function_privilege('anon',ident,'EXECUTE') OR
       NOT has_function_privilege('authenticated',ident,'EXECUTE') THEN
      RAISE EXCEPTION 'Incorrect cloud RPC execution grants: %',fn;
    END IF;
  END LOOP;

  -- The narrow lost-ACK recovery RPC must expose ONLY the status of
  -- the caller's ORIGINAL JWT session, with no arbitrary user ID argument.
  ident := to_regprocedure('public.smd_sync_current_session_active()');
  IF ident IS NULL THEN
    RAISE EXCEPTION 'Missing staged original-session recovery RPC';
  END IF;
  SELECT prosecdef,proconfig,prosrc
    INTO is_definer,saved_path,body FROM pg_catalog.pg_proc WHERE oid=ident;
  IF is_definer IS DISTINCT FROM true OR
    NOT ('search_path=""'=ANY(coalesce(saved_path,ARRAY[]::text[])) OR
         'search_path='=ANY(coalesce(saved_path,ARRAY[]::text[]))) OR
    position('auth.sessions' IN body)=0 OR
    position('auth.uid()' IN body)=0 OR
    position('session_id' IN body)=0 OR
    position('v_session::uuid' IN body)=0 OR
    has_function_privilege('anon',ident,'EXECUTE') OR
    NOT has_function_privilege('authenticated',ident,'EXECUTE') THEN
    RAISE EXCEPTION 'Unsafe original-session status RPC or grants';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public'
      AND c.relname IN (
       'smd_sync_organisations','smd_sync_memberships',
       'smd_sync_devices','smd_sync_heads','smd_sync_events')
      AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'SMD cloud sync table without RLS';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public'
      AND c.relname IN (
       'smd_sync_organisations','smd_sync_memberships',
       'smd_sync_devices','smd_sync_heads','smd_sync_events')
      AND c.relkind IN ('r','p')
      AND (
        has_table_privilege('anon',c.oid,'SELECT') OR
        has_table_privilege('anon',c.oid,'INSERT') OR
        has_table_privilege('anon',c.oid,'UPDATE') OR
        has_table_privilege('anon',c.oid,'DELETE') OR
        has_table_privilege('authenticated',c.oid,'INSERT') OR
        has_table_privilege('authenticated',c.oid,'UPDATE') OR
        has_table_privilege('authenticated',c.oid,'DELETE')
      )
  ) THEN
    RAISE EXCEPTION 'Cloud sync base tables have unsafe client grants';
  END IF;

  RAISE NOTICE 'SMD cloud RPC session and grants catalog preflight passed';
END;
$verify$;
ROLLBACK;
