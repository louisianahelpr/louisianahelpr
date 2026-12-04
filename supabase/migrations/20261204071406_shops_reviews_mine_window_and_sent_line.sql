-- Fix queue 12-03 Q5-106 (Shops trust): SHO-430, SHO-428, SHO-436.
--
-- SHO-430: shops_shop_reviews marks the caller's own review ('mine', a boolean, never the reviewer's id). The page
--   showed Report on every row, and reporting your own review failed with report_own_content after the form.
--   Restated VERBATIM from its newest CREATE (20261112201612_shops_review_first_name.sql) plus the one key.
-- SHO-428: reviews close 30 days after the handover and while the order has an open problem report (shop_handovers
--   problem_at set and not yet settled) or a chargeback (digital_access_revoked_at, set by shop_digital_dispute_event
--   on an open or lost chargeback). shops_leave_review refuses 'review_window_closed'; shops_my_order_review returns
--   can_review = false the same way. Both restated VERBATIM from their newest CREATE (20261105230819).
-- SHO-436: shops_my_order_review's 'mine' also carries 'public' and 'shows_on' for the card's sent line.
--
-- MONEY: none. AUTHZ: same callers, same grants; the new helper is service_role only.
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT restated.
-- Proof: src/test/pglite/shopsReviewsMineWindow.pglite.mjs (3x; NEW_MIGRATION=skip red).

-- The order's review window: handed over, at most 30 days ago, no open problem report, no open or lost chargeback.
CREATE OR REPLACE FUNCTION public.shop_order_review_window_open(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_order_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN COALESCE((
    SELECT o.handed_over_at IS NOT NULL
       AND o.handed_over_at >= now() - interval '30 days'
       AND o.digital_access_revoked_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h
                        WHERE h.order_id = o.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL)
      FROM public.shop_orders o
     WHERE o.id = p_order_id), false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_review_window_open(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_review_window_open(uuid) TO service_role;

-- shops_leave_review (SHO-428).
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

-- shops_my_order_review (SHO-428, SHO-436).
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
    'can_review', o.handed_over_at IS NOT NULL AND r.id IS NULL AND public.shop_order_review_window_open(o.id),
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

-- shops_shop_reviews (SHO-430).
CREATE OR REPLACE FUNCTION public.shops_shop_reviews(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_rating numeric;
  v_count integer;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT rr.rating, rr.review_count INTO v_rating, v_count FROM public.shop_review_rating(p_shop_id) rr;
  RETURN jsonb_build_object(
    'rating', v_rating,
    'review_count', COALESCE(v_count, 0),
    'reviews', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'stars', x.stars, 'comment', x.comment, 'created_at', x.created_at,
                                          -- NEW (SHO-430): true on the caller's own review (a flag, never the id), so
                                          -- the page shows "Your review" there and no Report.
                                          'mine', x.reviewer_id IS NOT DISTINCT FROM v_uid,
                                          -- NEW (S052): "First L." under the profile reviews' rules (20261103224601: verified, never
                                          -- banned, not deleted, not out of Declutter, not under 18), hidden across a block or an
                                          -- active ban (declutter_names_hidden, 20261112010100) and for a test reviewer; else "A neighbor".
                                          'reviewer_name', CASE
                                            WHEN x.reviewer_id IS NULL OR public.declutter_names_hidden(v_uid, x.reviewer_id)
                                                 OR public.is_test_member(x.reviewer_id) THEN 'A neighbor'
                                            ELSE public.member_display_name(
                                              (SELECT rp.full_name FROM public.profiles rp
                                                WHERE rp.user_id = x.reviewer_id
                                                  AND rp.email_verified
                                                  AND rp.ban_status IS DISTINCT FROM 'banned'
                                                  AND rp.ban_status IS DISTINCT FROM 'temp_banned'
                                                  AND rp.ban_status IS DISTINCT FROM 'permanently_banned'
                                                  AND rp.anonymized_at IS NULL
                                                  AND NOT public.declutter_member_out(rp.user_id)
                                                  AND NOT COALESCE(public.member_under_18(rp.user_id), true)
                                                LIMIT 1)) END)
                       ORDER BY x.created_at DESC, x.id)
        FROM (SELECT r.id, r.stars, r.comment, r.created_at, r.reviewer_id FROM public.shop_reviews r
               WHERE r.shop_id = p_shop_id AND r.reviewer_side = 'buyer' AND public.shop_review_public(r.id)
               ORDER BY r.created_at DESC, r.id LIMIT 100) x), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_reviews(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_reviews(uuid) TO authenticated, service_role;
