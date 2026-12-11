-- 090_pending_receipt_once.sql — 2026-12-11 (owner, bug hunt E3)
-- Owner approval: 2026-12-11 10:36 "एच वाले में स्मार्ट डिसीजन ले लो अभी"
--
-- A "Part received" retry was recorded twice: the first save landed in the
-- database but its answer was lost (weak wifi), the worker pressed Save
-- again, and receive_pending_part wrote a SECOND receipt and inwarded the
-- stock a second time.
--
-- Fix (additive only): the app sends one key per "Part received" dialog.
-- receive_pending_part_once(..., p_client_ref) locks the job row, and when
-- this user already saved a receipt with that key it returns that first
-- answer (duplicate = true) — no new receipt, no stock movement. Otherwise it
-- calls the unchanged receive_pending_part and remembers the key.
--
-- Nothing existing changes: receive_pending_part, pending_item_receipts and
-- its append-only trigger are untouched. A caller without a key (or an app
-- build from before this migration) keeps using receive_pending_part as today.
-- Rollback: 090_pending_receipt_once_rollback.sql (drops only what this adds).

BEGIN;

CREATE TABLE IF NOT EXISTS public.pending_receipt_requests (
  client_ref       text        PRIMARY KEY CHECK (length(btrim(client_ref)) BETWEEN 8 AND 120),
  pending_item_id  bigint      NOT NULL REFERENCES public.pending_handover_items(id) ON DELETE CASCADE,
  receipt_id       bigint,
  created_by       uuid        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  result           jsonb       NOT NULL
);
CREATE INDEX IF NOT EXISTS pending_receipt_requests_item_idx ON public.pending_receipt_requests (pending_item_id);

COMMENT ON TABLE public.pending_receipt_requests IS
  '090 — one row per Part received dialog key; makes a retried receipt return the first answer instead of recording twice. Written only by receive_pending_part_once.';

-- Only the SECURITY DEFINER function writes or reads it.
ALTER TABLE public.pending_receipt_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pending_receipt_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.receive_pending_part_once(
  p_item_id      bigint,
  p_qty          numeric,
  p_notes        text  DEFAULT NULL,
  p_verification jsonb DEFAULT NULL,
  p_department   text  DEFAULT NULL,
  p_client_ref   text  DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_uid  uuid := auth.uid();
  v_ref  text := NULLIF(btrim(COALESCE(p_client_ref, '')), '');
  v_req  public.pending_receipt_requests%ROWTYPE;
  v_res  jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to record a receipt' USING ERRCODE = '42501';
  END IF;
  IF v_ref IS NULL THEN
    RETURN public.receive_pending_part(p_item_id, p_qty, p_notes, p_verification, p_department);
  END IF;

  -- Serialise two tries of the same job (double tap, second device) before
  -- looking for the key: the second waits, then sees the first one's row.
  PERFORM 1 FROM public.pending_handover_items WHERE id = p_item_id FOR UPDATE;

  SELECT * INTO v_req FROM public.pending_receipt_requests WHERE client_ref = v_ref;
  IF FOUND THEN
    IF v_req.created_by <> v_uid OR v_req.pending_item_id <> p_item_id THEN
      RAISE EXCEPTION 'This receipt key belongs to another receipt' USING ERRCODE = '22023';
    END IF;
    RETURN v_req.result || jsonb_build_object('duplicate', true);
  END IF;

  v_res := public.receive_pending_part(p_item_id, p_qty, p_notes, p_verification, p_department);

  INSERT INTO public.pending_receipt_requests (client_ref, pending_item_id, receipt_id, created_by, result)
  VALUES (v_ref, p_item_id, NULLIF(v_res ->> 'receipt_id', '')::bigint, v_uid, v_res);

  RETURN v_res || jsonb_build_object('duplicate', false);
END;
$fn$;

REVOKE ALL ON FUNCTION public.receive_pending_part_once(bigint, numeric, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_pending_part_once(bigint, numeric, text, jsonb, text, text) TO authenticated, service_role;

COMMIT;
