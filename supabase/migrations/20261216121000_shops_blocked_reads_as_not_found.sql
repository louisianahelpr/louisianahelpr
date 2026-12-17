-- Shops deep audit 12-03, SHO-159 (Medium/Low lane ml-sho-04): blocked reads as not found.
--
-- shops_get_shop, shops_shop_items, shops_shop_reviews and shops_set_follow (following) checked only shop_visible_to,
-- which has no block check, while the rest of the page did (shops_order_terms, shops_open_talk,
-- shops_send_custom_request). A blocked member saw the shop, could Follow it (padding the count; alerts skip them),
-- then hit "This shop isn't available." in the order section, a refused custom request and "You can't message each
-- other". Following Declutter's rule (declutter_set_watch: blocked reads as not found), each of the four now answers
-- shop_not_found (PT404) across a block in either direction, so the page shows its "not found" card. Unfollow stays
-- open (it needs no visibility, review finding 1 of 20261103084609).
--
-- Each is restated verbatim from its newest body (named above each), with only the block check added right after its
-- shop_visible_to check, and its grants restated. Replay-safe: CREATE OR REPLACE with unchanged signatures.
-- PGlite proof: src/test/pglite/shopsBlockedReadsNotFound.pglite.mjs.

-- shops_get_shop: restated from 20261207111018_shops_closed_left_out_for_owner.sql.
CREATE OR REPLACE FUNCTION public.shops_get_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_s public.shops%ROWTYPE;
  v_mine boolean;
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
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  -- CHANGED (SHO-036): a closed shop is not found, for its owner too. shops_my_shop_id answers NULL for it ("Open a
  -- shop"), so the owner must not land on its setup card and owner controls.
  IF v_s.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_mine := v_s.owner_id = v_uid;
  SELECT r.rating, r.review_count INTO v_rating, v_count FROM public.shop_owner_rating(v_s.owner_id) r;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'owner_id', v_s.owner_id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    -- SHO-156 (20261206213619): the category's words, so the page paints from this one read (shops_public_shop's line).
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'pin_lat', v_s.pin_lat,
    'pin_lng', v_s.pin_lng,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    -- SHO-322 (12-03): buyers can ask for a custom order (switch on, pickup address and an open day).
    'takes_custom', public.shop_takes_custom(v_s.id),
    -- SHO-038 (12-03): the shop can take an order at all. The same rule as trg_shop_orders_need_pickup_address,
    -- which refuses every shop_orders insert (downloads too) while the shop has no pickup address.
    -- CHANGED 20261204072422: the trigger's rule through the service-only helper (no table read in this body).
    'takes_orders', public.shop_takes_orders(v_s.id),
    'paused', v_s.paused,
    'badges', public.shop_badges(v_s.id),
    'rating', v_rating,
    'review_count', COALESCE(v_count, 0),
    'follower_count', (SELECT count(*) FROM public.shop_follows f WHERE f.shop_id = v_s.id),
    'following', EXISTS (SELECT 1 FROM public.shop_follows f WHERE f.shop_id = v_s.id AND f.user_id = v_uid),
    'mine', v_mine,
    'sos_number', CASE WHEN v_mine THEN v_s.sos_number END,
    -- NEW (SHO-037): where the owner's own number stands, for the line under the field: 'waiting' (not checked yet),
    -- 'registered' (checked and found) or 'not_found' (checked, not on the Secretary of State site). NULL to anyone
    -- else and with no number.
    'sos_status', CASE WHEN v_mine AND v_s.sos_number IS NOT NULL THEN
                    CASE WHEN v_s.sos_verified_at IS NOT NULL THEN 'registered'
                         WHEN v_s.sos_check_result = 'not_found' THEN 'not_found'
                         ELSE 'waiting' END END,
    'hidden', CASE WHEN v_mine THEN v_s.hidden_at IS NOT NULL END,
    'hidden_reason', CASE WHEN v_mine THEN v_s.hidden_reason END,
    -- NEW (Social pages, 12-03): the shop's Instagram, Facebook and TikTok links (no website: owner Q3 no).
    'links', CASE WHEN v_mine OR (NOT v_s.paused AND v_s.hidden_at IS NULL)
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'storage_path', ph.storage_path, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'created_at', v_s.created_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_get_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid) TO authenticated, service_role;

-- shops_shop_items: restated from 20261207114756_shops_service_at_buyer_every_service.sql.
CREATE OR REPLACE FUNCTION public.shops_shop_items(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_mine boolean;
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
  v_mine := EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id,
             'kind', i.kind,
             'subtype', i.subtype,
             'status', CASE WHEN v_mine THEN i.status ELSE 'live' END,
             'title', i.title,
             'description', i.description,
             'price_cents', i.price_cents,
             'lead_time_days', i.lead_time_days,
             'stock_count', i.stock_count,
             'home_kitchen', i.kind = 'home_food',
             -- CHANGED (SHO-353): done at the buyer's place, for any service (was carpet or furniture cleaning only).
             'at_buyer', i.at_buyer AND i.kind = 'service',
             'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'position', ph.position)
                                          ORDER BY ph.position)
                                   FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
           ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
      FROM public.shop_items i
     WHERE i.shop_id = p_shop_id
       AND (CASE WHEN v_mine THEN i.status <> 'withdrawn'
                 -- D12: a shop that turned selling off shows visitors no items.
                 ELSE i.status = 'live' AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.offers_selling) END)), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_items(uuid) TO authenticated, service_role;

-- shops_shop_reviews: restated from 20261204071406_shops_reviews_mine_window_and_sent_line.sql.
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
               ORDER BY r.created_at DESC, r.id LIMIT 100) x), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_reviews(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_reviews(uuid) TO authenticated, service_role;

-- shops_set_follow: restated from 20261103084609_shops_declutter_follow_watch_ai_check_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.shops_set_follow(p_shop_id uuid, p_follow boolean)
RETURNS boolean
LANGUAGE plpgsql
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
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_follow IS NULL THEN
    RAISE EXCEPTION 'invalid_follow' USING ERRCODE = '22023';
  END IF;
  -- Unfollow needs no visibility: a member can always drop their own follow,
  -- even once the shop is hidden or its owner banned (review finding 1). It
  -- deletes only the caller's own row and answers the same either way.
  IF NOT p_follow THEN
    DELETE FROM public.shop_follows WHERE user_id = v_uid AND shop_id = p_shop_id;
    RETURN false;
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- NEW (SHO-159): a member and a shop owner who blocked each other (either way) read each other's shop as not found,
  -- as Declutter does (declutter_set_watch). The owner never blocks themselves, so their own shop is unchanged.
  IF COALESCE(public.are_users_blocked(v_uid, (SELECT s.owner_id FROM public.shops s WHERE s.id = p_shop_id)), false) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid) THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.shop_follows (user_id, shop_id) VALUES (v_uid, p_shop_id)
  ON CONFLICT (user_id, shop_id) DO NOTHING;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_follow(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_follow(uuid, boolean) TO authenticated, service_role;
