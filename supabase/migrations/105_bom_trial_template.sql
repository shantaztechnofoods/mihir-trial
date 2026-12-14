-- ════════════════════════════════════════════════════════════════════════════
-- 105 — Trial report template per BOM + linked BOMs that share it at Trial
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-14 14:04 + 14:07 IST: "कस्टमाइज मैं अपने BOM से ही कर सकूँ ट्रायल रिपोर्ट".
-- In BOM edit → "Trial report" the admin switches sections / fields of the Standard Trial
-- Certificate on or off, renames labels, adds custom fields and reorders them; in "Linked
-- machines" he links BOMs that are trialled together (M-10 <-> R-10, up to 3), and a link group
-- shares ONE template.
--
-- 1. bom_definitions.trial_template jsonb NULL      (NEW; NULL = today's full form)
-- 2. bom_definitions.trial_link_group text NULL     (NEW; same value on every BOM of a link group)
--    Both are written ONLY by the two functions below (guard trigger bom_trial_template_guard
--    refuses a direct write by an app user; the normal BOM save never sends them).
-- 3. bom_save_trial_template(p_key, p_template)  writes the template to p_key AND every BOM of its
--    link group in ONE statement (rows locked in key order), so M-10 and R-10 can never differ.
--    p_template NULL / '{}' = back to today's full form. Audit: bom_trial_template_updated.
-- 4. bom_set_trial_links(p_key, p_partners)  p_key's link group becomes exactly {p_key} + p_partners
--    (0..2 partners; empty = unlink). BOMs leaving a group are unlinked; a former group left with
--    one BOM is dissolved. Every member of the new group gets p_key's template. Audit: bom_link_updated.
-- Who: an ACTIVE user with outward.editBOM (Admin / Super Admin by default) — the existing BOM edit
-- permission. Everyone else, a disabled account and anon: 42501.
-- SECURITY DEFINER, search_path pinned, one audit_log row in the same transaction. Additive: two
-- nullable columns, one trigger, two functions; no existing row, policy or certificate is changed.
-- Rollback (documentation only, never run): 105_bom_trial_template_rollback.sql
-- Tests: tests/db/105_bom_trial_template_tests.sql, tests/bomTrialTemplate105.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.bom_definitions ADD COLUMN IF NOT EXISTS trial_template jsonb;
ALTER TABLE public.bom_definitions ADD COLUMN IF NOT EXISTS trial_link_group text;
CREATE INDEX IF NOT EXISTS bom_definitions_trial_link_group_idx ON public.bom_definitions (trial_link_group) WHERE trial_link_group IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bom_trial_template_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND (NEW.trial_template IS NOT NULL OR NEW.trial_link_group IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.trial_template IS DISTINCT FROM OLD.trial_template
                               OR NEW.trial_link_group IS DISTINCT FROM OLD.trial_link_group)) THEN
    IF NOT public.is_service_caller()
       AND coalesce(current_setting('erp.bom_trial_rpc', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Use BOM edit → Trial report / Linked machines to change the trial report' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bom_trial_template_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS bom_trial_template_guard ON public.bom_definitions;
CREATE TRIGGER bom_trial_template_guard BEFORE INSERT OR UPDATE ON public.bom_definitions
  FOR EACH ROW EXECUTE FUNCTION public.bom_trial_template_guard();

-- Internal: the caller's users row when active and allowed to edit BOMs, else 42501.
CREATE OR REPLACE FUNCTION public.bom_trial_caller() RETURNS public.users
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND status = 'active';
  IF v_user.id IS NULL THEN RAISE EXCEPTION 'Your account is not active' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_permission('outward', 'editBOM') THEN
    RAISE EXCEPTION 'Only an admin with BOM edit permission can change the trial report' USING ERRCODE = '42501';
  END IF;
  RETURN v_user;
END $$;
REVOKE ALL ON FUNCTION public.bom_trial_caller() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bom_save_trial_template(p_key text, p_template jsonb)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user  public.users;
  v_group text;
  v_keys  text[];
  v_tpl   jsonb := p_template;
BEGIN
  v_user := public.bom_trial_caller();
  IF v_tpl IS NOT NULL AND v_tpl = '{}'::jsonb THEN v_tpl := NULL; END IF;
  IF v_tpl IS NOT NULL AND (jsonb_typeof(v_tpl) <> 'object' OR jsonb_typeof(v_tpl -> 'sections') IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'The trial report template is not valid' USING ERRCODE = '22023';
  END IF;
  IF v_tpl IS NOT NULL AND length(v_tpl::text) > 200000 THEN
    RAISE EXCEPTION 'The trial report template is too large' USING ERRCODE = '22023';
  END IF;
  SELECT trial_link_group INTO v_group FROM public.bom_definitions WHERE key = p_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'BOM not found' USING ERRCODE = 'P0002'; END IF;
  -- Lock the BOM and its link group in key order, then write them all in one statement.
  PERFORM 1 FROM public.bom_definitions
   WHERE key = p_key OR (v_group IS NOT NULL AND trial_link_group = v_group) ORDER BY key FOR UPDATE;
  SELECT trial_link_group INTO v_group FROM public.bom_definitions WHERE key = p_key;

  PERFORM set_config('erp.bom_trial_rpc', 'on', true);
  UPDATE public.bom_definitions SET trial_template = v_tpl
   WHERE key = p_key OR (v_group IS NOT NULL AND trial_link_group = v_group);
  PERFORM set_config('erp.bom_trial_rpc', '', true);

  SELECT array_agg(key ORDER BY key) INTO v_keys FROM public.bom_definitions
   WHERE key = p_key OR (v_group IS NOT NULL AND trial_link_group = v_group);
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'bom_trial_template_updated', 'BOM',
          'Trial report template updated: ' || array_to_string(v_keys, ' + ')
            || CASE WHEN v_tpl IS NULL THEN ' (full standard form)' ELSE '' END,
          p_key, jsonb_build_object('custom', v_tpl IS NOT NULL),
          jsonb_build_object('keys', to_jsonb(v_keys), 'linkGroup', v_group, 'default', v_tpl IS NULL));
  RETURN v_keys;
END $$;
REVOKE ALL ON FUNCTION public.bom_save_trial_template(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bom_save_trial_template(text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.bom_set_trial_links(p_key text, p_partners text[])
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user     public.users;
  v_partners text[] := coalesce(p_partners, '{}');
  v_me       public.bom_definitions;
  v_old      text[];
  v_new      text;
  v_tpl      jsonb;
  v_k        text;
  v_left     text[];
  v_keys     text[];
BEGIN
  v_user := public.bom_trial_caller();
  SELECT array_agg(DISTINCT x) INTO v_partners FROM unnest(v_partners) x WHERE x IS NOT NULL AND x <> '';
  v_partners := coalesce(v_partners, '{}');
  IF p_key = ANY (v_partners) THEN RAISE EXCEPTION 'A BOM cannot be linked with itself' USING ERRCODE = '22023'; END IF;
  IF cardinality(v_partners) > 2 THEN RAISE EXCEPTION 'At most 3 BOMs can be linked for one trial' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_me FROM public.bom_definitions WHERE key = p_key;
  IF v_me.key IS NULL THEN RAISE EXCEPTION 'BOM not found' USING ERRCODE = 'P0002'; END IF;
  IF (SELECT count(*) FROM public.bom_definitions WHERE key = ANY (v_partners) AND retired_at IS NULL) <> cardinality(v_partners) THEN
    RAISE EXCEPTION 'A linked BOM was not found or is archived' USING ERRCODE = 'P0002';
  END IF;
  -- Every group touched: p_key's and the partners' current groups.
  SELECT array_agg(DISTINCT trial_link_group) INTO v_old FROM public.bom_definitions
   WHERE (key = p_key OR key = ANY (v_partners)) AND trial_link_group IS NOT NULL;
  v_old := coalesce(v_old, '{}');
  PERFORM 1 FROM public.bom_definitions
   WHERE key = p_key OR key = ANY (v_partners) OR trial_link_group = ANY (v_old) ORDER BY key FOR UPDATE;
  SELECT * INTO v_me FROM public.bom_definitions WHERE key = p_key;
  v_tpl := v_me.trial_template;

  PERFORM set_config('erp.bom_trial_rpc', 'on', true);
  -- Everyone in a touched group who is not in the new set leaves it.
  UPDATE public.bom_definitions SET trial_link_group = NULL
   WHERE trial_link_group = ANY (v_old) AND NOT (key = p_key OR key = ANY (v_partners));
  IF cardinality(v_partners) = 0 THEN
    UPDATE public.bom_definitions SET trial_link_group = NULL WHERE key = p_key;
    v_new := NULL;
  ELSE
    v_new := coalesce(v_me.trial_link_group, gen_random_uuid()::text);
    UPDATE public.bom_definitions SET trial_link_group = v_new, trial_template = v_tpl
     WHERE key = p_key OR key = ANY (v_partners);
  END IF;
  -- A former group left with a single BOM is dissolved.
  FOREACH v_k IN ARRAY v_old LOOP
    IF v_k IS DISTINCT FROM v_new THEN
      SELECT array_agg(key) INTO v_left FROM public.bom_definitions WHERE trial_link_group = v_k;
      IF coalesce(cardinality(v_left), 0) = 1 THEN
        UPDATE public.bom_definitions SET trial_link_group = NULL WHERE trial_link_group = v_k;
      END IF;
    END IF;
  END LOOP;
  PERFORM set_config('erp.bom_trial_rpc', '', true);

  v_keys := ARRAY[p_key] || (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM unnest(v_partners) x);
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, old_value, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'bom_link_updated', 'BOM',
          CASE WHEN v_new IS NULL THEN 'Trial link removed: ' || p_key
               ELSE 'BOMs linked for Trial: ' || array_to_string(v_keys, ' + ') END,
          p_key, jsonb_build_object('linkGroup', v_me.trial_link_group),
          jsonb_build_object('linkGroup', v_new, 'keys', to_jsonb(v_keys)),
          jsonb_build_object('partners', to_jsonb(v_partners), 'oldGroups', to_jsonb(v_old), 'templateShared', v_new IS NOT NULL));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.bom_set_trial_links(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bom_set_trial_links(text, text[]) TO authenticated;

COMMIT;
