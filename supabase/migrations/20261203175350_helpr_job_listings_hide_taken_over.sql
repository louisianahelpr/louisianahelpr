-- THE HELPR NO LONGER READS A LISTING THE SELLER TOOK OVER TO EDIT (fix queue 12-03, DEC-522 second review).
--
-- What was broken: 20261203171626 lets the seller tap "Edit before approving" on a listing her Helpr wrote. The item
-- goes back to 'draft' and its link is marked decided, so it is her private draft. But declutter_helpr_job_listings
-- (newest 20261203171626) still handed the Helpr that row's title, description, category, condition, size, price,
-- town and photo count, read live from the item, and labelled it 'approved'. So the Helpr could read every change she
-- made before posting, and was told it was approved when she may never post it. Only her lowest price was hidden.
--
-- The fix: declutter_helpr_job_listings from 20261203171626 verbatim, except a row the seller took over and has not
-- posted (i.status = 'draft' AND l.decided_at IS NOT NULL):
--   - title, description, category, condition_stars, delivery_size, price_cents, area_label and photo_count are NULL;
--   - status reads 'taken_over', so the Helpr's panel can say "<Seller> took this one over to edit it" instead of
--     "Approved".
-- Once she posts it, it is a public listing and reads 'approved' as before. Lines that differ are marked CHANGED.
--
-- Replay-safe: CREATE OR REPLACE of the same signature and return type. Grants restated as 20261203171626 left them.

CREATE OR REPLACE FUNCTION public.declutter_helpr_job_listings(p_job_id uuid)
RETURNS TABLE (item_id uuid, title text, description text, category text, condition_stars smallint,
               delivery_size text, price_cents integer, floor_price_cents integer, area_label text,
               status text, photo_count integer, sent_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM public.require_feature('declutter');
  IF NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id AND j.helper_id = (SELECT auth.uid())
                    AND j.category::text = 'declutter_help') THEN
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT i.id,
           -- CHANGED (DEC-522 second review): nothing of a draft the seller took over, while it is still her draft.
           CASE WHEN x.taken THEN NULL ELSE i.title END,
           CASE WHEN x.taken THEN NULL ELSE i.description END,
           CASE WHEN x.taken THEN NULL ELSE i.category END,
           CASE WHEN x.taken THEN NULL ELSE i.condition_stars END,
           CASE WHEN x.taken THEN NULL ELSE i.delivery_size END,
           CASE WHEN x.taken THEN NULL ELSE i.price_cents END,
           -- The hidden lowest price only while the Helpr is still writing it (an unsent or unapproved listing of an
           -- OPEN job); never once the seller approved or the job closed (lh-authz-rls re-review, 11-01: else the Helpr
           -- could read a live listing's floor, and its later changes, and lowball as a buyer).
           -- Nor once the seller took it over as her own draft (decided).
           CASE WHEN i.status IN ('draft', 'pending_seller_approval') AND l.decided_at IS NULL
                 AND j.status::text IN ('accepted', 'in_progress', 'revision_requested')
                THEN pv.floor_price_cents END,
           CASE WHEN x.taken THEN NULL ELSE i.area_label END,
           -- After the seller decides, the Helpr sees only that it was decided, never the listing's later life.
           -- CHANGED (DEC-522 second review): a draft the seller took over reads 'taken_over' until she posts it.
           CASE WHEN i.status IN ('draft', 'pending_seller_approval') AND l.decided_at IS NULL THEN i.status
                WHEN x.taken THEN 'taken_over'
                WHEN i.status = 'withdrawn' AND l.decided_at IS NOT NULL THEN 'declined'
                ELSE 'approved' END,
           CASE WHEN x.taken THEN NULL
                ELSE (SELECT count(*)::integer FROM public.declutter_item_photos ph WHERE ph.item_id = i.id) END,
           l.sent_at
      FROM public.declutter_listed_for_seller l
      JOIN public.declutter_items i ON i.id = l.item_id
      JOIN public.jobs j ON j.id = l.job_id
      LEFT JOIN public.declutter_item_private pv ON pv.item_id = i.id
      -- CHANGED (DEC-522 second review): one flag for "the seller took it over and it is still her draft".
      CROSS JOIN LATERAL (SELECT (i.status = 'draft' AND l.decided_at IS NOT NULL) AS taken) x
     WHERE l.job_id = p_job_id AND l.helpr_id = (SELECT auth.uid())
     ORDER BY l.created_at;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_helpr_job_listings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_helpr_job_listings(uuid) TO authenticated, service_role;
