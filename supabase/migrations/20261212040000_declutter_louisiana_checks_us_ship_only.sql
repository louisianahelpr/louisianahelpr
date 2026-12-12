-- FTUD-4, FTUD-12, FTUD-28 (Declutter first-time-user findings 12-11) and the US ship-only switch (owner 2026-12-11:
-- "sellers anywhere in the US may list items they SHIP ONLY (pickup and Helpr delivery stay Louisiana)", built behind a
-- new switch that ships OFF).
--
-- WHAT WAS WRONG (measured in code, 12-11):
--   FTUD-12: the only Louisiana check on a seller's address was in the app (SellerAddressField, a pick from the list).
--     A typed address in Texas was saved as a pickup place (declutter_save_porch_place) and the item posted
--     (declutter_publish_item) with nothing on the server looking at the state. Shops refuses these
--     (pickup_address_not_in_louisiana, 20261106180540).
--   FTUD-4: declutter_set_delivery_dropoff stored any US drop-off (geocodeDropoff asks countrycodes=us), so a buyer in
--     Dallas could book a $5 Helpr delivery nobody would take. Shops refuses these (delivery_outside_louisiana).
--   FTUD-28: declutter_stop_my_seller_delivery (20261203190109) turned a listing whose only way was "I'll deliver" into
--     porch pickup at home, with no choice.
--
-- WHAT THIS DOES:
--   1. declutter_in_louisiana(lat, lng, address): false when the address ends in a ZIP that is not a Louisiana ZIP
--      (70000-71499, the Shops rule), when it ends in another state's two letters, or when the point is outside a
--      Louisiana outline drawn a few miles wide of the real border (so a Louisiana seller beside the river or the Sabine
--      is never refused; the ZIP and state words catch the rest). Prod read 12-11: all 461 saved item pickups, 8 pickup
--      places and 2 drop-offs are inside it, and every saved address with a ZIP has a Louisiana ZIP (0 would be refused).
--      The same outline is in src/lib/declutter/louisiana.ts (src/test/declutterLouisianaChecks.test.ts keeps them equal).
--   2. Pickup places (declutter_porch_places): a place outside Louisiana is refused when it is saved, always (pickup is
--      Louisiana only, switch or not): pickup_address_not_in_louisiana.
--   3. Posting (declutter_items draft -> live or pending_review, every posting path, a trigger so no RPC is restated):
--      an item whose pickup address is outside Louisiana is refused (pickup_address_not_in_louisiana), unless the new
--      switch declutter_us_ship_only_sellers is on for the SELLER and the item has a box picked (ship_preset). Then it
--      posts as ship only (declutter_items.ship_only = true). On but no box: ship_only_outside_louisiana.
--   4. A ship-only listing keeps a box: an update that leaves a live, paused or in-review ship-only listing with no
--      ship_preset is refused (ship_only_needs_box), so it never sits up with no way to get it.
--   5. Checkout: declutter_handover_refused (restated from 20261030045905, its newest definition) refuses every way but
--      shipping for a ship-only line. Paid checkout asks it for every way but 'ship' (declutter_start_checkout:
--      "p_handover <> 'ship' AND declutter_handover_refused(...)"), the free checkout for porch pickup.
--   6. declutter_set_delivery_dropoff (restated from 20261103072510, its newest definition): a drop-off outside Louisiana
--      is refused (delivery_outside_louisiana), Shops' code. The price is untouched (OWN-5, 20261211182617).
--   7. declutter_stop_my_seller_delivery_to(fallback): the stop of 20261203190109 with the seller's own choice for the
--      listings that had only "I'll deliver": 'porch' (as before) or 'meetup'. Taking them down is the app's own
--      withdraw, before this is called.
--   8. The switch declutter_us_ship_only_sellers, audience 'off'. Going live is the owner's flip in Admin.
--   9. anon may read ship_preset and ship_only, so a guest's card and item page can say "Can ship".
--
-- NOT HERE: ship-rates (a shipping edge function, OWN-10 lane) still quotes from a Louisiana ZIP only, so a ship-only
-- seller outside Louisiana gets seller_zip_missing until that lane reads the seller's own state. With the switch off
-- (as it ships) nothing outside Louisiana can post, so nothing reaches it.
-- ACK-DATA-LOSS: none. One column is added (default false); no row is changed.
-- MONEY: checkout refusals only (no price, fee or refund changes). AUTHZ: same grants as each function had.
-- Replay-safe: CREATE OR REPLACE, ADD COLUMN IF NOT EXISTS, DROP TRIGGER IF EXISTS, ON CONFLICT DO NOTHING.
-- Proof: src/test/pglite/declutterLouisianaChecks.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

INSERT INTO public.feature_switches (key, audience, description) VALUES
  ('declutter_us_ship_only_sellers', 'off',
   'Declutter: sellers outside Louisiana may post items they ship only (pickup and Helpr delivery stay Louisiana only).')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS ship_only boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.declutter_items.ship_only IS
  'Posted from outside Louisiana under declutter_us_ship_only_sellers: shipping is the only way to get it.';
GRANT SELECT (ship_preset, ship_only) ON public.declutter_items TO anon;

CREATE OR REPLACE FUNCTION public.declutter_in_louisiana(p_lat numeric, p_lng numeric, p_address text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  -- Louisiana, drawn a few miles wide of the border (lng, lat). Same list: src/lib/declutter/louisiana.ts.
  v_poly constant float8[] := ARRAY[
    [-94.15, 33.10], [-91.05, 33.10], [-90.83, 32.35], [-90.98, 32.00], [-91.30, 31.56], [-91.55, 31.08],
    [-89.65, 31.08], [-89.45, 30.18], [-88.75, 30.05], [-88.75, 28.80], [-93.90, 29.40], [-93.90, 29.68],
    [-93.80, 30.05], [-93.80, 30.50], [-93.64, 31.00], [-93.88, 31.50], [-94.12, 32.00]];
  v_n integer := array_length(v_poly, 1);
  v_in boolean := false;
  v_x float8;
  v_y float8;
  v_zip text;
  v_st text;
  i integer;
  j integer;
BEGIN
  IF p_address IS NOT NULL THEN
    -- "..., Dallas, TX 75201" / "..., 75201, USA": a ZIP at the end that is not Louisiana's.
    v_zip := substring(p_address FROM '(?i)([0-9]{5})(?:-[0-9]{4})?\s*(?:,\s*(?:usa|us|united states))?\s*$');
    IF v_zip IS NOT NULL AND v_zip !~ '^(70[013-8]|71[0-4])' THEN
      RETURN false;
    END IF;
    -- "..., Jackson, MS" with no ZIP: another state's two letters at the end.
    v_st := upper(substring(p_address FROM '(?i),\s*([a-z]{2})\.?(?:\s+[0-9]{5}(?:-[0-9]{4})?)?\s*(?:,\s*(?:usa|us|united states))?\s*$'));
    IF v_st IS NOT NULL AND v_st = ANY (ARRAY[
      'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','ME','MD','MA','MI',
      'MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT',
      'VT','VA','WA','WV','WI','WY']) THEN
      RETURN false;
    END IF;
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL THEN
    RETURN true;
  END IF;
  v_x := p_lng::float8;
  v_y := p_lat::float8;
  j := v_n;
  FOR i IN 1..v_n LOOP
    IF ((v_poly[i][2] > v_y) <> (v_poly[j][2] > v_y))
       AND v_x < (v_poly[j][1] - v_poly[i][1]) * (v_y - v_poly[i][2]) / (v_poly[j][2] - v_poly[i][2]) + v_poly[i][1] THEN
      v_in := NOT v_in;
    END IF;
    j := i;
  END LOOP;
  RETURN v_in;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_in_louisiana(numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_in_louisiana(numeric, numeric, text) TO authenticated, service_role;

-- 2. A pickup place is in Louisiana, whatever the switch says.
CREATE OR REPLACE FUNCTION public.declutter_porch_place_in_louisiana()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.declutter_in_louisiana(NEW.lat, NEW.lng, NEW.address) THEN
    RAISE EXCEPTION 'pickup_address_not_in_louisiana' USING ERRCODE = '22023',
      HINT = 'Pickup on Declutter is in Louisiana only. Use an address in Louisiana.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_porch_place_in_louisiana() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_porch_place_in_louisiana ON public.declutter_porch_places;
CREATE TRIGGER trg_declutter_porch_place_in_louisiana
  BEFORE INSERT OR UPDATE OF address, lat, lng ON public.declutter_porch_places
  FOR EACH ROW EXECUTE FUNCTION public.declutter_porch_place_in_louisiana();

-- 3. Posting: Louisiana, or (switch on for the seller) ship only with a box picked.
CREATE OR REPLACE FUNCTION public.declutter_items_post_in_louisiana()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_lat numeric;
  v_lng numeric;
  v_addr text;
BEGIN
  SELECT p.pickup_lat, p.pickup_lng, p.pickup_address INTO v_lat, v_lng, v_addr
    FROM public.declutter_item_private p WHERE p.item_id = NEW.id;
  IF public.declutter_in_louisiana(v_lat, v_lng, v_addr) THEN
    NEW.ship_only := false;
    RETURN NEW;
  END IF;
  IF NOT public.feature_enabled_for_user('declutter_us_ship_only_sellers', NEW.seller_id) THEN
    RAISE EXCEPTION 'pickup_address_not_in_louisiana' USING ERRCODE = '22023',
      HINT = 'Declutter is for sellers in Louisiana. Use a pickup address in Louisiana.';
  END IF;
  IF NEW.ship_preset IS NULL THEN
    RAISE EXCEPTION 'ship_only_outside_louisiana' USING ERRCODE = '22023',
      HINT = 'Outside Louisiana a listing can only be shipped. Pick the box it ships in first.';
  END IF;
  NEW.ship_only := true;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_post_in_louisiana() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_items_post_in_louisiana ON public.declutter_items;
CREATE TRIGGER trg_declutter_items_post_in_louisiana
  BEFORE UPDATE OF status ON public.declutter_items
  FOR EACH ROW WHEN (OLD.status = 'draft' AND NEW.status IN ('live', 'pending_review'))
  EXECUTE FUNCTION public.declutter_items_post_in_louisiana();

-- 4. A ship-only listing that is up keeps a box. Named to run after trg_declutter_items_ship_follows_listing, which
--    clears the box when an edit makes the item not shippable.
CREATE OR REPLACE FUNCTION public.declutter_items_ship_only_keeps_box()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  RAISE EXCEPTION 'ship_only_needs_box' USING ERRCODE = '22023',
    HINT = 'This listing is outside Louisiana, so it can only be shipped. Keep a box picked, or take it down.';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_ship_only_keeps_box() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_items_zz_ship_only_keeps_box ON public.declutter_items;
CREATE TRIGGER trg_declutter_items_zz_ship_only_keeps_box
  BEFORE UPDATE ON public.declutter_items
  FOR EACH ROW WHEN (NEW.ship_only AND NEW.ship_preset IS NULL AND NEW.status IN ('live', 'paused', 'pending_review'))
  EXECUTE FUNCTION public.declutter_items_ship_only_keeps_box();

-- 5. Restated from 20261030045905; only the lines marked NEW change.
CREATE OR REPLACE FUNCTION public.declutter_handover_refused(p_lines uuid[], p_handover text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH lines AS (
    -- Each line's ways: its ticks; an older line (NULL) every way, but not porch when its porch_ok is off
    -- (re-review should-fix 2: an older porch-off item narrows porch out of the shared ways).
    SELECT CASE WHEN i.handovers IS NOT NULL THEN i.handovers
                WHEN NOT i.porch_ok THEN ARRAY['pickup_home', 'seller_delivery', 'meetup', 'delivery']
           END AS ways,
           i.handovers IS NOT NULL AS ticked,
           (c.price_cents > 0 AND i.price_cents > 0) AS paid,
           -- NEW (FTUD US ship only): posted from outside Louisiana, so shipping is its only way.
           i.ship_only
      FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.id = ANY (p_lines)
  ), shared AS (
    -- The ways every line allows (a line with no limit narrows nothing).
    SELECT ARRAY(SELECT w FROM unnest(ARRAY['porch', 'pickup_home', 'seller_delivery', 'meetup', 'delivery']) AS w
                  WHERE NOT EXISTS (SELECT 1 FROM lines l WHERE l.ways IS NOT NULL AND NOT (w = ANY (l.ways)))) AS ways,
           EXISTS (SELECT 1 FROM lines l WHERE l.ticked) AS any_ticked,
           (EXISTS (SELECT 1 FROM lines) AND NOT EXISTS (SELECT 1 FROM lines l WHERE NOT l.paid)) AS all_paid,
           -- NEW: any ship-only line refuses every way this is asked about (it is never asked about 'ship').
           EXISTS (SELECT 1 FROM lines l WHERE l.ship_only) AS any_ship_only
  )
  -- Owner 2026-10-29 (DC-4): buyers can always choose Helpr delivery for what they buy, whatever the seller ticked.
  -- Owner 2026-10-28 (Q2462, #3730): no fallback to pickup at the seller's door, and lines that share no way do
  -- not check out "as before": any other way must be one every line allows. When none works, the buyer and seller
  -- talk it through (declutter_open_handover_talk) and the missed-checkout strike waits (20261028235249).
  SELECT s.any_ship_only
     OR (s.any_ticked
     AND NOT (p_handover = 'delivery' AND s.all_paid)
     AND NOT (p_handover = ANY (s.ways)))
    FROM shared s;
$function$;
REVOKE ALL ON FUNCTION public.declutter_handover_refused(uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_handover_refused(uuid[], text) TO service_role;

-- 6. Restated from 20261103072510; only the lines marked NEW change.
CREATE OR REPLACE FUNCTION public.declutter_set_delivery_dropoff(p_buyer uuid, p_seller uuid, p_address text,
  p_area_label text, p_lat numeric, p_lng numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_buyer IS NULL OR p_seller IS NULL OR p_buyer = p_seller THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_address IS NULL OR char_length(btrim(p_address)) NOT BETWEEN 5 AND 300
     OR p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'invalid_address' USING ERRCODE = '22023';
  END IF;
  -- NEW (FTUD-4): Helprs and sellers deliver in Louisiana only, as Shops (delivery_outside_louisiana).
  IF NOT public.declutter_in_louisiana(p_lat, p_lng, p_address) THEN
    RAISE EXCEPTION 'delivery_outside_louisiana' USING ERRCODE = '22023',
      HINT = 'Delivery is in Louisiana only. Choose shipping or pickup.';
  END IF;
  INSERT INTO public.declutter_delivery_dropoffs (buyer_id, seller_id, address, area_label, lat, lng, geocoded_at)
  VALUES (p_buyer, p_seller, btrim(p_address), left(COALESCE(NULLIF(btrim(p_area_label), ''), 'Drop-off area'), 120),
          round(p_lat, 6), round(p_lng, 6), now())
  ON CONFLICT (buyer_id, seller_id) DO UPDATE SET address = EXCLUDED.address, area_label = EXCLUDED.area_label,
    lat = EXCLUDED.lat, lng = EXCLUDED.lng, geocoded_at = now();
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_set_delivery_dropoff(uuid, uuid, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_set_delivery_dropoff(uuid, uuid, text, text, numeric, numeric) TO service_role;

-- 7. Stopping "I'll deliver" with the seller's choice for the listings that had only it (FTUD-28). The body is
--    20261203190109's declutter_stop_my_seller_delivery; only the lines marked NEW change. That function stays as it is.
CREATE OR REPLACE FUNCTION public.declutter_stop_my_seller_delivery_to(p_fallback text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  r record;
  v_ways text[];
  v_n integer := 0;
  v_has_place boolean;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- NEW: porch pickup (as before) or a safe meeting spot.
  IF p_fallback IS NULL OR p_fallback NOT IN ('porch', 'meetup') THEN
    RAISE EXCEPTION 'invalid_choice' USING ERRCODE = '22023';
  END IF;
  v_uid := public.declutter_assert_member(true);
  v_has_place := EXISTS (SELECT 1 FROM public.declutter_porch_places p WHERE p.seller_id = v_uid);
  FOR r IN
    SELECT i.id, i.handovers, i.porch_ok FROM public.declutter_items i
     WHERE i.seller_id = v_uid AND i.status = 'live' AND 'seller_delivery' = ANY (i.handovers)
     ORDER BY i.id
     FOR UPDATE
  LOOP
    v_ways := array_remove(r.handovers, 'seller_delivery');
    IF cardinality(v_ways) < 1 THEN
      v_ways := CASE WHEN p_fallback = 'meetup' THEN ARRAY['meetup']  -- NEW
                     WHEN COALESCE(r.porch_ok, true) THEN ARRAY['porch'] ELSE ARRAY['pickup_home'] END::text[];
    END IF;
    PERFORM set_config('declutter.editing_listing', r.id::text, true);
    UPDATE public.declutter_items SET handovers = v_ways, updated_at = now() WHERE id = r.id AND seller_id = v_uid;
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('declutter.editing_listing', '', true);
  UPDATE public.declutter_seller_defaults d
     SET handovers = CASE WHEN cardinality(array_remove(d.handovers, 'seller_delivery')) < 1
                          THEN CASE WHEN p_fallback = 'meetup' THEN ARRAY['meetup']  -- NEW
                                    WHEN v_has_place THEN ARRAY['porch'] ELSE ARRAY['pickup_home'] END::text[]
                          ELSE array_remove(d.handovers, 'seller_delivery') END,
         updated_at = now()
   WHERE d.member_id = v_uid AND 'seller_delivery' = ANY (d.handovers);
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_stop_my_seller_delivery_to(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_stop_my_seller_delivery_to(text) TO authenticated, service_role;
