-- Fix queue 12-03, packet Q2-07, SHO-156: the shop page waited for the category list before it painted.
--
-- shops_get_shop RESTATED VERBATIM from 20261206172709; the ONLY change is 'category_label', the same expression
-- shops_public_shop already returns, so ShopView no longer needs a second read to name the shop's category.
-- Read only. Same callers, same grants. REPLAY-SAFE: CREATE OR REPLACE.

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
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  v_mine := v_s.owner_id = v_uid;
  SELECT r.rating, r.review_count INTO v_rating, v_count FROM public.shop_owner_rating(v_s.owner_id) r;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'owner_id', v_s.owner_id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    -- CHANGED (SHO-156): the category's words, so the page paints from this one read (shops_public_shop's line).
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
