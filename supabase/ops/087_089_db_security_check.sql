-- Check for migrations 087 / 088 / 089 (run in the SQL editor after applying them).
-- Part 1 is read-only. Part 2 impersonates existing users inside DO blocks that
-- always end with RAISE EXCEPTION, so every write is rolled back (nothing is
-- committed; only sequence numbers are used up). It creates and edits no user.
-- The result of each probe is in the error text ("PROBE (rolled back): …").

-- ── Part 1: shape ──────────────────────────────────────────────────────────
SELECT p.proname, p.prosecdef AS security_definer, p.proconfig,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_exec
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('stock_increase_allowed', 'stock_movements_increase_guard', 'is_production_head',
                     'audit_row_in_departments', 'machine_log_stamp_creator', 'machine_log_serial_guard')
 ORDER BY 1;
SELECT tgname, tgrelid::regclass FROM pg_trigger
 WHERE tgname IN ('stock_movements_increase_guard', 'machine_log_stamp_creator', 'machine_log_serial_guard');
SELECT tablename, policyname, permissive, cmd, roles FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('audit_log', 'machine_log') ORDER BY 1, 2;

-- ── Part 2: probes (each rolls back) ───────────────────────────────────────
-- 087: dept_staff positive production_issue refused, negative works, own undo works,
-- Super Admin positive works. Uses the first item with stock >= 2.
DO $$
DECLARE v_dept uuid; v_sa uuid; v_code text; v_before numeric; r1 text; r2 text; r3 text; r4 text; r5 text;
BEGIN
  SELECT id INTO v_dept FROM public.users WHERE role_key = 'dept_staff' AND status = 'active' ORDER BY id LIMIT 1;
  SELECT id INTO v_sa   FROM public.users WHERE role_key = 'super_admin' AND status = 'active' ORDER BY id LIMIT 1;
  SELECT code, stock INTO v_code, v_before FROM public.items WHERE stock >= 2 ORDER BY code LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dept, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_dept::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.record_stock_movement(v_code, 'production_issue', 1000); r1 := 'ACCEPTED'; EXCEPTION WHEN OTHERS THEN r1 := 'REFUSED ' || SQLSTATE; END;
  BEGIN PERFORM public.record_stock_movement(v_code, 'production_issue', -1);   r2 := 'ACCEPTED'; EXCEPTION WHEN OTHERS THEN r2 := 'REFUSED ' || SQLSTATE; END;
  BEGIN PERFORM public.record_stock_movement(v_code, 'production_issue', 1);    r3 := 'ACCEPTED'; EXCEPTION WHEN OTHERS THEN r3 := 'REFUSED ' || SQLSTATE; END;
  BEGIN PERFORM public.record_stock_movement(v_code, 'production_issue', 1);    r4 := 'ACCEPTED'; EXCEPTION WHEN OTHERS THEN r4 := 'REFUSED ' || SQLSTATE; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sa, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_sa::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.record_stock_movement(v_code, 'purchase_in', 3); r5 := 'ACCEPTED'; EXCEPTION WHEN OTHERS THEN r5 := 'REFUSED ' || SQLSTATE; END;
  RESET ROLE;
  RAISE EXCEPTION 'PROBE (rolled back) 087 item % start %: dept +1000=% | dept -1=% | dept undo +1=% | dept extra +1=% | super admin purchase_in +3=% | end %',
    v_code, v_before, r1, r2, r3, r4, r5, (SELECT stock FROM public.items WHERE code = v_code);
END $$;
-- Expected: REFUSED 42501 | ACCEPTED | ACCEPTED | REFUSED 42501 | ACCEPTED | end = start + 3.

-- 088: Production Head audit visibility vs Super Admin.
DO $$
DECLARE v_ph uuid; v_sa uuid; n_ph bigint; n_ph_own bigint; n_sa bigint; deps text[];
BEGIN
  SELECT id, departments INTO v_ph, deps FROM public.users WHERE role_key = 'Production Head' AND status = 'active' ORDER BY id LIMIT 1;
  SELECT id INTO v_sa FROM public.users WHERE role_key = 'super_admin' AND status = 'active' ORDER BY id LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ph, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_ph::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*), count(*) FILTER (WHERE user_id = v_ph) INTO n_ph, n_ph_own FROM public.audit_log;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_sa, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_sa::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n_sa FROM public.audit_log;
  RESET ROLE;
  RAISE EXCEPTION 'PROBE (rolled back) 088: Production Head (departments %) sees % rows (% his own); Super Admin sees %; table has %',
    deps, n_ph, n_ph_own, n_sa, (SELECT count(*) FROM public.audit_log);
END $$;
-- Expected: Production Head count < Super Admin count; with no departments it equals his own rows.
