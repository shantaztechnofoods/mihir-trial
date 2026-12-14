-- Rollback for 108_rack_left_stamp.sql — DOCUMENTATION ONLY, never run on Trial or Live
-- without the owner's yes. Dropping the columns loses when each rack unit was emptied (the rack
-- view then simply stops showing "Not filled for N days").
BEGIN;
DROP TRIGGER IF EXISTS machine_log_zz_rack_left_stamp ON public.machine_log;
DROP FUNCTION IF EXISTS public.machine_rack_left_stamp();
ALTER TABLE public.machine_log DROP COLUMN IF EXISTS rack_left_at;
ALTER TABLE public.machine_log DROP COLUMN IF EXISTS rack_left_slot;
COMMIT;
