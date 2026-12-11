-- Reverses 086 (documentation only — never applied by us; the owner decides).
-- WARNING: dropping these columns deletes every Location / Payment Terms /
-- Status / Priority / Lead Days / On-time % saved since 086. Export first:
--   select jsonb_agg(jsonb_build_object('id',id,'location',location,'payment_terms',payment_terms,
--     'status',status,'priority',priority,'lead_days',lead_days,'performance',performance)) from public.vendors;
BEGIN;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS performance;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS lead_days;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS priority;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS status;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS payment_terms;
ALTER TABLE public.vendors DROP COLUMN IF EXISTS location;
COMMIT;
