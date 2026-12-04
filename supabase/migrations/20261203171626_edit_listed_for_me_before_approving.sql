-- THE SELLER CAN EDIT A LISTING HER HELPR WROTE BEFORE IT GOES UP (fix queue 12-03, DEC-522 review follow-up).
--
-- What was broken: a listing a hired Helpr wrote waits as 'pending_seller_approval'. The seller could only Approve it
-- (it goes on sale under her name, exactly as written) or say "Not this one". Nothing let her fix a wrong price, title,
-- description or photo first: declutter_edit_listing takes only a live listing, and the Helpr's own edit paths take
-- only his unsent draft.
--
-- The fix:
--   1. declutter_edit_listed_for_me(item): the seller takes one waiting listing as her own draft. Only her own item,
--      only while it waits for her, only through its link row. The link is marked decided (as Approve and "Not this
--      one" do), so it leaves the approval card, and the app opens her normal sell form on it, where she can change
--      anything and post it. Posting runs declutter_publish_item, the same path Approve uses.
--   2. The Helpr's paths key off status 'draft' alone, so a decided draft would have been his again (edit, delete,
--      add or remove photos, send it back). Restated so a decided link is never his to touch:
--        - declutter_list_for_seller_draft (newest 20261103071058): refuses once the link is decided.
--        - declutter_helpr_send_listings (newest 20261101034159): sends only undecided drafts.
--        - declutter_helpr_job_listings (newest 20261101034159): a decided draft reads 'approved', with no lowest price
--          (he never sees the seller's own edits or her floor).
--      Each body is verbatim apart from the lines marked CHANGED.
--
-- Replay-safe: CREATE OR REPLACE of the same signatures; the new function is CREATE OR REPLACE too. Grants restated as
-- the newest files left them; the new function: authenticated and service_role, never anon.

CREATE OR REPLACE FUNCTION public.declutter_edit_listed_for_me(p_item_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  UPDATE public.declutter_items i SET status = 'draft', updated_at = now()
    FROM public.declutter_listed_for_seller l
   WHERE i.id = p_item_id AND l.item_id = i.id AND i.seller_id = v_uid AND l.seller_id = v_uid
     AND l.decided_at IS NULL AND i.status = 'pending_seller_approval';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  UPDATE public.declutter_listed_for_seller SET decided_at = now() WHERE item_id = p_item_id AND seller_id = v_uid;
  RETURN 'draft';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_edit_listed_for_me(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_edit_listed_for_me(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_list_for_seller_draft(p_item_id uuid)
RETURNS public.declutter_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_job uuid;
  v_item public.declutter_items%ROWTYPE;
  v_decided timestamptz;
BEGIN
  -- CHANGED (DEC-522 review): the link's decided time is read too.
  SELECT l.job_id, l.decided_at INTO v_job, v_decided FROM public.declutter_listed_for_seller l
   WHERE l.item_id = p_item_id AND l.helpr_id = (SELECT auth.uid());
  IF v_job IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM public.declutter_list_for_seller_job(v_job);
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  -- CHANGED (DEC-522 review): a draft the seller took over (decided) is hers, not the Helpr's.
  IF v_item.status IS DISTINCT FROM 'draft' OR v_decided IS NOT NULL THEN
    RAISE EXCEPTION 'item_not_a_draft' USING ERRCODE = '22023', HINT = 'This listing was already sent to the seller.';
  END IF;
  RETURN v_item;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_list_for_seller_draft(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_list_for_seller_draft(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_helpr_send_listings(p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_n integer;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_seller := public.declutter_list_for_seller_job(p_job_id);
  -- CHANGED (DEC-522 review): only drafts the seller has not decided (took over) are the Helpr's to send.
  PERFORM 1 FROM public.declutter_items i JOIN public.declutter_listed_for_seller l ON l.item_id = i.id
   WHERE l.job_id = p_job_id AND l.helpr_id = v_uid AND i.status = 'draft' AND l.decided_at IS NULL FOR UPDATE OF i;
  IF EXISTS (SELECT 1 FROM public.declutter_items i JOIN public.declutter_listed_for_seller l ON l.item_id = i.id
              WHERE l.job_id = p_job_id AND l.helpr_id = v_uid AND i.status = 'draft' AND l.decided_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.item_id = i.id)) THEN
    RAISE EXCEPTION 'photos_required' USING ERRCODE = '22023', HINT = 'Add at least 1 photo to each listing first.';
  END IF;
  WITH sent AS (
    UPDATE public.declutter_items i
       SET status = 'pending_seller_approval', updated_at = now()
      FROM public.declutter_listed_for_seller l
     WHERE l.item_id = i.id AND l.job_id = p_job_id AND l.helpr_id = v_uid AND i.status = 'draft' AND l.decided_at IS NULL
    RETURNING i.id
  )
  UPDATE public.declutter_listed_for_seller l SET sent_at = now()
    FROM sent WHERE l.item_id = sent.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'nothing_to_send' USING ERRCODE = '22023', HINT = 'Add a listing first.';
  END IF;
  PERFORM public.declutter_notify(v_seller, 'declutter_listings', 'Listings waiting for your OK',
    format('Your Helpr wrote %s listing%s for you. Check them and approve to put them on sale.', v_n, CASE WHEN v_n = 1 THEN '' ELSE 's' END),
    '/declutter?tab=selling', v_uid);
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_helpr_send_listings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_helpr_send_listings(uuid) TO authenticated, service_role;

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
    SELECT i.id, i.title, i.description, i.category, i.condition_stars, i.delivery_size, i.price_cents,
           -- The hidden lowest price only while the Helpr is still writing it (an unsent or unapproved listing of an
           -- OPEN job); never once the seller approved or the job closed (lh-authz-rls re-review, 11-01: else the Helpr
           -- could read a live listing's floor, and its later changes, and lowball as a buyer).
           -- CHANGED (DEC-522 review): nor once the seller took it over as her own draft (decided).
           CASE WHEN i.status IN ('draft', 'pending_seller_approval') AND l.decided_at IS NULL
                 AND j.status::text IN ('accepted', 'in_progress', 'revision_requested')
                THEN pv.floor_price_cents END,
           i.area_label,
           -- After the seller decides, the Helpr sees only that it was decided, never the listing's later life.
           -- CHANGED (DEC-522 review): a draft the seller took over reads 'approved'.
           CASE WHEN i.status IN ('draft', 'pending_seller_approval') AND l.decided_at IS NULL THEN i.status
                WHEN i.status = 'withdrawn' AND l.decided_at IS NOT NULL THEN 'declined'
                ELSE 'approved' END,
           (SELECT count(*)::integer FROM public.declutter_item_photos ph WHERE ph.item_id = i.id),
           l.sent_at
      FROM public.declutter_listed_for_seller l
      JOIN public.declutter_items i ON i.id = l.item_id
      JOIN public.jobs j ON j.id = l.job_id
      LEFT JOIN public.declutter_item_private pv ON pv.item_id = i.id
     WHERE l.job_id = p_job_id AND l.helpr_id = (SELECT auth.uid())
     ORDER BY l.created_at;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_helpr_job_listings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_helpr_job_listings(uuid) TO authenticated, service_role;
