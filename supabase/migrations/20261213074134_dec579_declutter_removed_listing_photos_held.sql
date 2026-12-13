-- DEC-579 (Declutter deep audit 12-03): a listing an admin took down (declutter_admin_take_down_item, status 'removed')
-- kept every declutter_item_photos row, and its photos live in job-photos, a PUBLIC bucket. Public object URLs skip
-- storage RLS, so a photo taken down for being explicit or illegal kept serving at any URL already shared (link
-- previews, saved pages). Only the listing page went away.
-- FIX, the Q1957 shop pattern (20261112100000): while a listing is 'removed' its photo objects sit in the PRIVATE
-- bucket declutter-photos-held at the SAME path; no path in declutter_item_photos changes, so nothing has to be
-- repointed and the photos stay as the admin's evidence. declutter_item_photos_to_move(limit), service role only, is
-- STATELESS: every Declutter listing photo object in the wrong bucket for its listing's status right now. The
-- declutter-money cron moves each with Storage's move (destinationBucket) and asks again next run, so a failed move
-- settles on its own, and a listing that ever leaves 'removed' has its photos moved back the same way.
-- NOT 'rejected' here: a rejected listing can be fixed and reopened by its seller (ReopenListingButton kind="fix"),
-- whose screens read the public URL; holding those is a separate decision.
-- The bucket has NO storage policy: members can neither read, write nor list it (service role only). A held photo
-- whose row is deleted is removed by declutter-photo-purge from both buckets, and an account purge erases
-- <uid>/declutter/ in this bucket too (purgeBuckets.ts).
-- REPLAY-SAFE: INSERT ... ON CONFLICT, CREATE OR REPLACE. MONEY: none.
-- Proof: src/test/pglite/dec579RemovedListingPhotosHeld.pglite.mjs (3x; NEW_MIGRATION=skip red).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('declutter-photos-held', 'declutter-photos-held', false, 15 * 1024 * 1024, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Every Declutter listing photo object in the wrong bucket for its listing right now: (path, from_bucket, to_bucket).
CREATE OR REPLACE FUNCTION public.declutter_item_photos_to_move(p_limit integer DEFAULT 200)
RETURNS TABLE (storage_path text, from_bucket text, to_bucket text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH want AS (
    SELECT DISTINCT ON (p.storage_path) p.storage_path,
           CASE WHEN i.status = 'removed' THEN 'declutter-photos-held' ELSE 'job-photos' END AS to_bucket
      FROM public.declutter_item_photos p
      JOIN public.declutter_items i ON i.id = p.item_id
     ORDER BY p.storage_path
  )
  SELECT w.storage_path, o.bucket_id, w.to_bucket
    FROM want w
    JOIN storage.objects o
      ON o.name = w.storage_path
     AND o.bucket_id IN ('job-photos', 'declutter-photos-held')
     AND o.bucket_id <> w.to_bucket
   ORDER BY w.storage_path
   LIMIT greatest(1, least(COALESCE(p_limit, 200), 500));
$fn$;
REVOKE ALL ON FUNCTION public.declutter_item_photos_to_move(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_item_photos_to_move(integer) TO service_role;
