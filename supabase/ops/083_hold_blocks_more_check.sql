-- Read-only check for migration 083 (run in the SQL editor after applying it).
-- Changes nothing. Expected: 3 trigger rows, enabled ('O'), with the WHEN filters
-- shown; the function is SECURITY DEFINER with search_path pinned and has no
-- EXECUTE for PUBLIC / anon / authenticated.

-- 1. The three triggers.
SELECT c.relname AS table_name, t.tgname AS trigger_name, t.tgenabled,
       pg_get_triggerdef(t.oid) AS definition
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
 WHERE NOT t.tgisinternal
   AND t.tgname IN ('pending_handover_items_hold_block', 'checklist_responses_hold_block', 'machine_attachments_hold_block')
 ORDER BY 1;

-- 2. The function: SECURITY DEFINER, search_path, privileges.
SELECT p.proname, p.prosecdef AS security_definer, p.proconfig,
       has_function_privilege('anon',          p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_exec
  FROM pg_proc p
 WHERE p.oid = 'public.machine_hold_block_write()'::regprocedure;

-- 3. Machines on hold right now (the rows the triggers will protect).
SELECT id, bom_key, serial_no, stage, hold_reason, hold_at
  FROM public.machine_log
 WHERE hold_active
 ORDER BY hold_at DESC NULLS LAST;

-- 4. Probe (nothing is committed: the block ends with RAISE EXCEPTION).
--    Replace 0 with the id of a held machine from query 3 before running.
-- DO $$
-- DECLARE v_mid bigint := 0; v_res text;
-- BEGIN
--   PERFORM set_config('request.jwt.claim.sub', (SELECT id::text FROM public.users WHERE status='active' LIMIT 1), true);
--   PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
--   SET LOCAL ROLE authenticated;
--   BEGIN
--     INSERT INTO public.machine_attachments (machine_id, department, kind, storage_path) VALUES (v_mid, 'x', 'document', 'probe');
--     v_res := 'NOT refused';
--   EXCEPTION WHEN OTHERS THEN v_res := SQLSTATE || ' ' || SQLERRM;
--   END;
--   RAISE EXCEPTION 'probe result (rolled back): %', v_res;
-- END $$;
