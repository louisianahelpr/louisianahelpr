-- SHO-105 (Shops deep audit 12-03, Low; owner 12-15 "launch an agent on medium and low"): the refused-pickup-address
-- notice says "Edit my shop" (the page's title) and opens the pickup address section (/shops/mine#pickup, which
-- ShopEditView scrolls into view) instead of the top of a long page.
-- RESTATED public.shops_mark_pickup_address_refused from its only CREATE, 20261110205854_shops_pickup_address_tax_refused.sql;
-- only the CHANGED (SHO-105) lines differ. Same signature, grants. Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/shopsPickupTaxRefused.pglite.mjs (now runs both files; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shops_mark_pickup_address_refused(p_shop_id uuid, p_address_updated_at timestamptz, p_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_owner uuid;
  v_first boolean;
BEGIN
  -- One row per shop (PRIMARY KEY shop_id). FOR UPDATE: two refused checkouts at once send one notice.
  SELECT a.owner_id, a.tax_refused_at IS NULL INTO v_owner, v_first
  FROM public.shop_pickup_addresses a
  WHERE a.shop_id = p_shop_id AND a.updated_at = p_address_updated_at
  FOR UPDATE;
  IF v_owner IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.shop_pickup_addresses
     SET tax_refused_at = now(), tax_refused_reason = left(coalesce(p_reason, ''), 200)
   WHERE shop_id = p_shop_id;
  IF NOT v_first THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    v_owner,
    'Check your pickup address',
    -- CHANGED (SHO-105): the page is titled "Edit my shop", and the notice opens the pickup address itself (#pickup scrolls).
    'We couldn''t work out sales tax for your shop''s pickup address, so buyers can''t order from your shop right now. Check the street, city and ZIP in Edit my shop.',
    'system_alert',
    '/shops/mine#pickup'
  );
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_mark_pickup_address_refused(uuid, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_mark_pickup_address_refused(uuid, timestamptz, text) TO service_role;
