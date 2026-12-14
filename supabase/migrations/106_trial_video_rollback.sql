-- Rollback for 106_trial_video.sql — DOCUMENTATION ONLY, never run on Trial or Live without the owner's
-- yes. Dropping the column loses the saved video links of machines not yet sent to Ready; certificates
-- already saved keep their own copy (trial_certificate.trialVideo) and still print the QR code.
-- The videos themselves stay in Google Drive ("Trial Videos").
BEGIN;
ALTER TABLE public.machine_log DROP CONSTRAINT IF EXISTS machine_log_trial_video_object;
ALTER TABLE public.machine_log DROP COLUMN IF EXISTS trial_video;
COMMIT;
