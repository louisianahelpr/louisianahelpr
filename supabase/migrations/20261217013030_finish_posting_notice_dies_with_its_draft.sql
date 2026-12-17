-- JOB-558 (audit 1216): "Finish posting your job" (checkout-nudge, CHECKOUT_NUDGE_TITLE) stayed in the bell after its
-- unpaid job was purged. notifications_unlink_deleted_jobs nulled its link, so the row could not be tapped, yet it still
-- said "Open it to check the details and pay when you're ready." Nothing is left to finish, so an UNREAD one goes with
-- its job (a read one is history and keeps its words, untappable, as before).
--
-- notifications_unlink_deleted_jobs: restated from 20260923034829 plus the DELETE marked CHANGED. Same trigger, same
-- grants. Backfill: the unread ones already stranded (link and job_id both NULL).
-- MONEY: none. AUTHZ: none (REVOKE restated). REPLAY-SAFE: CREATE OR REPLACE; the backfill DELETE is idempotent.

CREATE OR REPLACE FUNCTION public.notifications_unlink_deleted_jobs()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- CHANGED 20261217013030 (JOB-558): the unread "Finish posting your job" nudge for a deleted job goes with it.
  DELETE FROM public.notifications n
   USING gone_jobs g
   WHERE n.title = 'Finish posting your job'
     AND n.read IS NOT TRUE
     AND n.link IS NOT NULL
     AND strpos(lower(n.link), g.id::text) > 0;

  UPDATE public.notifications n
     SET link = NULL
    FROM gone_jobs g
   WHERE n.link IS NOT NULL
     AND strpos(lower(n.link), g.id::text) > 0;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION public.notifications_unlink_deleted_jobs()
  FROM PUBLIC, anon, authenticated;

DELETE FROM public.notifications
 WHERE title = 'Finish posting your job'
   AND read IS NOT TRUE
   AND link IS NULL
   AND job_id IS NULL;
