-- FTUD-280 / FTUD-281 meet Q5-39 (integration of land/ftud-1211, 2026-12-11).
-- 20261212001030 (FTUD-280/281) and 20261212010000 (Q5-39 DEC-509/DEC-511) both restated declutter_leave_review and
-- declutter_visible_reviews from 20261208040000, each with only its own change. 20261212010000 sorts later, so alone it
-- would drop FTUD-280's offered-tags check and FTUD-281's response_text column from the list. This restates
-- 20261212010000's bodies with FTUD-280/281's CHANGED lines added back, and nothing else:
--   declutter_leave_review: tags checked against declutter_review_tags_offered (FTUD-280), keeps other_side_gone (DEC-511).
--   declutter_visible_reviews: returns mine (DEC-509) and response_text (FTUD-281).
-- declutter_review_tags_offered, response_text/response_at and declutter_reply_to_review come from 20261212001030.
-- MONEY: none. AUTHZ: none new (same grants; DROP clears them and they are given again below, never anon).
-- REPLAY-SAFE: CREATE OR REPLACE; DROP FUNCTION IF EXISTS then CREATE (a RETURNS TABLE change needs the drop).

CREATE OR REPLACE FUNCTION public.declutter_leave_review(p_order_id uuid, p_stars integer, p_comment text, p_tags text[] DEFAULT '{}')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_id uuid;
  v_tags text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (DEC-511): the other person deleted their account (their id on the order is NULL): nobody would read it.
  IF (CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END) IS NULL THEN
    RAISE EXCEPTION 'other_side_gone' USING ERRCODE = '55000', HINT = 'This member left Louisiana Helpr.';
  END IF;
  IF o.status <> 'handed_over' THEN
    RAISE EXCEPTION 'not_handed_over' USING ERRCODE = '55000', HINT = 'Reviews open after the handover.';
  END IF;
  -- CHANGED (DEC-497): reviews close when they go public (declutter_visible_reviews: 14 days after the handover), so
  -- nobody reads the other side's review and then answers it.
  IF o.handed_over_at IS NOT NULL AND o.handed_over_at <= now() - interval '14 days' THEN
    RAISE EXCEPTION 'review_window_closed' USING ERRCODE = '55000', HINT = 'Reviews close 14 days after the handover.';
  END IF;
  -- CHANGED (DEC-498): a sale refunded in full was undone (the order stays handed_over), so it takes no review.
  IF NOT NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)) THEN
    RAISE EXCEPTION 'sale_refunded' USING ERRCODE = '55000', HINT = 'This sale was refunded in full, so it can''t be reviewed.';
  END IF;
  IF p_stars IS NULL OR p_stars NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'invalid_stars' USING ERRCODE = '22023';
  END IF;
  p_comment := NULLIF(btrim(p_comment), '');
  IF p_comment IS NOT NULL AND char_length(p_comment) > 1000 THEN
    RAISE EXCEPTION 'comment_too_long' USING ERRCODE = '22023';
  END IF;
  IF p_comment IS NOT NULL AND public.contact_leak_reason(p_comment) IS NOT NULL THEN
    RAISE EXCEPTION 'review_contact_info' USING ERRCODE = '23514',
      HINT = 'Reviews cannot include phone numbers, emails or links.';
  END IF;
  -- Q2265: each tag once, only from this side's list.
  v_tags := ARRAY(SELECT DISTINCT t FROM unnest(coalesce(p_tags, '{}')) AS t WHERE t IS NOT NULL ORDER BY t);
  -- CHANGED (FTUD-280): a new review may carry only the OFFERED tags; old rows keep the retired ones (allowed list).
  IF NOT (v_tags <@ public.declutter_review_tags_offered(v_side)) THEN
    RAISE EXCEPTION 'invalid_tags' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, tags)
  VALUES (o.id, v_uid, CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, v_side, p_stars, p_comment, v_tags)
  ON CONFLICT (order_id, reviewer_side) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '23505';
  END IF;
  RETURN v_id;
END;
$fn$;


DROP FUNCTION IF EXISTS public.declutter_visible_reviews(uuid);
CREATE FUNCTION public.declutter_visible_reviews(p_user_id uuid)
RETURNS TABLE (id uuid, reviewer_side text, stars smallint, comment text, created_at timestamptz, tags text[], mine boolean, response_text text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- No order id (lh-authz-rls review 2.5); a test account's review stays hidden under the seed switch (Q552).
  -- CHANGED (FTUD-281): the reviewee's one public reply rides along, after Q5-39's `mine`.
  SELECT r.id, r.reviewer_side, r.stars, r.comment, r.created_at, r.tags, (r.reviewer_id = (SELECT auth.uid())) AS mine,
         r.response_text
    FROM public.declutter_reviews r
    JOIN public.declutter_orders o ON o.id = r.order_id
   WHERE r.reviewee_id = p_user_id
     AND r.removed_at IS NULL  -- A3-75: an admin removed it after a report
     AND (SELECT auth.uid()) IS NOT NULL
     AND (r.reviewer_id = (SELECT auth.uid())
          OR o.handed_over_at <= now() - interval '14 days'
          OR (SELECT count(*) FROM public.declutter_reviews r2 WHERE r2.order_id = r.order_id) = 2)
     AND (r.reviewee_id = (SELECT auth.uid()) OR r.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
     -- CHANGED (DEC-498): the list leaves out what the star rating leaves out (get_public_profile_stats): test data
     -- (b62), a review between two accounts of one person (owner 11-05, L4), and a sale refunded in full.
     AND r.is_seed IS NOT TRUE
     AND o.is_seed IS NOT TRUE
     AND NOT public.is_test_member(r.reviewer_id)
     AND NOT public.is_test_member(r.reviewee_id)
     AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)
     AND o.status = 'handed_over'
     AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
   ORDER BY r.created_at DESC;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_visible_reviews(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_visible_reviews(uuid) TO authenticated, service_role;
