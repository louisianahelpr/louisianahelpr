-- SHO-432 (Shops audit 12-03, lane ml-1216 sho-06): a shop's reviews list stopped at the newest 100 while its rating
-- counted every review, so a busy shop's older reviews could not be read. shops_shop_reviews takes an optional
-- (created_at, id) cursor; the shop page's "Show more reviews" passes the last review it holds.
--
--   shops_shop_reviews   VERBATIM from 20261204071406 plus p_before_at / p_before_id (NEW below). DROP + CREATE
--                        (new arguments), same grants on the new signature.
--
-- Read only (STABLE); no money. REPLAY-SAFETY: DROP IF EXISTS on the old signature, CREATE OR REPLACE, grants restated.

-- CHANGED (SHO-432): two optional cursor arguments, so the old one-argument function is dropped first (a second
-- overload would make a one-argument call ambiguous). A call with only p_shop_id reads the newest 100, as before.
DROP FUNCTION IF EXISTS public.shops_shop_reviews(uuid);
CREATE OR REPLACE FUNCTION public.shops_shop_reviews(p_shop_id uuid, p_before_at timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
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
  -- NEW (SHO-159): a member and a shop owner who blocked each other (either way) read each other's shop as not found,
  -- as Declutter does (declutter_set_watch). The owner never blocks themselves, so their own shop is unchanged.
  IF COALESCE(public.are_users_blocked(v_uid, (SELECT s.owner_id FROM public.shops s WHERE s.id = p_shop_id)), false) THEN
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
                 -- NEW (SHO-432): "Show more reviews" reads the 100 after the last one held (same order: newest first, then id).
                 AND (p_before_at IS NULL
                      OR r.created_at < p_before_at
                      OR (r.created_at = p_before_at AND p_before_id IS NOT NULL AND r.id > p_before_id))
               ORDER BY r.created_at DESC, r.id LIMIT 100) x), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_reviews(uuid, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_reviews(uuid, timestamptz, uuid) TO authenticated, service_role;
