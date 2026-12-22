-- SHO-047 (Medium): every member who viewed a shop got its owner's user id, and with it their person page (name, photo,
-- job reviews, Declutter listings). Q2207 had taken the person out of a home shop on purpose. The id came three ways:
--   1. shops_get_shop's owner_id;
--   2. every photo's storage_path, which starts with the owner's user id (shops_get_shop, shops_shop_items);
--   3. column grants, so the REST tables answered it: shops, shop_photos, shop_items, shop_item_photos.
-- Now only the owner reads their own. Anyone else gets a signed ref per photo (the SHO-020 Browse ref, and the same for
-- an item photo), which the shop-photo function already serves by ?r=. An installed app that still looks for
-- storage_path finds none and asks shop-photo by photo id, as the public link page does.
--
-- Functions are restated verbatim from their newest definitions (20261216121000, 20261209083627) with the CHANGED and
-- NEW lines. No Terms, fee or money change.
--
-- REPLAY-SAFE: CREATE OR REPLACE, DROP POLICY IF EXISTS, and grants that may run again. Run 3x in
-- src/test/pglite/sho047ShopOwnerIdPrivate.pglite.mjs.

-- One item photo's ref: like shops_browse_photo_ref, over its own prefix. Server functions only.
CREATE OR REPLACE FUNCTION public.shops_item_photo_ref(p_photo_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT m.body || '.' || public.rentals_photo_sig('shopitem.' || m.body)
    FROM (SELECT p_photo_id::text || '.'
                 || ((floor(extract(epoch FROM now()) / 3600)::bigint + 2) * 3600)::text AS body) m
   WHERE p_photo_id IS NOT NULL;
$fn$;
REVOKE ALL ON FUNCTION public.shops_item_photo_ref(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_browse_photo_path(p_ref text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_parts text[];
  v_exp bigint;
  v_path text;
  v_item boolean := false;
BEGIN
  v_parts := regexp_match(coalesce(p_ref, ''),
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9]{10})\.([0-9a-f]{32})$');
  IF v_parts IS NULL THEN
    RETURN NULL;
  END IF;
  v_exp := v_parts[2]::bigint;
  -- Expired, or further out than any ref this database mints (2 h + a minute of clock slack).
  IF v_exp <= extract(epoch FROM now()) OR v_exp > extract(epoch FROM now()) + 7260 THEN
    RETURN NULL;
  END IF;
  IF public.rentals_photo_sig('shop.' || v_parts[1] || '.' || v_parts[2]) IS DISTINCT FROM v_parts[3] THEN
    -- NEW (SHO-047): an item photo's ref (shops_item_photo_ref) is signed over its own prefix, so neither kind's ref
    -- can be used for the other.
    IF public.rentals_photo_sig('shopitem.' || v_parts[1] || '.' || v_parts[2]) IS DISTINCT FROM v_parts[3] THEN
      RETURN NULL;
    END IF;
    v_item := true;
  END IF;
  -- The Shops switch is a kill switch for every ref: switched off, nothing is served.
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches fs WHERE fs.key = 'shops' AND fs.audience <> 'off') THEN
    RETURN NULL;
  END IF;
  -- NEW (SHO-047): an item photo while the item is live in a shop that sells, the rule shops_shop_items lists it by.
  IF v_item THEN
    SELECT ph.storage_path INTO v_path
      FROM public.shop_item_photos ph
      JOIN public.shop_items i ON i.id = ph.item_id
      JOIN public.shops s ON s.id = i.shop_id
     WHERE ph.id = v_parts[1]::uuid
       AND i.status = 'live'
       AND s.offers_selling
       AND s.hidden_at IS NULL
       AND s.closed_at IS NULL
       AND public.shop_owner_in_good_standing(s.owner_id);
    RETURN v_path;
  END IF;
  SELECT ph.storage_path INTO v_path
    FROM public.shop_photos ph
    JOIN public.shops s ON s.id = ph.shop_id
   WHERE ph.id = v_parts[1]::uuid
     AND s.hidden_at IS NULL
     AND s.closed_at IS NULL
     AND public.shop_owner_in_good_standing(s.owner_id);
  RETURN v_path;
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_browse_photo_path(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_browse_photo_path(text) TO service_role;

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
    -- CHANGED (SHO-047): the owner's user id only to the owner. It opens their person page, which a shop never names.
    'owner_id', CASE WHEN v_mine THEN v_s.owner_id END,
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
                 'id', ph.id, 'kind', ph.photo_kind, 'position', ph.position)
                 -- CHANGED (SHO-047): a path starts with the owner's user id, so anyone else gets a signed ref.
                 || CASE WHEN v_mine THEN jsonb_build_object('storage_path', ph.storage_path)
                         ELSE jsonb_build_object('photo_ref', public.shops_browse_photo_ref(ph.id)) END
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'created_at', v_s.created_at);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_get_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid) TO authenticated, service_role;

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
             'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                          -- CHANGED (SHO-047): the path (it starts with the owner's user id) only to the owner.
                                          || CASE WHEN v_mine THEN jsonb_build_object('storage_path', ph.storage_path)
                                                  ELSE jsonb_build_object('photo_ref', public.shops_item_photo_ref(ph.id)) END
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

-- The caller's own open shop, whether or not Shops is switched on for them (SHO-004, L91: open orders still get
-- finished while it is off). The app filtered the shops table by owner_id for this, which the revoke below ends.
CREATE OR REPLACE FUNCTION public.shops_own_shop_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT s.id FROM public.shops s WHERE s.owner_id = (SELECT auth.uid()) AND s.closed_at IS NULL;
$fn$;
REVOKE ALL ON FUNCTION public.shops_own_shop_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_own_shop_id() TO authenticated, service_role;

-- The two storage delete policies ask whether a file is still attached. They read storage_path as the caller, who may
-- not read it any more, so a server helper answers it. It is told only the caller's own file names: a path outside the
-- caller's own folder is NULL, which deletes nothing.
CREATE OR REPLACE FUNCTION public.shops_photo_file_attached(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN split_part(p_path, '/', 1) = (SELECT auth.uid())::text THEN
           EXISTS (SELECT 1 FROM public.shop_photos p WHERE p.storage_path = p_path)
           OR EXISTS (SELECT 1 FROM public.shop_item_photos p WHERE p.storage_path = p_path)
         END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_photo_file_attached(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_photo_file_attached(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "Owners delete own unattached shop photos" ON storage.objects;
CREATE POLICY "Owners delete own unattached shop photos" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'job-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (storage.foldername(name))[2] = 'shops'
    AND NOT public.shops_photo_file_attached(name)
  );
DROP POLICY IF EXISTS "Owners delete own unattached shop item photos" ON storage.objects;
CREATE POLICY "Owners delete own unattached shop item photos" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'job-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (storage.foldername(name))[2] = 'shop-items'
    AND NOT public.shops_photo_file_attached(name)
  );

-- The REST tables: no owner id and no path to any member. Row rules are unchanged (a policy on the table itself does
-- not need the caller to hold the columns it reads); the app reads its own shop through the functions above.
REVOKE SELECT (owner_id) ON TABLE public.shops FROM authenticated;
REVOKE SELECT (owner_id) ON TABLE public.shop_items FROM authenticated;
REVOKE SELECT ON TABLE public.shop_photos FROM authenticated;
GRANT SELECT (id, shop_id, photo_kind, position, created_at) ON TABLE public.shop_photos TO authenticated;
REVOKE SELECT ON TABLE public.shop_item_photos FROM authenticated;
GRANT SELECT (id, item_id, position, created_at) ON TABLE public.shop_item_photos TO authenticated;

-- An app built before this still filters shops by owner_id and selects storage_path, so it is told it is old. Restated
-- from 20261102082018; CLIENT_COMPAT_EPOCH (src/lib/clientCompat.ts) moves with it.
CREATE OR REPLACE FUNCTION public.client_compat_floor()
RETURNS integer
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = public
AS $$ SELECT 4 $$;
REVOKE ALL ON FUNCTION public.client_compat_floor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.client_compat_floor() TO anon, authenticated, service_role;
