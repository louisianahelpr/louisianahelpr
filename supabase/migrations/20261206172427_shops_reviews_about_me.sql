-- SHO-415 (fix queue 12-03, packet Q1-27): a shop's review of its buyer was written but shown nowhere.
-- ShopOrderReview offers the shop "How was this buyer?" with the placeholder "Shown to the buyer", and
-- shops_leave_review stores it with reviewer_side = 'shop'. No reader returned those rows: shops_shop_reviews reads
-- buyer-side reviews only, and You > Reviews about you read Jobs and Declutter only.
-- Now: shops_reviews_about_me() returns the shop-side reviews written ABOUT the caller (reviewee_id = auth.uid()),
-- only once each is public by the shared blind rule (shop_review_public: not removed; handed over 14+ days ago or both
-- sides reviewed; a test review hidden under the seed switch). Each row carries the review id (for Report: the
-- report trigger already takes a review the reporter is the reviewee of, 20261112094500), the stars, the words, the
-- date and the SHOP's name (the shop the buyer ordered from), never the owner's name or id.
-- NOT HERE: counting these reviews in the buyer's person rating (get_public_profile_stats); left open in the report.
-- MONEY: none. AUTHZ: one new member read, the caller's own rows only (auth.uid(), never an argument); EXECUTE revoked
-- from PUBLIC and anon. REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT idempotent.
-- Proof: src/test/pglite/shopsReviewsAboutMe.pglite.mjs (3x). Guard: src/test/fixQueue1203/q1-27.test.ts.

CREATE OR REPLACE FUNCTION public.shops_reviews_about_me()
RETURNS TABLE (id uuid, stars smallint, comment text, created_at timestamptz, shop_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT r.id, r.stars, r.comment, r.created_at, s.name
      FROM public.shop_reviews r
      JOIN public.shops s ON s.id = r.shop_id
     WHERE r.reviewee_id = v_uid
       AND r.reviewer_side = 'shop'
       AND public.shop_review_public(r.id)
     ORDER BY r.created_at DESC, r.id
     LIMIT 200;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_reviews_about_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_reviews_about_me() TO authenticated, service_role;
