-- Rollback for 105_bom_trial_template.sql — DOCUMENTATION ONLY, never run on Trial or Live without
-- the owner's yes. Dropping the columns loses every BOM's trial report template and its Trial links;
-- certificates already saved keep their own templateSnapshot and still print the same.
BEGIN;
DROP TRIGGER IF EXISTS bom_trial_template_guard ON public.bom_definitions;
DROP FUNCTION IF EXISTS public.bom_trial_template_guard();
DROP FUNCTION IF EXISTS public.bom_save_trial_template(text, jsonb);
DROP FUNCTION IF EXISTS public.bom_set_trial_links(text, text[]);
DROP FUNCTION IF EXISTS public.bom_trial_caller();
DROP INDEX IF EXISTS public.bom_definitions_trial_link_group_idx;
ALTER TABLE public.bom_definitions DROP COLUMN IF EXISTS trial_link_group;
ALTER TABLE public.bom_definitions DROP COLUMN IF EXISTS trial_template;
COMMIT;
