-- SHO-090 (Shops deep audit 12-03): at 3 Shops strikes every shop setting was refused (shop_strikes_blocked from
-- shops_assert_owner_eligible), so an owner could not even fix the pickup address of orders already accepted, and
-- each control showed an error. These settings start nothing new: the strike block still stops accepting
-- (shop_owner_sell_block_reason in shops_accept_order), publishing, quoting and every other path. Owner standing rule
-- "go with the recommendation" (finding: "Recommendation: allow them").
--
-- The fix: shops_assert_owner_settings_eligible() is shops_assert_owner_eligible (newest 20261027163240) without the
-- strike check (sign-in, ban and 18+ checks unchanged), and the five settings the finding names call it:
-- shops_set_cancel_policy, shops_set_ready_tap_cancel, shops_set_handover_mode, shops_set_daily_order_cap
-- (newest 20261103044956) and shops_save_my_pickup_address (newest 20261106180540). Each is restated VERBATIM from its
-- newest CREATE with only the eligibility call changed ("CHANGED (SHO-090)"); grants restated as they were.
-- AUTHZ: loosens a strike block on five owner-only settings (lh-authz-rls review). No money moves. REPLAY-SAFE: CREATE
-- OR REPLACE. Proof: src/test/pglite/shopsSettingsAtStrikeLimit.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shops_assert_owner_settings_eligible()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted'
      USING ERRCODE = '42501', HINT = 'This account is suspended or banned. See /account-banned for details.';
  END IF;
  IF public.member_under_18(v_uid) THEN
    RAISE EXCEPTION 'under_18' USING ERRCODE = '42501', HINT = 'You must be 18 or older to have a shop.';
  END IF;
  -- No strike check: a shop at its strike limit can still change settings that start nothing new (SHO-090).
  RETURN v_uid;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_assert_owner_settings_eligible() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_assert_owner_settings_eligible() TO service_role;

-- shops_set_cancel_policy: restated from 20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.shops_set_cancel_policy(p_policy text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-090): settings stay open at the strike limit.
  v_uid := public.shops_assert_owner_settings_eligible();
  IF p_policy IS NULL OR p_policy NOT IN ('until_24h_before_ready', 'until_accept', 'until_handover') THEN
    RAISE EXCEPTION 'invalid_cancel_policy' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops SET cancel_policy = p_policy, updated_at = now() WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN p_policy;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_cancel_policy(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_cancel_policy(text) TO authenticated, service_role;

-- shops_set_ready_tap_cancel: restated from 20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.shops_set_ready_tap_cancel(p_choice text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-090): settings stay open at the strike limit.
  v_uid := public.shops_assert_owner_settings_eligible();
  IF p_choice IS NULL OR p_choice NOT IN ('ends_at_tap', 'from_day_before', 'never_shortens') THEN
    RAISE EXCEPTION 'invalid_ready_tap_cancel' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops SET ready_tap_cancel = p_choice, updated_at = now() WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN p_choice;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_ready_tap_cancel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_ready_tap_cancel(text) TO authenticated, service_role;

-- shops_set_handover_mode: restated from 20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.shops_set_handover_mode(p_mode text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-090): settings stay open at the strike limit.
  v_uid := public.shops_assert_owner_settings_eligible();
  IF p_mode IS NULL OR p_mode NOT IN ('porch', 'in_person') THEN
    RAISE EXCEPTION 'invalid_handover_mode' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops SET handover_mode = p_mode, updated_at = now() WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN p_mode;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_handover_mode(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_handover_mode(text) TO authenticated, service_role;

-- shops_set_daily_order_cap: restated from 20261103044956_shop_settings_declutter_wanted_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.shops_set_daily_order_cap(p_cap integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-090): settings stay open at the strike limit.
  v_uid := public.shops_assert_owner_settings_eligible();
  IF p_cap IS NOT NULL AND p_cap NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid_daily_cap' USING ERRCODE = '22023', HINT = 'Between 1 and 200 orders a day.';
  END IF;
  UPDATE public.shops SET daily_order_cap = p_cap, updated_at = now() WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN p_cap;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_daily_order_cap(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_daily_order_cap(integer) TO authenticated, service_role;

-- shops_save_my_pickup_address: restated from 20261106180540_shops_pickup_zip_louisiana_only.sql.
CREATE OR REPLACE FUNCTION public.shops_save_my_pickup_address(
  p_line1 text, p_line2 text, p_city text, p_postal_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid uuid;
  v_shop uuid;
BEGIN
  -- The same gates as M1's shops_set_cancel_policy: the switch, not banned,
  -- an eligible shop owner (shops_assert_owner_eligible raises its own codes).
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-090): settings stay open at the strike limit.
  v_uid := public.shops_assert_owner_settings_eligible();
  SELECT s.id INTO v_shop FROM public.shops s WHERE s.owner_id = v_uid;
  IF v_shop IS NULL THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_line1 IS NULL OR char_length(btrim(p_line1)) NOT BETWEEN 3 AND 120
     OR (p_line2 IS NOT NULL AND btrim(p_line2) <> '' AND char_length(btrim(p_line2)) > 120)
     OR p_city IS NULL OR char_length(btrim(p_city)) NOT BETWEEN 2 AND 60 THEN
    RAISE EXCEPTION 'invalid_pickup_address' USING ERRCODE = '22023';
  END IF;
  -- Louisiana only: USPS areas 700-701, 703-708, 710-714 (702 and 709 are unassigned,
  -- 715-719 are Arkansas).
  IF p_postal_code IS NULL OR btrim(p_postal_code) !~ '^(70[013-8]|71[0-4])[0-9]{2}$' THEN
    RAISE EXCEPTION 'pickup_address_not_in_louisiana' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.shop_pickup_addresses (shop_id, owner_id, line1, line2, city, postal_code)
  VALUES (v_shop, v_uid, btrim(p_line1), NULLIF(btrim(coalesce(p_line2, '')), ''), btrim(p_city), btrim(p_postal_code))
  ON CONFLICT (shop_id) DO UPDATE
    SET line1 = EXCLUDED.line1, line2 = EXCLUDED.line2, city = EXCLUDED.city, postal_code = EXCLUDED.postal_code;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_save_my_pickup_address(p_line1 text, p_line2 text, p_city text, p_postal_code text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_save_my_pickup_address(p_line1 text, p_line2 text, p_city text, p_postal_code text) TO authenticated, service_role;
