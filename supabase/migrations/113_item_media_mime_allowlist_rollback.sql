-- Rollback for 113_item_media_mime_allowlist.sql — DOCUMENTATION ONLY, never applied by us;
-- run on Trial or Live only with the owner's yes. Puts item-media back to "any file type"
-- (allowed_mime_types = NULL, as before 113). file_size_limit stays 25 MB (113 did not change it).
-- No objects are touched.
BEGIN;
UPDATE storage.buckets SET allowed_mime_types = NULL WHERE id = 'item-media';
COMMIT;
