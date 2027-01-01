-- Rollback for 120_direct_issue_handover_bounds.sql — DOCUMENTATION ONLY, never run on Trial or Live without the
-- owner's yes. Puts back migration 118's body of public.mt_direct_issue_handover (accept clock unbounded above,
-- no dispatched check). Hand-overs already written stay as they are.
BEGIN;

CREATE OR REPLACE FUNCTION public.mt_direct_issue_handover(p_machine_id bigint, p_accept_timeout_minutes integer DEFAULT 120)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  m     public.machine_log%ROWTYPE;
  h     public.handover_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_uid AND status = 'active') THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_permission('outward', 'bom') OR public.has_permission('machines', 'updateStage')) THEN
    RAISE EXCEPTION 'Only a BOM issuer can send a Direct Production machine to Assembly' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Machine % not found', p_machine_id USING ERRCODE = 'P0002';
  END IF;
  IF NOT (m.created_by IS NOT DISTINCT FROM v_uid OR public.dept_unscoped()) THEN
    RAISE EXCEPTION 'Only the user who issued this machine can send it to Assembly' USING ERRCODE = '42501';
  END IF;
  IF m.stage IS DISTINCT FROM 'Assembly' OR m.current_department IS DISTINCT FROM 'Assembly'
     OR m.status IS DISTINCT FROM 'active' OR m.rack_slot IS NOT NULL OR m.hold_active
     OR m.pending_handover_id IS NOT NULL OR m.created_at < now() - interval '24 hours'
     OR EXISTS (SELECT 1 FROM public.handover_events x WHERE x.machine_id = m.id) THEN
    RAISE EXCEPTION 'Not a new Direct Production machine — nothing sent' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, sent_by,
                                      expected_duration_minutes, actual_duration_minutes, status,
                                      accept_timeout_minutes, release_required)
  VALUES (m.id, m.bom_key, m.serial_no, 'BOM Issued', 'Assembly', v_uid, 0, 0, 'pending',
          GREATEST(1, COALESCE(p_accept_timeout_minutes, 120)), false)
  RETURNING * INTO h;

  UPDATE public.machine_log SET pending_handover_id = h.id WHERE id = m.id;
  RETURN to_jsonb(h);
END
$$;

REVOKE ALL ON FUNCTION public.mt_direct_issue_handover(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mt_direct_issue_handover(bigint, integer) TO authenticated;

COMMIT;
