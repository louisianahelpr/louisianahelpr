-- Fix queue 12-03, packet Q2-06: SHO-048 (deep audit Shops 02#16).
--
-- What was broken: "Save my shop" / "Open my shop" made three separate calls in a row: shops_save_my_shop, then
-- shops_set_hours, then (when the box changed) shops_set_custom_orders. Each is its own transaction, so a refusal
-- after the first left part of the edit saved: a new shop open with no hours, or a profile saved with its old hours,
-- and the error line said nothing about what did save. On a phone connection three round trips also pushed the save
-- past the 2 s rule.
--
-- The fix: shops_save_my_shop_all(...) takes the shop's fields, its hours and (optionally) the custom-orders choice,
-- and runs the three existing RPCs inside ONE call, so they commit together or not at all. It adds no rule of its
-- own: every check (the Shops switch, a banned caller, shops_assert_owner_eligible, each field, the hours, the
-- custom-orders mode) is the existing function's, called as it is. p_custom_orders NULL leaves the switch alone
-- (a failed read on the client). The three old RPCs stay for the client that still calls them (an older app build).
-- MONEY: none. AUTHZ: SECURITY DEFINER calling three SECURITY DEFINER functions as the same caller (auth.uid() is
-- the request's); REVOKE FROM PUBLIC, anon; GRANT authenticated, service_role, like the three it calls.
-- REPLAY-SAFE: CREATE OR REPLACE; the three callees are resolved when it runs, never when it is created.
-- Proof: src/test/pglite/shopsSaveMyShopAll.pglite.mjs (3x; mutants).

CREATE OR REPLACE FUNCTION public.shops_save_my_shop_all(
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
  p_sos_number text,
  p_hours jsonb,
  p_custom_orders text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  v_id := public.shops_save_my_shop(p_name, p_about, p_category, p_parishes_served, p_area_label, p_storefront,
                                    p_pin_lat, p_pin_lng, p_offers_selling, p_offers_quotes, p_sos_number);
  PERFORM public.shops_set_hours(p_hours);
  IF p_custom_orders IS NOT NULL THEN
    PERFORM public.shops_set_custom_orders(p_custom_orders);
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_save_my_shop_all(text, text, text, text[], text, boolean, numeric, numeric, boolean, boolean, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_save_my_shop_all(text, text, text, text[], text, boolean, numeric, numeric, boolean, boolean, text, jsonb, text) TO authenticated, service_role;
