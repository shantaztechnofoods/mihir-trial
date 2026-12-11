-- Reverses 093 (documentation only — never applied by us; the owner decides).
-- Removes only the two keys 093 added to the Admin row. WARNING: Admin can then
-- no longer Remove From Rack, and Archive BOM stops on a BOM with machines on
-- its rack again.
BEGIN;
UPDATE public.roles
   SET actions = jsonb_set(
                   jsonb_set(actions, '{outward}', COALESCE(actions->'outward', '{}'::jsonb) - 'delete'),
                   '{machines}', COALESCE(actions->'machines', '{}'::jsonb) - 'release')
 WHERE key = 'Admin';
COMMIT;
