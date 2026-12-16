-- Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15): what the shared shop link (PublicShopView) can say.
--
-- SHO-170: the link page never showed review words (shops_shop_reviews is members-only, 20261111021548). It now gets
--   the same public buyer reviews a member reads, as stars, words and date only (no id, reviewer or name).
-- SHO-171: a preorder item read "Ready the same day" on the link page; each item now carries its preorder terms
--   (the shops_item_preorders computation) so the cards say "Preorder · ready by ...".
-- SHO-172: the page could not tell whether the shop takes custom orders; it now gets takes_custom
--   (shop_takes_custom, the member page's own rule).
--
-- shops_public_shop restated from its newest body, 20261203192627_shops_social_pages.sql; everything else, the paused
-- answer and the grants included, is unchanged. Replay-safe: CREATE OR REPLACE. PGlite proof:
-- src/test/pglite/shopsPublicPageMore.pglite.mjs.

CREATE OR REPLACE FUNCTION public.shops_public_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_s public.shops%ROWTYPE;
  v_today date := public.shop_local_today();
BEGIN
  IF p_shop_id IS NULL OR NOT public.shop_link_visible(p_shop_id) THEN
    -- NEW (S044): a PAUSED shop that is otherwise link-visible (the switch is on, not hidden, not a hidden test
    -- shop, the owner in good standing) answers its name and paused = true, nothing else, so a guest with a
    -- shared link reads "<Shop> is paused for now" instead of "not found". Every other refusal stays NULL.
    IF p_shop_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.feature_switches f
                    WHERE f.key = 'shops' AND f.audience IN ('testers', 'everyone'))
       AND public.shop_state_ok(p_shop_id) THEN
      SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id AND paused;
      IF FOUND THEN
        RETURN jsonb_build_object('id', v_s.id, 'name', v_s.name, 'paused', true);
      END IF;
    END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'group_label', (SELECT c.group_label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    'badges', public.shop_badges(v_s.id),
    -- CHANGED (Shops H9, Q2207): the SHOP's own rating from its buyers' reviews, only at 3 or more reviews
    -- (shop_review_rating returns no average below that), never the owner's person rating.
    'rating', (SELECT rr.rating FROM public.shop_review_rating(v_s.id) rr),
    'review_count', (SELECT CASE WHEN rr.rating IS NULL THEN 0 ELSE rr.review_count END FROM public.shop_review_rating(v_s.id) rr),
    -- NEW (Social pages, 12-03): only while the shop is open (shop_link_visible already refuses a hidden or
    -- paused shop; said again here so a later change to that rule cannot show them).
    -- NEW (SHO-172): whether the shop takes custom orders now (the member page's own rule, shop_takes_custom), so
    -- the link page can say "Takes custom orders: sign up to ask".
    'takes_custom', public.shop_takes_custom(v_s.id),
    -- NEW (SHO-170): the same public buyer reviews a member reads (shops_shop_reviews: buyer side, shop_review_public,
    -- newest 100), as stars, words and date only: no id, no reviewer, no name.
    'reviews', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('stars', x.stars, 'comment', x.comment, 'created_at', x.created_at)
                       ORDER BY x.created_at DESC, x.id)
        FROM (SELECT r.id, r.stars, r.comment, r.created_at FROM public.shop_reviews r
               WHERE r.shop_id = v_s.id AND r.reviewer_side = 'buyer' AND public.shop_review_public(r.id)
               ORDER BY r.created_at DESC, r.id LIMIT 100) x), '[]'::jsonb),
    'links', CASE WHEN NOT v_s.paused AND v_s.hidden_at IS NULL
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'items', CASE WHEN v_s.offers_selling THEN COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', i.id,
                        'kind', i.kind,
                        'subtype', i.subtype,
                        'status', 'live',
                        'title', i.title,
                        'description', i.description,
                        'price_cents', i.price_cents,
                        'lead_time_days', i.lead_time_days,
                        'stock_count', i.stock_count,
                        -- NEW (S2-038): the item has option lists, so price_cents is its lowest option ("From $18").
                        'has_options', cardinality(i.option_names) > 0,
                        'home_kitchen', i.kind = 'home_food',
                        -- NEW (SHO-171): a preorder item's terms, as shops_item_preorders reads them for members, so the
                        -- link page says "Preorder · ready by ..." and never "Ready the same day". NULL otherwise.
                        'preorder', CASE WHEN i.preorder_ready_by IS NULL THEN NULL ELSE jsonb_build_object(
                          'item_id', i.id, 'ready_by', i.preorder_ready_by, 'goal', i.preorder_goal::integer,
                          'goal_by', i.preorder_goal_by, 'cap', i.preorder_cap::integer,
                          'ordered', public.shop_preorder_units(i.id, true),
                          'goal_met', i.preorder_goal_met_at IS NOT NULL, 'goal_missed', i.preorder_goal_missed_at IS NOT NULL,
                          'moved', i.preorder_moved_at IS NOT NULL,
                          'open', (i.preorder_goal_missed_at IS NULL AND i.preorder_ready_by > v_today
                                   AND (i.preorder_goal_by IS NULL OR i.preorder_goal_by >= v_today)
                                   AND (i.preorder_cap IS NULL OR public.shop_preorder_units(i.id, false) < i.preorder_cap))) END,
                        'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                                     ORDER BY ph.position)
                                              FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
                      ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
                 FROM public.shop_items i
                WHERE i.shop_id = v_s.id AND i.status = 'live'), '[]'::jsonb)
             ELSE '[]'::jsonb END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_public_shop(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shops_public_shop(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.shops_public_shop(uuid) IS
  'SH2b: the public shop page for anyone with the link (anon included): only what the page shows, never the owner id, '
  'pin, SoS number, hidden reason or pickup address. NULL for any shop shop_link_visible refuses, except a paused shop '
  'that is otherwise visible: {id, name, paused: true} only (S044). Social pages links only while open (12-03). '
  'takes_custom, public buyer reviews (stars, words, date) and item preorder terms (SHO-170/171/172, 12-15).';
