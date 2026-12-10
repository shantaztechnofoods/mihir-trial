-- Read-only check for migration 084 (run in the SQL editor after applying it).
-- Changes nothing. Expected: one function row, SECURITY DEFINER, search_path
-- pinned, no EXECUTE for anon, EXECUTE for authenticated (the function itself
-- refuses everyone but an active super_admin).

-- 1. The function: SECURITY DEFINER, search_path, privileges.
SELECT p.proname, p.prosecdef AS security_definer, p.proconfig,
       has_function_privilege('anon',          p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_exec
  FROM pg_proc p
 WHERE p.oid = 'public.correct_critical_serial(bigint,text,bigint,text,text,text,text)'::regprocedure;

-- 2. outward_log still has no UPDATE policy (the function is the only edit path).
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'outward_log' ORDER BY 1;

-- 3. Corrections made so far (who, old → new, machine, reason).
SELECT ts, user_name, item_code, serial_no AS machine_serial, old_value->>'serial' AS old_serial,
       new_value->>'serial' AS new_serial, details->>'source' AS source, details->>'reason' AS reason
  FROM public.audit_log
 WHERE type = 'critical_serial_corrected'
 ORDER BY ts DESC
 LIMIT 50;
