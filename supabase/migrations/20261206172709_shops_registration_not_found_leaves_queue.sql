-- SHO-037 (fix queue 12-03, packet Q1-27): admin "Not found" on a Secretary of State number did nothing, and the shop
-- was never told either result.
-- shops_admin_check_registration(shop, false) (newest 20261110195956) set sos_verified_at to NULL, which it already
-- was, and shops_admin_paperwork lists every shop WHERE sos_number IS NOT NULL AND sos_verified_at IS NULL, so the row
-- came straight back after the toast "Marked as not found.", forever. Neither branch sent a notice, and My shop never
-- said whether the number was waiting, checked or not found.
-- Now:
--   1. shops.sos_checked_at and shops.sos_check_result ('registered' | 'not_found') record the check. Members get no
--      column grant on them (shops is read through column grants and RPCs only).
--   2. trg_shops_sos_number_changed (BEFORE UPDATE OF sos_number): a changed number clears both, so the new number
--      goes back in the queue. shops_save_my_shop already clears sos_verified_at the same way (20261017061155); a
--      trigger covers every writer without restating that function.
--   3. shops_admin_check_registration RESTATED from 20261110195956 (newest CREATE): both outcomes set the check
--      columns, and the owner is told either way at /shops/mine (only when the result changes, so a double tap never
--      sends two notices). Everything else is verbatim.
--   4. shops_admin_paperwork RESTATED from 20261110195956 (newest CREATE): only rows not checked yet.
--   5. shops_get_shop RESTATED from 20261204072422 (newest CREATE): 'sos_status' for the owner's line under the field.
-- MONEY: none. AUTHZ: none new (same callers, same grants; the new columns get no member grant).
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, DROP/ADD CONSTRAINT, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/shopsRegistrationNotFound.pglite.mjs (3x; NEW_MIGRATION=skip red).
-- Guard: src/test/fixQueue1203/q1-27.test.ts.

ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS sos_checked_at timestamptz;
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS sos_check_result text;
ALTER TABLE public.shops DROP CONSTRAINT IF EXISTS shops_sos_check_result_check;
ALTER TABLE public.shops ADD CONSTRAINT shops_sos_check_result_check
  CHECK (sos_check_result IS NULL OR sos_check_result IN ('registered', 'not_found'));

-- 2. A new number is a new check.
CREATE OR REPLACE FUNCTION public.shops_sos_number_changed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.sos_number IS DISTINCT FROM OLD.sos_number THEN
    NEW.sos_checked_at := NULL;
    NEW.sos_check_result := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_sos_number_changed() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shops_sos_number_changed ON public.shops;
CREATE TRIGGER trg_shops_sos_number_changed
  BEFORE UPDATE OF sos_number ON public.shops
  FOR EACH ROW
  EXECUTE FUNCTION public.shops_sos_number_changed();

-- 3. The check is recorded and the owner is told.
CREATE OR REPLACE FUNCTION public.shops_admin_check_registration(p_shop_id uuid, p_verified boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  v_before text;
  v_result text := CASE WHEN COALESCE(p_verified, false) THEN 'registered' ELSE 'not_found' END;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT owner_id, sos_check_result INTO v_owner, v_before
    FROM public.shops WHERE id = p_shop_id AND sos_number IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_owner = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops
     SET sos_verified_at = CASE WHEN p_verified THEN now() END,
         sos_verified_by = CASE WHEN p_verified THEN v_uid END,
         -- NEW (SHO-037): the check itself, so "Not found" leaves the queue and My shop can say so.
         sos_checked_at = now(),
         sos_check_result = v_result,
         updated_at = now()
   WHERE id = p_shop_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shop_registration_check', 'shop', p_shop_id::text, jsonb_build_object('verified', COALESCE(p_verified, false)));
  -- NEW (SHO-037): the owner is told either way, once per result.
  IF v_before IS DISTINCT FROM v_result THEN
    IF v_result = 'registered' THEN
      PERFORM public.declutter_notify(v_owner, 'info', 'Registered business',
        'We checked your Louisiana Secretary of State number. Your shop now shows Registered business.',
        '/shops/mine');
    ELSE
      PERFORM public.declutter_notify(v_owner, 'warning', 'We couldn''t find your business number',
        'We couldn''t find that number on the Louisiana Secretary of State site. Check it on My shop.',
        '/shops/mine');
    END IF;
  END IF;
  RETURN COALESCE(p_verified, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_check_registration(p_shop_id uuid, p_verified boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_check_registration(p_shop_id uuid, p_verified boolean) TO authenticated, service_role;

-- 4. The queue: numbers not checked yet.
CREATE OR REPLACE FUNCTION public.shops_admin_paperwork()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'permits', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                  'permit_id', p.id, 'shop_id', s.id, 'shop_name', s.name, 'owner_id', s.owner_id, 'kind', p.kind,
                  'document_path', p.document_path, 'expires_on', p.expires_on, 'sent_at', p.created_at,
                  'is_seed', (p.is_seed OR s.is_seed OR public.is_test_subject(s.owner_id))) ORDER BY p.created_at), '[]'::jsonb)
                  FROM public.shop_permits p JOIN public.shops s ON s.id = p.shop_id
                 WHERE p.status = 'pending'),
    'registrations', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                  'shop_id', s.id, 'shop_name', s.name, 'owner_id', s.owner_id, 'sos_number', s.sos_number,
                  'area_label', s.area_label, 'updated_at', s.updated_at,
                  'is_seed', (s.is_seed OR public.is_test_subject(s.owner_id))) ORDER BY s.updated_at), '[]'::jsonb)
                  FROM public.shops s
                 -- CHANGED (SHO-037): a number an admin already marked not found leaves the queue; a new number comes
                 -- back (trg_shops_sos_number_changed clears the check).
                 WHERE s.sos_number IS NOT NULL AND s.sos_verified_at IS NULL AND s.sos_checked_at IS NULL));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_paperwork() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_paperwork() TO authenticated, service_role;

-- 5. The owner's own number status.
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
