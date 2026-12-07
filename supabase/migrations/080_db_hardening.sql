-- ─────────────────────────────────────────────────────────────────────────────
-- 080 — DB hardening (review C-db, items 1, 2, 3, 5, 8; item 7 is Edge Function code)
--
--   A. (#1) purchase_orders status guard. A browser user (PostgREST role
--      authenticated / anon) can no longer:
--        * move a RECEIVED PO back to any other status (re-opening it let
--          receive_po add the stock a second time) — Super Admin only, for the
--          existing "Receive Reversed" flow;
--        * set a PO to "received" (or insert one as "received") directly,
--          which marked it received WITHOUT adding stock. "received" is set
--          only inside receive_po() (SECURITY DEFINER, runs as owner, so the
--          trigger lets it through), by the service role, or by migrations.
--   B. (#2) fulfil_pending_on_inward(): the same pending id listed twice in
--      p_fulfilments is refused (before: both elements were checked against the
--      unchanged pending_qty and the stock was issued twice). Same signature,
--      same grants; nothing else in the function changes.
--   C. (#3) stock_movements: no direct INSERT from the API roles. The client
--      only SELECTs this table (src/stores/stockMovementsStore.js); every write
--      goes through record_stock_movement() (SECURITY DEFINER). 074 already
--      revoked the grant; this drops the leftover 012 INSERT policy and repeats
--      the revoke so the state is right whichever migrations ran.
--   D. (#5) CHECK constraints: quantities can never go below zero. Added
--      NOT VALID (new and updated rows are checked at once, no full-table scan
--      under an exclusive lock), then VALIDATEd in a separate step ONLY when a
--      pre-check SELECT finds zero violating rows. If old rows violate, the
--      constraint stays NOT VALID (still enforced for new writes) and a WARNING
--      names the count — run /hardening/080-precheck.sql first to see them.
--   E. (#8) admin_cleanup_machines(): Super Admin only (was super_admin OR
--      machines.configDept, which Admin holds). EXECUTE stays revoked from the
--      API roles exactly as 053 left it (Data Cleanup is switched off); the
--      body is otherwise unchanged.
--
-- Additive and safe to run twice: CREATE OR REPLACE, DROP TRIGGER/POLICY IF
-- EXISTS before CREATE, constraints added only when missing, VALIDATE is a
-- no-op on an already valid constraint. No table, column or data change.
-- Owner approval required before it is applied to any database.
-- ─────────────────────────────────────────────────────────────────────────────
SET lock_timeout = '5s';

BEGIN;

-- ═════════════════════════════════════════════════════════════════════════════
-- A. purchase_orders status guard (#1)
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.purchase_orders_status_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  -- receive_po() (SECURITY DEFINER -> current_user is the owner), the service
  -- role and migrations / SQL editor are not browser roles: let them through.
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'received' THEN
      RAISE EXCEPTION 'A purchase order becomes "received" only through Receive (stock is added there)'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.status = 'received' AND OLD.status IS DISTINCT FROM 'received' THEN
    RAISE EXCEPTION 'A purchase order becomes "received" only through Receive (stock is added there)'
      USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'received' AND NEW.status IS DISTINCT FROM 'received'
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a Super Admin can reverse a received purchase order'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purchase_orders_status_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS purchase_orders_status_guard ON public.purchase_orders;
CREATE TRIGGER purchase_orders_status_guard
  BEFORE INSERT OR UPDATE OF status ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.purchase_orders_status_guard();

-- ═════════════════════════════════════════════════════════════════════════════
-- B. fulfil_pending_on_inward: refuse duplicate pending ids (#2)
--    Body = 074 version + the duplicate check right after "Nothing to fulfil".
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.fulfil_pending_on_inward(p_item_code text, p_fulfilments jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_name   text;
  f        jsonb;
  v_id     bigint;
  v_qty    numeric;
  v_row    public.pending_log%ROWTYPE;
  v_total  numeric := 0;
  v_res    jsonb;
  v_rows   jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to fulfil pending stock' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_permission('inward', 'submit') OR public.has_permission('pending', 'fulfill')
          OR public.has_permission('pipeline', 'receive')) THEN
    RAISE EXCEPTION 'You do not have permission to fulfil pending stock' USING ERRCODE = '42501';
  END IF;
  IF p_fulfilments IS NULL OR jsonb_typeof(p_fulfilments) <> 'array' OR jsonb_array_length(p_fulfilments) = 0 THEN
    RAISE EXCEPTION 'Nothing to fulfil' USING ERRCODE = '22023';
  END IF;
  -- 080: every element must name a pending id, and each id only once. A missing
  -- id is not counted by count(DISTINCT ...), so it is refused here too.
  IF (SELECT count(DISTINCT (value ->> 'id')) FROM jsonb_array_elements(p_fulfilments))
     <> jsonb_array_length(p_fulfilments) THEN
    RAISE EXCEPTION 'The same pending entry is listed twice — refresh and try again' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;

  -- Lock in id order (no deadlock between two inwards of the same item).
  FOR f IN SELECT value FROM jsonb_array_elements(p_fulfilments) ORDER BY (value ->> 'id')::bigint LOOP
    v_id  := (f ->> 'id')::bigint;
    v_qty := COALESCE(NULLIF(f ->> 'qty', '')::numeric, 0);
    SELECT * INTO v_row FROM public.pending_log WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pending entry % no longer exists — refresh and try again', v_id USING ERRCODE = 'P0002';
    END IF;
    IF v_row.code <> p_item_code THEN
      RAISE EXCEPTION 'Pending entry % is for %, not %', v_id, v_row.code, p_item_code USING ERRCODE = '22023';
    END IF;
    IF v_qty <= 0 OR v_qty > v_row.pending_qty THEN
      RAISE EXCEPTION 'Pending entry %: only % still pending — refresh and try again', v_id, v_row.pending_qty USING ERRCODE = '22023';
    END IF;
    v_total := v_total + v_qty;
  END LOOP;

  PERFORM set_config('app.stock_rpc_caller', 'on', true);
  v_res := public.record_stock_movement(p_item_code, 'production_issue', -v_total, 'Auto-fulfill', NULL,
                                        'Auto-fulfill pending', v_uid, v_name);
  PERFORM set_config('app.stock_rpc_caller', 'off', true);

  FOR f IN SELECT value FROM jsonb_array_elements(p_fulfilments) LOOP
    v_id  := (f ->> 'id')::bigint;
    v_qty := (f ->> 'qty')::numeric;
    SELECT * INTO v_row FROM public.pending_log WHERE id = v_id;
    IF v_row.pending_qty - v_qty > 0 THEN
      UPDATE public.pending_log SET pending_qty = v_row.pending_qty - v_qty, issue_qty = COALESCE(v_row.issue_qty, 0) + v_qty
       WHERE id = v_id;
      v_rows := v_rows || jsonb_build_object('id', v_id, 'remaining', v_row.pending_qty - v_qty);
    ELSE
      DELETE FROM public.pending_log WHERE id = v_id;
      v_rows := v_rows || jsonb_build_object('id', v_id, 'remaining', 0);
    END IF;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'item_code', p_item_code, 'total', v_total,
                            'after_stock', v_res -> 'after_stock', 'rows', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.fulfil_pending_on_inward(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfil_pending_on_inward(text, jsonb) TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- C. stock_movements: no direct inserts from the API roles (#3)
-- ═════════════════════════════════════════════════════════════════════════════
DROP POLICY IF EXISTS stock_movements_insert ON public.stock_movements;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_movements FROM PUBLIC, anon, authenticated;
-- record_stock_movement() (SECURITY DEFINER, owner) keeps inserting; SELECT
-- (policy stock_movements_select) is unchanged.

-- ═════════════════════════════════════════════════════════════════════════════
-- D1. Quantity CHECK constraints, added NOT VALID (#5)
-- ═════════════════════════════════════════════════════════════════════════════
-- NULL passes a CHECK, so nullable columns keep working as before.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('items',           'items_stock_nonneg',              'stock >= 0'),
      ('items',           'items_reserved_stock_nonneg',     'reserved_stock >= 0'),
      ('stock_movements', 'stock_movements_after_nonneg',    'after_stock >= 0'),
      ('inward_log',      'inward_log_qty_nonneg',           'qty >= 0'),
      ('outward_log',     'outward_log_units_nonneg',        'units >= 0'),
      ('pending_log',     'pending_log_pending_qty_nonneg',  'pending_qty >= 0'),
      ('pending_log',     'pending_log_issue_qty_nonneg',    'issue_qty >= 0')
    ) AS t(tbl, con, expr)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = c.con AND conrelid = format('public.%I', c.tbl)::regclass) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (%s) NOT VALID', c.tbl, c.con, c.expr);
    END IF;
  END LOOP;
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- E. admin_cleanup_machines: Super Admin only (#8)
--    Body = 051 version; only the permission check changes.
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_cleanup_machines(p_keep_ids bigint[], p_execute boolean DEFAULT false, p_expected_ids bigint[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_user       record;
  v_machines   jsonb;
  v_counts     jsonb;
  v_serials    text[];
  v_ids        bigint[];
  n_m int; n_h int; n_p int; n_c int; n_r int; n_a int; n_o int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT id, username, full_name, role_key, status INTO v_user FROM public.users WHERE id = v_uid;
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'User not active' USING ERRCODE = '42501'; END IF;
  -- 080: Super Admin only (Admin holds machines.configDept and must not bulk-delete machines).
  IF NOT (v_user.role_key = 'super_admin' AND public.is_super_admin()) THEN
    RAISE EXCEPTION 'Only a Super Admin can run the machine data cleanup' USING ERRCODE = '42501';
  END IF;

  p_keep_ids := coalesce(p_keep_ids, '{}');
  SELECT array_agg(id), array_agg(serial_no) FILTER (WHERE serial_no IS NOT NULL AND serial_no <> '')
    INTO v_ids, v_serials
    FROM public.machine_log WHERE NOT (id = ANY(p_keep_ids));
  v_ids := coalesce(v_ids, '{}'); v_serials := coalesce(v_serials, '{}');

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'serial', serial_no, 'bom', bom_key, 'stage', stage, 'status', status, 'slot', rack_slot) ORDER BY id), '[]'::jsonb)
    INTO v_machines FROM public.machine_log WHERE id = ANY(v_ids);

  SELECT count(*) INTO n_m FROM public.machine_log WHERE id = ANY(v_ids);
  SELECT count(*) INTO n_h FROM public.handover_events WHERE machine_id = ANY(v_ids);
  SELECT count(*) INTO n_p FROM public.pending_handover_items WHERE machine_id = ANY(v_ids);
  SELECT count(*) INTO n_c FROM public.checklist_responses WHERE machine_id = ANY(v_ids);
  SELECT count(*) INTO n_r FROM public.department_ratings WHERE machine_id = ANY(v_ids);
  SELECT count(*) INTO n_a FROM public.machine_attachments WHERE machine_id = ANY(v_ids);
  SELECT count(*) INTO n_o FROM public.outward_log WHERE serial_no = ANY(v_serials);
  v_counts := jsonb_build_object('machine_log', n_m, 'handover_events', n_h, 'pending_handover_items', n_p,
                                 'checklist_responses', n_c, 'department_ratings', n_r, 'machine_attachments', n_a, 'outward_log', n_o);

  IF NOT p_execute THEN
    RETURN jsonb_build_object('mode', 'preview', 'keep_ids', to_jsonb(p_keep_ids), 'machines', v_machines, 'counts', v_counts);
  END IF;

  -- Execute: the function body is one transaction; any failure rolls back all of it.
  IF p_expected_ids IS NULL THEN
    RAISE EXCEPTION 'Preview required before cleanup' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_ids <@ p_expected_ids AND p_expected_ids <@ v_ids) THEN
    RAISE EXCEPTION 'Machine list changed since the preview — run the preview again' USING ERRCODE = '40001';
  END IF;
  DELETE FROM public.outward_log WHERE serial_no = ANY(v_serials);
  DELETE FROM public.machine_log WHERE id = ANY(v_ids);   -- cascades the linked tables

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, details)
  VALUES (v_uid, coalesce(v_user.full_name, v_user.username, 'Admin'), v_user.role_key, 'admin_cleanup', 'Machine',
          format('Admin data cleanup: %s machine(s) and linked records deleted; %s kept', n_m, coalesce(array_length(p_keep_ids, 1), 0)),
          jsonb_build_object('keep_ids', to_jsonb(p_keep_ids), 'deleted_machines', v_machines, 'counts', v_counts));

  RETURN jsonb_build_object('mode', 'executed', 'keep_ids', to_jsonb(p_keep_ids), 'machines', v_machines, 'counts', v_counts);
END;
$$;
-- Same as 053: Data Cleanup stays switched off for every API role.
REVOKE ALL ON FUNCTION public.admin_cleanup_machines(bigint[], boolean, bigint[]) FROM PUBLIC, anon, authenticated;

COMMIT;

-- ═════════════════════════════════════════════════════════════════════════════
-- D2. VALIDATE the quantity CHECKs — own transaction, after the COMMIT above,
--     so the scan holds only SHARE UPDATE EXCLUSIVE (reads and writes go on).
--     Pre-check SELECT first: validate only when zero rows violate.
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  c record;
  n bigint;
BEGIN
  FOR c IN
    SELECT * FROM (VALUES
      ('items',           'items_stock_nonneg',              'stock >= 0'),
      ('items',           'items_reserved_stock_nonneg',     'reserved_stock >= 0'),
      ('stock_movements', 'stock_movements_after_nonneg',    'after_stock >= 0'),
      ('inward_log',      'inward_log_qty_nonneg',           'qty >= 0'),
      ('outward_log',     'outward_log_units_nonneg',        'units >= 0'),
      ('pending_log',     'pending_log_pending_qty_nonneg',  'pending_qty >= 0'),
      ('pending_log',     'pending_log_issue_qty_nonneg',    'issue_qty >= 0')
    ) AS t(tbl, con, expr)
  LOOP
    -- pre-check: rows that would fail the CHECK (NULL passes a CHECK, so NOT (expr) IS TRUE)
    EXECUTE format('SELECT count(*) FROM public.%I WHERE (NOT (%s)) IS TRUE', c.tbl, c.expr) INTO n;
    IF n = 0 THEN
      EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', c.tbl, c.con);
    ELSE
      RAISE WARNING '080: % row(s) in public.% violate % (%). Constraint left NOT VALID: new writes are checked, old rows are not. Fix the rows, then run: ALTER TABLE public.% VALIDATE CONSTRAINT %;',
        n, c.tbl, c.con, c.expr, c.tbl, c.con;
    END IF;
  END LOOP;
END $$;

RESET lock_timeout;
