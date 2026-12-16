-- Tests for migration 113 (SEC-005): item-media bucket MIME allow-list + 25 MB limit.
--   bash tests/db/build_local_db.sh 110
--   su postgres -c "psql -q -d erp_test -f tests/db/113_item_media_mime_allowlist_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
-- The local harness has a stub storage.buckets table (no Storage API), so this checks the
-- bucket row; Supabase Storage enforces allowed_mime_types / file_size_limit on upload.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;

CREATE TEMP TABLE t_before AS SELECT * FROM storage.buckets;
CREATE TEMP TABLE t_pol_before AS SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies;
SELECT pg_temp.chk('before 113: item-media accepts any type (allowed_mime_types NULL), public, 25 MB',
  (SELECT allowed_mime_types IS NULL AND public AND file_size_limit = 26214400 FROM storage.buckets WHERE id='item-media'));

\o /dev/null
\i supabase/migrations/113_item_media_mime_allowlist.sql
\o

SELECT pg_temp.chk('allow-list is exactly the 13 listed types',
  (SELECT allowed_mime_types FROM storage.buckets WHERE id='item-media')
  = ARRAY['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif','image/bmp','image/tiff',
          'video/mp4','video/quicktime','video/webm','application/pdf']::text[]);
SELECT pg_temp.chk('every type the app uploads today is allowed (jpeg, png from BOM/Item photos; pdf design drawings)',
  (SELECT ARRAY['image/jpeg','image/png','application/pdf']::text[] <@ allowed_mime_types FROM storage.buckets WHERE id='item-media'));
SELECT pg_temp.chk('svg, html, js, octet-stream, wildcards are NOT allowed',
  (SELECT NOT (allowed_mime_types && ARRAY['image/svg+xml','text/html','application/javascript','text/javascript',
                                            'application/octet-stream','image/*','video/*','*/*']::text[])
     FROM storage.buckets WHERE id='item-media'));
SELECT pg_temp.chk('file_size_limit still 25 MB (= MAX_UPLOAD_BYTES)',
  (SELECT file_size_limit = 26214400 FROM storage.buckets WHERE id='item-media'));
SELECT pg_temp.chk('bucket still public (read URLs in items / BOMs keep working)',
  (SELECT public FROM storage.buckets WHERE id='item-media'));
SELECT pg_temp.chk('no other bucket changed',
  NOT EXISTS ((SELECT * FROM storage.buckets WHERE id <> 'item-media' EXCEPT SELECT * FROM t_before WHERE id <> 'item-media')
              UNION ALL (SELECT * FROM t_before WHERE id <> 'item-media' EXCEPT SELECT * FROM storage.buckets WHERE id <> 'item-media')));
SELECT pg_temp.chk('no policy anywhere changed by 113 (incl. item_media_* on storage.objects)',
  NOT EXISTS ((SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies EXCEPT SELECT * FROM t_pol_before)
              UNION ALL (SELECT * FROM t_pol_before EXCEPT SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies)));

\o /dev/null
\i supabase/migrations/113_item_media_mime_allowlist.sql
\o
SELECT pg_temp.chk('re-run is a no-op (same allow-list)',
  (SELECT cardinality(allowed_mime_types) = 13 FROM storage.buckets WHERE id='item-media'));

\o /dev/null
\i supabase/migrations/113_item_media_mime_allowlist_rollback.sql
\o
SELECT pg_temp.chk('rollback restores the pre-113 bucket row exactly',
  NOT EXISTS ((SELECT * FROM storage.buckets EXCEPT SELECT * FROM t_before) UNION ALL (SELECT * FROM t_before EXCEPT SELECT * FROM storage.buckets)));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
