-- ════════════════════════════════════════════════════════════════════════════
-- 113 — SEC-005: item-media bucket accepts only the file types the app uploads
-- ════════════════════════════════════════════════════════════════════════════
-- *** STORAGE BUCKET CONFIG CHANGE — own PR, human review (CLAUDE.md §5). Not applied by the agent. ***
--
-- Hole (security audit 2026-12-15 SEC-005, DB review F10): `item-media` is a PUBLIC bucket
-- with allowed_mime_types = NULL, so any active user can upload ANY file type (html, svg,
-- js, exe …) and it is then served from the project's public storage URL.
--
-- What the app uploads to item-media (checked in code before writing this):
--   * src/utils/storage.js uploadItemMedia(folder, file) is the ONLY uploader; it sends
--     contentType = file.type, and caps the size at MAX_UPLOAD_BYTES = 25 MB.
--   * Item Master photo   — AddItemModal.jsx  <input accept="image/*">            → photos/
--   * Item Master design  — AddItemModal.jsx  <input accept="image/*,application/pdf"> → designs/
--   * BOM machine photo   — bom/BomFields.jsx <input accept="image/png,image/jpeg">  → bom-photos/
--   * Photos are shrunk to JPEG/PNG in the browser (imageResize.js); HEIC on desktop, GIF and
--     anything not decodable go up unchanged.
--   Objects on Trial today (read-only SELECT 2026-12-16): image/jpeg, image/png and ONE
--   application/pdf design drawing (designs/, 864 KB). So application/pdf MUST stay allowed,
--   otherwise Item Master "Design file" PDFs (an allowed upload today) would start failing.
--
-- Allow-list (explicit — no image/* wildcard, so image/svg+xml, which can carry script on a
-- public URL, is refused):
--   images: jpeg, png, webp, gif, heic, heif, avif, bmp, tiff
--   video:  mp4, quicktime (.mov), webm
--   design: application/pdf
-- file_size_limit: 26214400 (25 MB) = MAX_UPLOAD_BYTES in storage.js = the bucket's value
-- since 017 and on Trial today. Set explicitly; no change.
--
-- Behaviour change for allowed users: none for the files the app takes today (jpeg/png/pdf
-- seen; webp/gif/heic/avif/bmp/tiff from accept="image/*" also listed). Only an "image/*" pick
-- of an SVG, or a file whose browser type is empty (sent as application/octet-stream), is now
-- refused by Storage — uploadItemMedia already shows the Storage error text to the user.
-- Existing objects are not touched (Storage checks the type only on upload).
-- Out of scope (separate owner decision): making the bucket private / signed URLs, and gating
-- INSERT on inventory.add/edit or outward.editBOM (SEC-005 second half; a policy change).
--
-- Additive: one UPDATE of one storage.buckets config row; no table, policy or data change.
-- Rollback (documentation only, never run by us): 113_item_media_mime_allowlist_rollback.sql
-- Tests: tests/db/113_item_media_mime_allowlist_tests.sql, tests/itemMediaMime113.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

UPDATE storage.buckets
   SET allowed_mime_types = ARRAY[
         'image/jpeg', 'image/png', 'image/webp', 'image/gif',
         'image/heic', 'image/heif', 'image/avif', 'image/bmp', 'image/tiff',
         'video/mp4', 'video/quicktime', 'video/webm',
         'application/pdf'
       ]::text[],
       file_size_limit = 26214400          -- 25 MB, = MAX_UPLOAD_BYTES (src/utils/storage.js)
 WHERE id = 'item-media';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'item-media' AND allowed_mime_types IS NOT NULL) THEN
    RAISE EXCEPTION '113: bucket item-media missing — nothing changed';
  END IF;
END
$$;

COMMIT;
