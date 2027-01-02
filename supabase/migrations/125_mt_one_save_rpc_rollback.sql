-- Rollback for 125_mt_one_save_rpc.sql — DOCUMENTATION ONLY, never run on Trial or Live without the owner's yes.
-- Afterwards the app finds the functions missing and uses the old request-by-request Accept / Finish & Transfer
-- (same rows, only slower). Rows already saved stay as they are.
BEGIN;
DROP FUNCTION IF EXISTS public.mt_accept_handover_v1(jsonb);
DROP FUNCTION IF EXISTS public.mt_finish_transfer_v1(jsonb);
DROP FUNCTION IF EXISTS mt_rpc.audit(jsonb, bigint, bigint);
DROP FUNCTION IF EXISTS mt_rpc.insert_row(text, jsonb, boolean);
DROP SCHEMA IF EXISTS mt_rpc;
COMMIT;
