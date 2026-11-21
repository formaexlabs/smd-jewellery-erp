-- STAGING ONLY: verify structural cloud stock recovery isolation after
-- cloud/smd_sync_foundation.sql,
-- cloud/smd_stock_command_pilot.sql and
-- cloud/smd_stock_operation_lookup.sql are applied, in order.
-- This test reads PostgreSQL system catalog only; it makes no data changes.
-- Execute on an isolated Supabase test project with a privileged SQL role.
BEGIN;
DO $audit$
DECLARE
 v_public boolean;
 v_private boolean;
 v_search_path text[];
BEGIN
 SELECT p.prosecdef,p.proconfig INTO STRICT v_public,v_search_path
 FROM pg_proc p
 WHERE p.oid='public.smd_pilot_stock_operation_status(uuid,uuid,uuid)'::regprocedure;
 IF v_public IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'Exposed stock lookup must be SECURITY INVOKER';
 END IF;
 IF NOT (coalesce(v_search_path,ARRAY[]::text[]) &&
      ARRAY['search_path=','search_path=""']::text[]) THEN
  RAISE EXCEPTION 'Public wrapper must pin an empty search path';
 END IF;
 SELECT p.prosecdef,p.proconfig INTO STRICT v_private,v_search_path
 FROM pg_proc p
 WHERE p.oid='smd_internal.read_stock_operation(uuid,uuid,uuid)'::regprocedure;
 IF v_private IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Privileged stock lookup must remain private';
 END IF;
 IF NOT (coalesce(v_search_path,ARRAY[]::text[]) &&
      ARRAY['search_path=','search_path=""']::text[]) THEN
  RAISE EXCEPTION 'Privileged lookup must pin an empty search path';
 END IF;
 IF has_function_privilege('anon',
   'public.smd_pilot_stock_operation_status(uuid,uuid,uuid)','EXECUTE') OR
    has_function_privilege('anon',
   'smd_internal.read_stock_operation(uuid,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Anonymous cloud operation lookup is exposed';
 END IF;
 IF NOT has_function_privilege('authenticated',
   'public.smd_pilot_stock_operation_status(uuid,uuid,uuid)','EXECUTE') OR
    NOT has_function_privilege('authenticated',
   'smd_internal.read_stock_operation(uuid,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Authenticated API lookup grant is missing';
 END IF;
 IF has_table_privilege('authenticated',
   'public.smd_pilot_stock_operations','SELECT') OR
    has_table_privilege('anon',
   'public.smd_pilot_stock_operations','SELECT')
 THEN RAISE EXCEPTION 'Raw cloud operation receipts must never be exposed';
 END IF;
 IF EXISTS (
   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public'
    AND c.relname IN ('smd_pilot_stock_items','smd_pilot_stock_events',
                     'smd_pilot_stock_operations','smd_pilot_stock_heads')
    AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
 ) THEN RAISE EXCEPTION 'Pilot stock RLS is disabled';
 END IF;
 RAISE NOTICE 'SMD cloud operation catalog privilege checks passed';
END;
$audit$;
ROLLBACK;
