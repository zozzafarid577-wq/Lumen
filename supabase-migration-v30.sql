-- ================================================================
-- Lumen migration v30 — the original PDF behind a test
--
-- Safe to run twice. It writes no rows.
--
-- A test made from a teacher's own paper can carry that paper: after
-- the test the student may download the original file(s). Each entry
-- is { "title": "...", "file_url": "r2:<teacher id>/..." } in the
-- private bucket; the site hands out a short-lived link only to
-- someone who can already see the test (api/_lib/files.js).
-- ================================================================
ALTER TABLE public.practice_tests ADD COLUMN IF NOT EXISTS source_files JSONB;
NOTIFY pgrst, 'reload schema';
