-- DEC-176 (Declutter deep audit 12-03, owner "Fix all 35, use your picks" 12-15): handover photos were never
-- cleaned up on a schedule.
--
-- WHAT WAS BROKEN: the PRIVATE declutter-handover bucket holds porch photos of the seller's home, pickup and return
-- photos, problem and refund photos and order-chat photos (<uid>/declutter/<handover|problem|return|talk>/<order>/
-- <file>). They were removed only by the uploader right after an RPC refused one (20261029222816, 20261112060000) or
-- with the uploader's whole account (purgeBuckets.ts IDENTITY_SUBFOLDERS). A photo uploaded when the app closed
-- before its RPC ran, a chat photo never sent, and every porch photo of a long-settled sale stayed for good.
--
-- WHAT CHANGES: declutter_handover_photos_due(p_limit, p_paths) (service role only, stateless) lists the objects in
-- that bucket that may go now:
--   * 'orphan': older than 24 hours and named by NO row. The columns are every declutter-handover column in
--     scripts/lib/storageRefs.mjs (two-way guard: src/test/dec176HandoverPhotoPurge.test.ts).
--   * 'settled': the order is handed_over or refunded and closed 90+ days ago (lead pick for the owner's N; the
--     finding suggested 90), its problem window is shut, it has no open problem and no refund request still in play
--     (open / offered / returning / to_admin), and no problem or refund request on it moved in the last 90 days (an
--     admin decision keeps its photos for 90 days after it was made).
--   Any object whose name is not that shape is never listed. p_paths narrows the list to those paths: the purge
--   re-asks for just its batch right before the Storage remove, so a path attached since the first read is kept.
-- The declutter-photo-purge cron (every 15 minutes) removes the listed objects through the Storage API on its
-- service-role run (supabase/functions/_shared/declutterHandoverPhotoPurge.ts). A failed remove is simply listed
-- again on the next run (no queue).
--
-- REPLAY-SAFETY: CREATE OR REPLACE only.
-- Proof: src/test/pglite/dec176HandoverPhotoPurge.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.declutter_handover_photos_due(p_limit integer DEFAULT 200, p_paths text[] DEFAULT NULL)
RETURNS TABLE (storage_path text, reason text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH refs AS (
    SELECT h.set_out_photo_path AS p FROM public.declutter_handovers h
    UNION SELECT h.picked_up_photo_path FROM public.declutter_handovers h
    UNION SELECT h.missed_set_out_photo_path FROM public.declutter_handovers h
    UNION SELECT m.photo_path FROM public.declutter_order_talk_messages m
    UNION SELECT unnest(x.photo_paths) FROM public.declutter_problems x
    UNION SELECT unnest(x.other_side_photo_paths) FROM public.declutter_problems x
    UNION SELECT unnest(x.buyer_side_photo_paths) FROM public.declutter_problems x
    UNION SELECT unnest(r.photo_paths) FROM public.declutter_refund_requests r
    UNION SELECT unnest(r.seller_photo_paths) FROM public.declutter_refund_requests r
    UNION SELECT r.return_photo_path FROM public.declutter_refund_requests r
    UNION SELECT r.returned_photo_path FROM public.declutter_refund_requests r
  ),
  objs AS (
    SELECT o.name, o.created_at, split_part(o.name, '/', 4)::uuid AS order_id
      FROM storage.objects o
     WHERE o.bucket_id = 'declutter-handover'
       AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/declutter/(handover|problem|return|talk)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]{1,200}$'
       AND o.created_at <= now() - interval '24 hours'
       AND (p_paths IS NULL OR o.name = ANY (p_paths))
  ),
  due AS (
    SELECT ob.name,
           CASE WHEN NOT EXISTS (SELECT 1 FROM refs WHERE refs.p = ob.name) THEN 'orphan' ELSE 'settled' END AS why,
           ob.created_at
      FROM objs ob
      LEFT JOIN public.declutter_orders d ON d.id = ob.order_id
     WHERE NOT EXISTS (SELECT 1 FROM refs WHERE refs.p = ob.name)
        OR (d.status IN ('handed_over', 'refunded')
            AND COALESCE(d.closed_at, d.handed_over_at) <= now() - interval '90 days'
            AND NOT public.declutter_problem_window_open(d.id)
            AND NOT EXISTS (SELECT 1 FROM public.declutter_problems x
                             WHERE x.order_id = d.id
                               AND (x.status = 'open'
                                    OR GREATEST(x.created_at, x.decided_at, x.withdrawn_at, x.buyer_side_at)
                                         > now() - interval '90 days'))
            AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests r
                             WHERE r.order_id = d.id
                               AND (r.status IN ('open', 'offered', 'returning', 'to_admin')
                                    OR GREATEST(r.created_at, r.updated_at, r.settled_at, r.declined_at, r.returned_at)
                                         > now() - interval '90 days')))
  )
  SELECT due.name, due.why
    FROM due
   ORDER BY due.created_at, due.name
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_handover_photos_due(integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_handover_photos_due(integer, text[]) TO service_role;
