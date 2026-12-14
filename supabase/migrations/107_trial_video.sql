-- ════════════════════════════════════════════════════════════════════════════
-- 106 — Trial video (Google Drive link) on the machine
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-14 17:56 (approved 17:58 "जितना हो सके उतना जल्दी और एक्यूरेसी के साथ और बिना कोई
-- गलती के"): at Trial → Ready the Trial user uploads the machine's trial VIDEO to Google Drive (folder
-- "Trial Videos" of the ERP's connected Drive, Edge Function trial-video) BEFORE the Trial Certificate
-- form opens; the certificate shows a QR code of the link.
--
-- machine_log.trial_video jsonb NULL (NEW column, safe default NULL):
--   { fileId, url, name, uploadedBy, uploadedById, uploadedAt }
-- Saved right after the upload (so the link is never lost when the form is closed before Confirm),
-- on every machine of a joined trial group (migration 104). The certificate saved at Trial → Ready
-- also carries a copy (trial_certificate.trialVideo) for print / QR.
-- Who writes it: the existing machine_update RLS policy and machine_log_update_guard apply unchanged
-- (Trial user with Finish & Transfer in Trial; Admin / Super Admin anywhere). No policy is changed.
-- No existing row is changed by applying this file.
-- Rollback (documentation only, never run): 106_trial_video_rollback.sql
-- Tests: tests/trialVideo.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS trial_video jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machine_log_trial_video_object') THEN
    ALTER TABLE public.machine_log ADD CONSTRAINT machine_log_trial_video_object
      CHECK (trial_video IS NULL OR jsonb_typeof(trial_video) = 'object');
  END IF;
END $$;

COMMENT ON COLUMN public.machine_log.trial_video IS
  'Trial video in Google Drive {fileId,url,name,uploadedBy,uploadedById,uploadedAt} (migration 106, owner 2026-12-14 17:56)';

COMMIT;
