-- SHO-036 (deep audit 12-03, fix queue Q1-08): closing a shop is a soft close.
--
-- The problem. shops_close_my_shop (newest 20261103083559) ran DELETE FROM shops, and every child table cascades:
-- shop_reviews (20261105230819), shop_talks and their messages (20261105185006), shop_custom_requests
-- (20261106202917), items, FAQs, follows. So a shop with bad reviews could close, open again and get a new id with no
-- reviews and no rating (spec L70: a paying business never gets a bad review removed). A buyer's whole chat with the
-- shop went with it, and a buyer's open custom request vanished with no word.
--
-- What changes.
--   * shops.closed_at. shops_close_my_shop sets closed_at = now() and paused = true instead of deleting the row.
--     Reviews, talks, strikes and old orders stay on the same shop id.
--   * The shop comes down for everyone else: shop_state_ok (read by shop_publicly_visible and shop_link_visible, so
--     the members' rule, the REST read policy, browse and the public link page), shop_state_ok_for (the chat RPCs: a
--     closed shop's chats still read, closed, and no new message or thread opens, talk_closed) and shop_visible_to's
--     member branch all leave a closed shop out. The owner still reads their own row.
--   * As before: the page photos and item photos are removed (their paths come back for the storage delete), and
--     followers are removed. Live and in-review items come down as 'withdrawn' (kept, not deleted, so a buyer's old
--     order and download keep their item).
--   * Open custom requests (requested / quoted) close as 'withdrawn' and each buyer is told. Nothing was charged: a
--     request or a quote holds no card. No notice across a block (as shops_decline_custom_request).
--   * Refused, with plain words: open orders (shop_has_open_orders, the delete trigger's words, now checked here
--     because nothing is deleted), and a buyer's open problem report or a payout still pending or failed
--     (shop_has_unsettled_orders).
--   * shops_my_shop_id answers NULL for a closed shop, so the app offers "Open a shop" again.
--   * shops_save_my_shop on a closed row reopens the SAME id (ON CONFLICT (owner_id)): closed_at clears and the pause
--     the close set lifts, so its reviews come back with it.
-- Account deletion still hard-deletes (auth.users cascade; trg_shops_refuse_delete_with_open_orders unchanged).
--
-- Every function is restated whole from its newest definition (named above each), with the change marked CHANGED.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, grants restated. AUTHZ unchanged: the same callers, the
-- same grants. PGlite proof: src/test/pglite/shopsCloseKeepsReviews.pglite.mjs (applied 3x; NEW_MIGRATION=skip RED).

ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS closed_at timestamptz;
COMMENT ON COLUMN public.shops.closed_at IS
  'SHO-036: when the owner closed the shop (soft close). NULL = open. A closed shop shows to no one but its owner; '
  'shops_save_my_shop reopens the same row and clears it.';
-- The owner's own REST read (fetchOwnShopIdWhilePaused) leaves a closed row out. Members read only visible shops
-- (the read policy), and a closed shop is never visible to them.
GRANT SELECT (closed_at) ON TABLE public.shops TO authenticated;

-- Newest: 20261019042744_shops_public_page.sql. CHANGED: AND s.closed_at IS NULL.
CREATE OR REPLACE FUNCTION public.shop_state_ok(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT s.hidden_at IS NULL
       AND s.closed_at IS NULL
       AND NOT (s.is_seed AND public.seed_jobs_hidden_publicly())
       AND public.shop_owner_in_good_standing(s.owner_id)
      FROM public.shops s WHERE s.id = p_shop_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.shop_state_ok(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_state_ok(uuid) TO service_role;
COMMENT ON FUNCTION public.shop_state_ok(uuid) IS
  'Shops: the shop-state rule every viewer shares (not hidden, not closed, no test shop while seeds are hidden, owner in '
  'good standing). Internal; read by shop_publicly_visible and shop_link_visible so the two never drift.';

-- Newest: 20261203181624_shop_state_ok_for_no_viewer_refuses.sql. CHANGED: AND s.closed_at IS NULL.
CREATE OR REPLACE FUNCTION public.shop_state_ok_for(p_shop_id uuid, p_viewer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- A NULL viewer (no signed-in caller) is FALSE, never the public answer.
  SELECT p_viewer IS NOT NULL AND COALESCE((
    SELECT s.hidden_at IS NULL
       AND s.closed_at IS NULL
       AND public.shop_owner_in_good_standing(s.owner_id)
       AND (NOT s.is_seed
            OR NOT public.seed_jobs_hidden_publicly()
            OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer)))
      FROM public.shops s WHERE s.id = p_shop_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.shop_state_ok_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_state_ok_for(uuid, uuid) TO service_role;

-- Newest: 20261114233422_shops_test_accounts_see_test_shops.sql. CHANGED: the member branch adds s.closed_at IS NULL
-- (the public branch gets it through shop_state_ok). The owner still sees their own row.
CREATE OR REPLACE FUNCTION public.shop_visible_to(p_shop_id uuid, p_viewer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT s.owner_id = p_viewer
        OR public.shop_publicly_visible(s.id)
        OR (p_viewer IS NOT NULL
            AND NOT public.seed_hidden_for(p_viewer)
            AND public.feature_enabled_for_user('shops', p_viewer)
            AND s.hidden_at IS NULL
            AND s.closed_at IS NULL
            AND public.shop_owner_in_good_standing(s.owner_id))
      FROM public.shops s WHERE s.id = p_shop_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.shop_visible_to(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_visible_to(uuid, uuid) TO service_role;

-- Newest: 20261017061155_shops_profiles.sql. CHANGED: a closed shop is no shop (closed_at IS NULL).
CREATE OR REPLACE FUNCTION public.shops_my_shop_id()
RETURNS uuid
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
  RETURN (SELECT id FROM public.shops WHERE owner_id = v_uid AND closed_at IS NULL);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_shop_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_shop_id() TO authenticated, service_role;

-- Newest: 20261017061155_shops_profiles.sql. CHANGED: the ON CONFLICT reopens a closed row (closed_at = NULL, and the
-- pause the close set lifts). An open shop's pause is left as it is.
CREATE OR REPLACE FUNCTION public.shops_save_my_shop(
  p_name text,
  p_about text,
  p_category text,
  p_parishes_served text[],
  p_area_label text,
  p_storefront boolean,
  p_pin_lat numeric,
  p_pin_lng numeric,
  p_offers_selling boolean,
  p_offers_quotes boolean,
  p_sos_number text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_id uuid;
  v_sos text := nullif(btrim(COALESCE(p_sos_number, '')), '');
  v_lat numeric;
  v_lng numeric;
  v_seed boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();

  IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 60 THEN
    RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023', HINT = 'A shop name is 2 to 60 characters.';
  END IF;
  IF char_length(COALESCE(p_about, '')) > 2000 THEN
    RAISE EXCEPTION 'about_too_long' USING ERRCODE = '22023';
  END IF;
  IF p_area_label IS NULL OR char_length(btrim(p_area_label)) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'invalid_area' USING ERRCODE = '22023';
  END IF;
  IF p_category IS NULL OR NOT EXISTS (SELECT 1 FROM public.shop_categories c WHERE c.slug = p_category) THEN
    RAISE EXCEPTION 'invalid_category' USING ERRCODE = '22023';
  END IF;
  IF p_pin_lat IS NULL OR p_pin_lng IS NULL OR p_pin_lat NOT BETWEEN 28 AND 34 OR p_pin_lng NOT BETWEEN -95 AND -88 THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023', HINT = 'The shop must be in Louisiana.';
  END IF;
  IF p_parishes_served IS NOT NULL AND (
       cardinality(p_parishes_served) > 64
       OR EXISTS (SELECT 1 FROM unnest(p_parishes_served) x WHERE x IS NULL OR x !~ '^[A-Za-z][A-Za-z. ''-]{1,39}$')) THEN
    RAISE EXCEPTION 'invalid_parishes' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_offers_selling, false) = false AND COALESCE(p_offers_quotes, false) = false THEN
    RAISE EXCEPTION 'offers_required' USING ERRCODE = '22023', HINT = 'Choose selling, quotes, or both.';
  END IF;
  IF v_sos IS NOT NULL AND v_sos !~ '^[A-Za-z0-9-]{3,20}$' THEN
    RAISE EXCEPTION 'invalid_sos_number' USING ERRCODE = '22023';
  END IF;
  IF public.declutter_area_label_problem(p_area_label, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'area_looks_like_address' USING ERRCODE = '22023';
  END IF;
  -- L50: a home maker's pin is the area (2 decimals); a storefront's is exact.
  IF COALESCE(p_storefront, false) THEN
    v_lat := round(p_pin_lat, 5); v_lng := round(p_pin_lng, 5);
  ELSE
    v_lat := round(p_pin_lat, 2); v_lng := round(p_pin_lng, 2);
  END IF;
  SELECT COALESCE(p.is_seed, false) INTO v_seed FROM public.profiles p WHERE p.user_id = v_uid;

  INSERT INTO public.shops AS s (
    owner_id, name, about, category, parishes_served, area_label, storefront, pin_lat, pin_lng,
    offers_selling, offers_quotes, sos_number, is_seed)
  VALUES (
    v_uid, btrim(p_name), COALESCE(btrim(p_about), ''), p_category,
    COALESCE((SELECT array_agg(DISTINCT btrim(x)) FROM unnest(p_parishes_served) x), '{}'),
    btrim(p_area_label), COALESCE(p_storefront, false), v_lat, v_lng,
    COALESCE(p_offers_selling, false), COALESCE(p_offers_quotes, false), v_sos, COALESCE(v_seed, false))
  ON CONFLICT (owner_id) DO UPDATE SET
    name = EXCLUDED.name,
    about = EXCLUDED.about,
    category = EXCLUDED.category,
    parishes_served = EXCLUDED.parishes_served,
    area_label = EXCLUDED.area_label,
    storefront = EXCLUDED.storefront,
    pin_lat = EXCLUDED.pin_lat,
    pin_lng = EXCLUDED.pin_lng,
    offers_selling = EXCLUDED.offers_selling,
    offers_quotes = EXCLUDED.offers_quotes,
    sos_number = EXCLUDED.sos_number,
    -- A changed number is checked again.
    sos_verified_at = CASE WHEN s.sos_number IS NOT DISTINCT FROM EXCLUDED.sos_number THEN s.sos_verified_at END,
    sos_verified_by = CASE WHEN s.sos_number IS NOT DISTINCT FROM EXCLUDED.sos_number THEN s.sos_verified_by END,
    -- CHANGED (SHO-036): opening again after a close reopens this same shop, so its reviews come back.
    paused = CASE WHEN s.closed_at IS NOT NULL THEN false ELSE s.paused END,
    closed_at = NULL,
    updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_save_my_shop(text, text, text, text[], text, boolean, numeric, numeric, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_save_my_shop(text, text, text, text[], text, boolean, numeric, numeric, boolean, boolean, text) TO authenticated, service_role;

-- Newest: 20261103083559_shops_declutter_owner_actions_not_found_is_404.sql. CHANGED: a soft close (see the header).
-- The not-authenticated, banned, hidden and not-found refusals are kept as they were.
CREATE OR REPLACE FUNCTION public.shops_close_my_shop()
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_shop public.shops%ROWTYPE;
  v_paths text[];
  r record;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Review finding 1 (slice 1): a shop an admin hid cannot be closed and
  -- reopened clean (that would undo L75). Account deletion still cascades it away.
  IF EXISTS (SELECT 1 FROM public.shops WHERE owner_id = v_uid AND hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501',
      HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  -- An already closed shop is no shop: closing twice reads as not found.
  SELECT * INTO v_shop FROM public.shops WHERE owner_id = v_uid AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The delete trigger's rule and words (trg_shops_refuse_delete_with_open_orders), checked here now that nothing is
  -- deleted.
  IF EXISTS (SELECT 1 FROM public.shop_orders o
              WHERE o.shop_id = v_shop.id AND o.status IN ('awaiting_hold', 'held', 'accepted')) THEN
    RAISE EXCEPTION 'shop_has_open_orders' USING ERRCODE = '55000',
      HINT = 'Finish or decline your open orders before closing your shop.';
  END IF;
  -- A buyer's problem report still open, or a payout still on its way: the shop stays until it is settled.
  IF EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_handovers h ON h.order_id = o.id
              WHERE o.shop_id = v_shop.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL
                AND o.status NOT IN ('refunded', 'partially_refunded'))
     OR EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_payouts p ON p.order_id = o.id
                 WHERE o.shop_id = v_shop.id AND p.status IN ('pending', 'failed')) THEN
    RAISE EXCEPTION 'shop_has_unsettled_orders' USING ERRCODE = '55000',
      HINT = 'A buyer''s problem report or a payout is still open. You can close your shop once it is settled.';
  END IF;

  SELECT COALESCE(array_agg(p), '{}') INTO v_paths FROM (
    SELECT ph.storage_path AS p FROM public.shop_photos ph WHERE ph.owner_id = v_uid
    UNION ALL
    SELECT ip.storage_path FROM public.shop_item_photos ip WHERE ip.owner_id = v_uid) x;
  DELETE FROM public.shop_photos WHERE owner_id = v_uid;
  DELETE FROM public.shop_item_photos WHERE owner_id = v_uid;
  UPDATE public.shop_items SET status = 'withdrawn', updated_at = now()
   WHERE shop_id = v_shop.id AND status IN ('live', 'pending_review');
  DELETE FROM public.shop_follows WHERE shop_id = v_shop.id;
  -- Open custom requests close, and each buyer hears why. Each row is closed once (RETURNING picks only rows still
  -- open), so nobody is told twice.
  FOR r IN
    UPDATE public.shop_custom_requests
       SET status = 'withdrawn', closed_at = now(), updated_at = now()
     WHERE shop_id = v_shop.id AND status IN ('requested', 'quoted')
    RETURNING buyer_id
  LOOP
    CONTINUE WHEN r.buyer_id IS NULL OR public.are_users_blocked(r.buyer_id, v_uid);
    PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order request closed',
      format('%s closed its shop, so your custom order request is closed. Nothing was charged.', v_shop.name),
      '/shops/orders', v_uid);
  END LOOP;
  UPDATE public.shops SET closed_at = now(), paused = true, updated_at = now() WHERE id = v_shop.id;
  RETURN v_paths;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_close_my_shop() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_close_my_shop() TO authenticated, service_role;
