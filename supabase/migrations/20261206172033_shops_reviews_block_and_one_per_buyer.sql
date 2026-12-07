-- Fix queue 12-03, packet Q1-27 (Shops trust): SHO-416, SHO-417.
--
-- SHO-416: a blocked member could still leave a review. shops_leave_review and shops_my_order_review never called
--   are_users_blocked, although orders, chat and custom requests do. Now shops_leave_review raises 'review_blocked'
--   when either side blocked the other, and shops_my_order_review returns can_review = false then, so the card shows no
--   "Leave a review". Both restated VERBATIM from their newest CREATE (20261204071406_shops_reviews_mine_window_and_
--   sent_line.sql); only the lines marked NEW (SHO-416) are new.
-- SHO-417: one buyer could stack many reviews into a shop's rating (a friend with three $1 orders gave a new shop a 5.0
--   and lifted it in the "nearest, then rating" browse sort). shop_review_rating (newest CREATE 20261105230819) now
--   counts only each buyer's LATEST public review of the shop, and the 3-review floor counts distinct buyers. Every
--   review still shows in the list (shops_shop_reviews is unchanged). A review whose reviewer deleted their account
--   (reviewer_id NULL) counts on its own, never merged with other deleted reviewers.
--
-- MONEY: none. AUTHZ: same callers, same grants (are_users_blocked is called with the caller as one of the pair).
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT restated.
-- Proof: src/test/pglite/shopsReviewsBlockAndOnePerBuyer.pglite.mjs (3x; NEW_MIGRATION=skip red).
-- Guard: src/test/fixQueue1203/q1-27.test.ts.

-- SHO-417: the shop's rating, one review per buyer (their latest public one); the average only at 3 or more buyers.
CREATE OR REPLACE FUNCTION public.shop_review_rating(p_shop_id uuid)
RETURNS TABLE (rating numeric, review_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN count(*) >= 3 THEN round(avg(x.stars)::numeric, 1) END, count(*)::integer
    FROM (SELECT DISTINCT ON (COALESCE(r.reviewer_id, r.id)) r.stars
            FROM public.shop_reviews r
           WHERE r.shop_id = p_shop_id AND r.reviewer_side = 'buyer' AND public.shop_review_public(r.id)
           ORDER BY COALESCE(r.reviewer_id, r.id), r.created_at DESC, r.id DESC) x;
$fn$;
REVOKE ALL ON FUNCTION public.shop_review_rating(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_review_rating(uuid) TO service_role;

-- shops_leave_review (SHO-416).
CREATE OR REPLACE FUNCTION public.shops_leave_review(p_order_id uuid, p_stars integer, p_comment text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders%ROWTYPE;
  v_owner uuid;
  v_side text;
  v_comment text := NULLIF(btrim(COALESCE(p_comment, '')), '');
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF FOUND THEN
    SELECT owner_id INTO v_owner FROM public.shops WHERE id = o.shop_id;
  END IF;
  v_side := CASE WHEN o.id IS NULL OR v_owner IS NULL THEN NULL
                 WHEN o.buyer_id = v_uid THEN 'buyer'
                 WHEN v_owner = v_uid THEN 'shop' END;
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- NEW (SHO-416): a block between the two sides stops reviews, as it stops orders, chat and custom requests. The
  -- caller is one of the pair, so are_users_blocked answers (20260926034721); a deleted other side (NULL) is no block.
  IF COALESCE(public.are_users_blocked(v_uid, CASE WHEN v_side = 'buyer' THEN v_owner ELSE o.buyer_id END), false) THEN
    RAISE EXCEPTION 'review_blocked' USING ERRCODE = '42501',
      HINT = 'You can''t review each other because one of you blocked the other.';
  END IF;
  IF o.handed_over_at IS NULL THEN
    RAISE EXCEPTION 'not_handed_over' USING ERRCODE = '55000', HINT = 'Reviews open after the handover.';
  END IF;
  -- NEW (SHO-428): reviews close 30 days after the handover, and while the order has an open problem report or a
  -- chargeback (the same 30-day window and dispute bar Jobs uses, src/lib/reviewWindow.ts).
  IF NOT public.shop_order_review_window_open(o.id) THEN
    RAISE EXCEPTION 'review_window_closed' USING ERRCODE = '55000',
      HINT = 'Reviews close 30 days after the handover, and while a problem with the order is open.';
  END IF;
  IF p_stars IS NULL OR p_stars NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'invalid_stars' USING ERRCODE = '22023';
  END IF;
  IF v_comment IS NOT NULL AND char_length(v_comment) > 1000 THEN
    RAISE EXCEPTION 'comment_too_long' USING ERRCODE = '22023';
  END IF;
  IF v_comment IS NOT NULL AND public.contact_leak_reason(v_comment) IS NOT NULL THEN
    RAISE EXCEPTION 'review_contact_info' USING ERRCODE = '23514',
      HINT = 'Reviews cannot include phone numbers, emails or links.';
  END IF;
  INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, is_seed)
  VALUES (o.id, o.shop_id, v_uid, CASE WHEN v_side = 'buyer' THEN v_owner ELSE o.buyer_id END, v_side, p_stars, v_comment,
          COALESCE(o.is_seed, false))
  ON CONFLICT (order_id, reviewer_side) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '23505';
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_leave_review(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_leave_review(uuid, integer, text) TO authenticated, service_role;

-- shops_my_order_review (SHO-416).
CREATE OR REPLACE FUNCTION public.shops_my_order_review(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders%ROWTYPE;
  v_owner uuid;
  v_side text;
  r public.shop_reviews%ROWTYPE;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF FOUND THEN
    SELECT owner_id INTO v_owner FROM public.shops WHERE id = o.shop_id;
  END IF;
  v_side := CASE WHEN o.id IS NULL OR v_owner IS NULL THEN NULL
                 WHEN o.buyer_id = v_uid THEN 'buyer'
                 WHEN v_owner = v_uid THEN 'shop' END;
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.shop_reviews WHERE order_id = o.id AND reviewer_side = v_side;
  RETURN jsonb_build_object(
    'side', v_side,
    -- CHANGED (SHO-428): also false once the 30 days after the handover are over or while a problem is open.
    'can_review', o.handed_over_at IS NOT NULL AND r.id IS NULL AND public.shop_order_review_window_open(o.id)
                  -- NEW (SHO-416): no "Leave a review" across a block (shops_leave_review refuses 'review_blocked').
                  AND NOT COALESCE(public.are_users_blocked(v_uid, CASE WHEN v_side = 'buyer' THEN v_owner ELSE o.buyer_id END), false),
    -- CHANGED (SHO-436): whether the member's own review shows yet, and the day it shows on its own (14 days after the
    -- handover, Chicago day), so the card can say so instead of the same "Review sent" line forever.
    'mine', CASE WHEN r.id IS NULL THEN NULL
                 ELSE jsonb_build_object('stars', r.stars, 'comment', r.comment, 'created_at', r.created_at,
                                         'public', public.shop_review_public(r.id),
                                         'shows_on', ((o.handed_over_at + interval '14 days') AT TIME ZONE 'America/Chicago')::date) END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_order_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_order_review(uuid) TO authenticated, service_role;
