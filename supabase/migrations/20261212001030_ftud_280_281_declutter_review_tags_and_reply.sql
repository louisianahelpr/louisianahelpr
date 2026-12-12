-- FTUD-280 / FTUD-281 (Declutter first-time-user audit 2026-12-11, LOW): Declutter review tags and a public reply.
--
-- FTUD-280: the seller's quick tags about a buyer offered "Paid fast", which means nothing on Declutter (the buyer
-- pays at checkout, before anything else happens). The seller now picks from "Picked up as planned" and "Clear
-- messages" (with Friendly and Easy to deal with). declutter_review_tags_for stays the APPEND-ONLY allowed list that
-- the table CHECK reads (20261021023530: removing a tag would make any later UPDATE of an old row carrying it fail), so
-- the two new tags are appended there and a new declutter_review_tags_offered is the list a NEW review may use
-- (declutter_leave_review and the review sheet). Old reviews keep on_time / paid_fast and still show them.
--
-- FTUD-281: a member hit with an unfair Declutter review could only Report it; a job review can be answered in public
-- (respond_to_review). declutter_reviews gains response_text / response_at, and declutter_reply_to_review lets the
-- reviewee answer ONCE (it refuses a second reply: 'already_replied'), only a review that is public under the blind
-- rule and not removed, 1 to 500 characters, behind the 'declutter' switch. declutter_visible_reviews returns the
-- reply, so it shows under the review on the profile and in Reviews about you.
--
-- Restated bodies: declutter_leave_review and declutter_visible_reviews are 20261208040000's, measured equal to prod
-- (prosrc md5 acb95e4e3e70656d9acb16077ce196a7 / bfd54bc62690c03a5583948036e93540, read-only check 2026-12-11), with
-- only the CHANGED lines different. declutter_review_tags_for was 951087d36e147979d277418c496af86b (= 20261021023530).
-- A RETURNS TABLE change needs DROP + CREATE; grants are restated as live (authenticated, service_role; never anon).
-- Proof: src/test/pglite/ftud280DeclutterReviewTagsReply.pglite.mjs (applies 3x; RED with NEW_MIGRATION=skip).
-- Replay-safe: IF NOT EXISTS / OR REPLACE / DROP IF EXISTS throughout.

-- ── FTUD-280: tags ──
CREATE OR REPLACE FUNCTION public.declutter_review_tags_for(p_side text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE p_side
    WHEN 'buyer'  THEN ARRAY['as_described', 'easy_pickup', 'friendly', 'fair_price']
    WHEN 'seller' THEN ARRAY['on_time', 'paid_fast', 'friendly', 'easy_to_deal', 'picked_up_as_planned', 'clear_messages']
  END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_review_tags_for(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_review_tags_for(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_review_tags_offered(p_side text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE p_side
    WHEN 'buyer'  THEN ARRAY['as_described', 'easy_pickup', 'friendly', 'fair_price']
    WHEN 'seller' THEN ARRAY['picked_up_as_planned', 'clear_messages', 'friendly', 'easy_to_deal']
  END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_review_tags_offered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_review_tags_offered(text) TO authenticated, service_role;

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

-- ── FTUD-281: one public reply ──
ALTER TABLE public.declutter_reviews ADD COLUMN IF NOT EXISTS response_text text;
ALTER TABLE public.declutter_reviews ADD COLUMN IF NOT EXISTS response_at timestamptz;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'declutter_reviews_response_len') THEN
    ALTER TABLE public.declutter_reviews
      ADD CONSTRAINT declutter_reviews_response_len
      CHECK (response_text IS NULL OR char_length(response_text) BETWEEN 1 AND 500);
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.declutter_reply_to_review(p_review_id uuid, p_reply text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_text text := btrim(coalesce(p_reply, ''));
  r public.declutter_reviews;
  o public.declutter_orders;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_text) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_reply' USING ERRCODE = '22023', HINT = 'A reply is 1 to 500 characters.';
  END IF;
  SELECT * INTO r FROM public.declutter_reviews WHERE id = p_review_id FOR UPDATE;
  -- Only the person the review is about, and only a review that is up (not removed by admin).
  IF r.id IS NULL OR r.reviewee_id IS DISTINCT FROM v_uid OR r.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Only once it is public under the blind rule (declutter_visible_reviews), so a reply never answers a hidden review.
  SELECT * INTO o FROM public.declutter_orders WHERE id = r.order_id;
  -- IS NOT TRUE: an order with no handed_over_at (NULL) is not public by time, so the refusal still fires.
  IF (o.handed_over_at <= now() - interval '14 days'
      OR (SELECT count(*) FROM public.declutter_reviews r2 WHERE r2.order_id = r.order_id) = 2) IS NOT TRUE THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF r.response_text IS NOT NULL THEN
    RAISE EXCEPTION 'already_replied' USING ERRCODE = '23505', HINT = 'You can reply to a review once.';
  END IF;
  UPDATE public.declutter_reviews SET response_text = v_text, response_at = now() WHERE id = r.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_reply_to_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_reply_to_review(uuid, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.declutter_visible_reviews(uuid);
CREATE OR REPLACE FUNCTION public.declutter_visible_reviews(p_user_id uuid)
RETURNS TABLE (id uuid, reviewer_side text, stars smallint, comment text, created_at timestamptz, tags text[], response_text text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- No order id (lh-authz-rls review 2.5); a test account's review stays hidden under the seed switch (Q552).
  -- CHANGED (FTUD-281): the reviewee's one public reply rides along.
  SELECT r.id, r.reviewer_side, r.stars, r.comment, r.created_at, r.tags, r.response_text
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
