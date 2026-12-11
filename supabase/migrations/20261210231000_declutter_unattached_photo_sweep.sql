-- DEC-305 (fix queue 12-03, packet Q4-79): early photo copies that no listing names stayed public for good.
--
-- A new listing's photos go up the moment they are added (LEAD-POST-SLOW, LEAD-BUNCH-34-SLOW), into
-- <uid>/declutter/<item id>/ before the draft exists. Until the client fix in this packet, every reopen of the sell
-- screen sent each kept photo again under a new name and forgot the earlier copy, and a photo the seller removed
-- before Post, or a listing never posted, left its copy behind too. Only a deleted declutter_item_photos row queued
-- an object for removal (20261101054258), so a copy that was never attached was never queued: it stayed public by URL
-- with nothing pointing at it (69 such objects measured on prod by the reviewer; their removal is a separate lead
-- action, not this migration).
--
-- Fix, server side:
--   1. declutter_queue_unattached_photo_objects(p_limit) (service role only): every job-photos object named
--      <uuid>/declutter/<uuid>/<file> (the listing-photo shape the queue accepts), older than 24 hours, that no
--      declutter_item_photos row names (and no strike appeal names), is queued into declutter_photo_purge_queue,
--      whatever its listing's status (a draft, a live listing, a withdrawn one, or no listing at all). The folder's
--      owner is the queue's seller_id, as for a Helpr's upload. Already queued: left as it is.
--   2. declutter_photo_purge_due, restated from 20261101054258 (the newest CREATE), runs that sweep first on the
--      cron's run (p_seller IS NULL) and never on the app's per-seller call. So the existing 15-minute
--      declutter-photo-purge cron sweeps and then removes in the same run, through the Storage API as before; no new
--      cron job.
--
-- Why 24 hours is safe: an attach of a queued path drops its queue entry, and a claimed one refuses the attach
-- (20261101062032), so an object is never removed while a photo row names it. The app reuses a kept copy only while
-- it is under 20 hours old (keptCopyFresh, src/lib/declutter/photos.ts) and sends the photo again after that.
--
-- REPLAY-SAFETY: CREATE OR REPLACE only; the queue table (20261101054258) and storage.objects exist before this.

CREATE OR REPLACE FUNCTION public.declutter_queue_unattached_photo_objects(p_limit integer DEFAULT 1000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer;
BEGIN
  INSERT INTO public.declutter_photo_purge_queue (storage_path, item_id, seller_id)
  SELECT o.name, split_part(o.name, '/', 3)::uuid, split_part(o.name, '/', 1)::uuid
    FROM storage.objects o
   WHERE o.bucket_id = 'job-photos'
     AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/declutter/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,100}$'
     AND o.created_at <= now() - interval '24 hours'
     AND NOT EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.storage_path = o.name)
     AND NOT EXISTS (SELECT 1 FROM public.declutter_strikes s WHERE s.appeal_photo_path = o.name)
     AND NOT EXISTS (SELECT 1 FROM public.declutter_photo_purge_queue q WHERE q.storage_path = o.name)
   ORDER BY o.created_at, o.name
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000)
  ON CONFLICT (storage_path) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_queue_unattached_photo_objects(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_queue_unattached_photo_objects(integer) TO service_role;

-- Restated from 20261101054258 (the newest CREATE); one change: the cron's run (p_seller IS NULL) queues the
-- unattached copies first. A failed sweep is logged where ops reads and never stops the purge itself.
CREATE OR REPLACE FUNCTION public.declutter_photo_purge_due(p_limit integer DEFAULT 200, p_seller uuid DEFAULT NULL)
RETURNS TABLE (storage_path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
BEGIN
  IF p_seller IS NULL THEN
    BEGIN
      PERFORM public.declutter_queue_unattached_photo_objects(1000);
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter-photo-purge', 'declutter_queue_unattached_photo_objects', SQLERRM, '{}'::jsonb);
    END;
  END IF;
  DELETE FROM public.declutter_photo_purge_queue q
   WHERE (p_seller IS NULL OR q.seller_id = p_seller)
     AND EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.storage_path = q.storage_path);
  -- A path that failed 5 times is told to ops once (it stays queued and is still retried).
  FOR r IN
    SELECT q.storage_path, q.item_id, q.seller_id, q.attempts FROM public.declutter_photo_purge_queue q
     WHERE (p_seller IS NULL OR q.seller_id = p_seller) AND q.attempts = 5
       AND q.claimed_at IS NOT NULL AND q.claimed_at <= now() - interval '15 minutes'
  LOOP
    PERFORM public.log_cron_defect('declutter-photo-purge', r.storage_path, 'photo object not removed after 5 tries',
      jsonb_build_object('item_id', r.item_id, 'seller_id', r.seller_id));
  END LOOP;
  RETURN QUERY
  WITH pick AS (
    SELECT q.storage_path AS sp
      FROM public.declutter_photo_purge_queue q
     WHERE (p_seller IS NULL OR q.seller_id = p_seller)
       AND (q.claimed_at IS NULL OR q.claimed_at <= now() - interval '15 minutes')
     ORDER BY q.queued_at, q.storage_path
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000)
       FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.declutter_photo_purge_queue q
     SET claimed_at = now(), attempts = q.attempts + 1
    FROM pick
   WHERE q.storage_path = pick.sp
  RETURNING q.storage_path;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_photo_purge_due(integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_photo_purge_due(integer, uuid) TO service_role;
