-- FTU-0850 / DEC-310 (owner, Fri Dec 11 2026): a seller can post from anywhere when the map can't find the exact house.
-- The listing goes up with the street or town point, and the seller confirms the spot before the first pickup.
--
-- WHAT WAS THERE: the app refused to save any address it could only place at the street or town, so a seller whose
-- rural or new address doesn't match could not post unless they stood at home. Every handover check measures 200 m
-- from the stored point, so a rough point could not simply be let in.
--
-- WHAT THIS ADDS: declutter_rough_pickup_points, the points a seller was given by a street or town match. A stored
-- pickup point (an item's, a saved pickup place's, an order's frozen place) that equals one of its seller's rough
-- points is a rough point. The mark is on the POINT, not on one table's row, so a copy (a new listing from the last
-- one, a place frozen at checkout) stays marked without any create, edit or checkout function changing. Confirming
-- replaces the point everywhere the same address holds it; nothing else has to be cleared.
--   declutter_mark_rough_pickup_point(lat, lng)     the app, before it saves such a point
--   declutter_my_unconfirmed_spots()                the seller's addresses still to confirm, and the sales waiting on each
--   declutter_confirm_pickup_spot(address, lat, lng) "I'm at this address"
--   declutter_mark_seller_set_point(lat, lng)       the same tap while posting: kept as a spot the seller set themselves
--   declutter_item_spot_set_by_seller(item)         the buyer's card: is the point I was given one the seller set? Only then
--                                                   does Directions use the point; every other address goes as its words
--   declutter_confirm_spot_reminder_sweep()         tells the seller once a sale waits on it, then once a day (6 at most)
-- UNTIL IT IS CONFIRMED: the buyer gets the address with no map point (declutter_item_address, declutter_order_place),
-- Helpr delivery is neither quoted nor ordered (declutter_refuse_rough_delivery, read by declutter_delivery_quote and by a
-- trigger on declutter_order_deliveries: delivery_unavailable), and the seller can't post the porch
-- photo (declutter_porch_photo: pickup_spot_needed) or a door-pickup photo (declutter_seller_picked_up).
-- declutter_delivery_compute and declutter_start_checkout are left alone on purpose: the price itself is being changed in
-- its own migration (20261211164915), and a restatement here would put the old price back.
-- NOT changed: who reads the address and when, holds, payouts, amounts, strikes. A sale already exact is untouched.
--
-- Each restated body is the NEWEST one before this file, plus the lines marked CHANGED (FTU-0850).
-- REPLAY-SAFE: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, grants restated, cron by name.
-- Proof: src/test/pglite/declutterRoughPickupSpot.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE TABLE IF NOT EXISTS public.declutter_rough_pickup_points (
  seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lat numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The reminder's own claim: the sale it was last about, when, and how many times for that sale.
  reminded_order uuid,
  reminded_at timestamptz,
  reminders smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (seller_id, lat, lng)
);
ALTER TABLE public.declutter_rough_pickup_points ENABLE ROW LEVEL SECURITY;
-- No policy and no client privilege, on purpose (as declutter_item_private): the RPCs below are the only way in.
REVOKE ALL ON TABLE public.declutter_rough_pickup_points FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.declutter_rough_pickup_points TO service_role;
COMMENT ON TABLE public.declutter_rough_pickup_points IS
  'Declutter FTU-0850: the street or town points a seller posted with because the map could not find the house. A stored '
  'pickup point equal to one of these is not confirmed yet. No client privilege.';

-- The points a seller set by standing there. A maps app can't find these addresses by their words, so the buyer who
-- already gets the point (declutter_item_address) is sent to it. Never read for any other address.
CREATE TABLE IF NOT EXISTS public.declutter_seller_set_points (
  seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lat numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, lat, lng)
);
ALTER TABLE public.declutter_seller_set_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.declutter_seller_set_points FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.declutter_seller_set_points TO service_role;
COMMENT ON TABLE public.declutter_seller_set_points IS
  'Declutter FTU-0850: pickup points a seller set with "I''m at this address", because the map could not find the house. '
  'Directions go to the point for these only. No client privilege.';

-- A return photo taken while the seller's spot was still rough: where it was taken proves nothing, so the admin is told.
ALTER TABLE public.declutter_refund_requests ADD COLUMN IF NOT EXISTS return_spot_unchecked boolean NOT NULL DEFAULT false;

-- Internal: the order's pickup points that are still rough (none = every point is exact or confirmed).
CREATE OR REPLACE FUNCTION public.declutter_order_rough_spots(p_order_id uuid)
RETURNS TABLE (address text, lat numeric, lng numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT DISTINCT pt.address, pt.lat, pt.lng
    FROM public.declutter_orders o
    CROSS JOIN LATERAL public.declutter_order_pickup_points(o.id) pt
    JOIN public.declutter_rough_pickup_points k ON k.seller_id = o.seller_id AND k.lat = pt.lat AND k.lng = pt.lng
   WHERE o.id = p_order_id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_rough_spots(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_rough_spots(uuid) TO service_role;

-- The app calls this before it saves a street or town point as a pickup point.
CREATE OR REPLACE FUNCTION public.declutter_mark_rough_pickup_point(p_lat numeric, p_lng numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  -- The cap only stops a runaway caller: a seller has a handful of addresses.
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (SELECT count(*) FROM public.declutter_rough_pickup_points k WHERE k.seller_id = v_uid) >= 200 THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.declutter_rough_pickup_points (seller_id, lat, lng) VALUES (v_uid, p_lat, p_lng)
  ON CONFLICT (seller_id, lat, lng) DO NOTHING;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_mark_rough_pickup_point(numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_mark_rough_pickup_point(numeric, numeric) TO authenticated, service_role;

-- "I'm at this address" while posting: the app calls this before it saves the seller's own position as a pickup point.
CREATE OR REPLACE FUNCTION public.declutter_mark_seller_set_point(p_lat numeric, p_lng numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
     OR (SELECT count(*) FROM public.declutter_seller_set_points k WHERE k.seller_id = v_uid) >= 200 THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.declutter_seller_set_points (seller_id, lat, lng) VALUES (v_uid, p_lat, p_lng)
  ON CONFLICT (seller_id, lat, lng) DO NOTHING;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_mark_seller_set_point(numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_mark_seller_set_point(numeric, numeric) TO authenticated, service_role;

-- The seller's own addresses still to confirm: saved pickup places, paid sales the buyer comes to the house for, and
-- sales whose item is on its way back (the return photo is checked at the address too).
CREATE OR REPLACE FUNCTION public.declutter_my_unconfirmed_spots()
RETURNS TABLE (address text, order_ids uuid[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT min(m.addr), COALESCE(array_agg(m.order_id) FILTER (WHERE m.order_id IS NOT NULL), '{}')
      FROM (
        SELECT btrim(pl.address) AS addr, NULL::uuid AS order_id
          FROM public.declutter_porch_places pl
          JOIN public.declutter_rough_pickup_points k ON k.seller_id = pl.seller_id AND k.lat = pl.lat AND k.lng = pl.lng
         WHERE pl.seller_id = v_uid
        UNION
        SELECT btrim(s.address), o.id
          FROM public.declutter_orders o
          CROSS JOIN LATERAL public.declutter_order_rough_spots(o.id) s
         WHERE o.seller_id = v_uid AND o.status = 'paid' AND o.handover IN ('porch', 'pickup_home')
           AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.seller_confirmed_at IS NOT NULL)
        UNION
        SELECT btrim(s.address), o.id
          FROM public.declutter_refund_requests rr
          JOIN public.declutter_orders o ON o.id = rr.order_id
          CROSS JOIN LATERAL public.declutter_order_rough_spots(o.id) s
         WHERE o.seller_id = v_uid AND rr.status = 'returning' AND rr.return_way = 'drop_off' AND rr.return_dropped_off_at IS NULL
      ) m
     WHERE m.addr IS NOT NULL
     GROUP BY lower(regexp_replace(m.addr, '\s+', ' ', 'g'));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_unconfirmed_spots() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_unconfirmed_spots() TO authenticated, service_role;

-- "I'm at this address": the seller's own position replaces the rough point everywhere that address holds it. Not
-- switched off with the feature and not limited to open sellers, as the porch photo isn't: a paid sale waits on it.
-- Answers how many stored points it set (0: this address has nothing left to confirm).
CREATE OR REPLACE FUNCTION public.declutter_confirm_pickup_spot(p_address text, p_lat numeric, p_lng numeric)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_key text := lower(regexp_replace(btrim(p_address), '\s+', ' ', 'g'));
  v_lat numeric(9,6);
  v_lng numeric(9,6);
  v_far integer;
  v_n integer;
  v_set integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'location_required' USING ERRCODE = '22023';
  END IF;
  v_lat := p_lat;
  v_lng := p_lng;
  -- The same lock as declutter_save_porch_place: an edit of the place and this never cross.
  PERFORM pg_advisory_xact_lock(hashtextextended('declutter_porch_places:' || v_uid::text, 0));
  -- Standing exactly on the town point: a hair to the side (about 10 cm), so the spot reads as confirmed.
  IF EXISTS (SELECT 1 FROM public.declutter_rough_pickup_points k WHERE k.seller_id = v_uid AND k.lat = v_lat AND k.lng = v_lng) THEN
    v_lat := v_lat + CASE WHEN v_lat > 0 THEN -0.000001 ELSE 0.000001 END;
  END IF;
  -- Within 40 km of the area we did find, the rule the posting form already uses (SHARED_LOCATION_MAX_METRES).
  SELECT max(public.helpr_task_distance_m(v_lat, v_lng, s.lat, s.lng)) INTO v_far
    FROM (
      SELECT pl.address, pl.lat::numeric AS lat, pl.lng::numeric AS lng FROM public.declutter_porch_places pl WHERE pl.seller_id = v_uid
      UNION ALL
      SELECT pp.address, pp.lat, pp.lng FROM public.declutter_order_porch_places pp WHERE pp.seller_id = v_uid
      UNION ALL
      SELECT p.pickup_address, p.pickup_lat, p.pickup_lng FROM public.declutter_item_private p WHERE p.seller_id = v_uid
    ) s
    JOIN public.declutter_rough_pickup_points k ON k.seller_id = v_uid AND k.lat = s.lat AND k.lng = s.lng
   WHERE lower(regexp_replace(btrim(s.address), '\s+', ' ', 'g')) = v_key;
  IF v_far > 40000 THEN
    RAISE EXCEPTION 'spot_far_from_address' USING ERRCODE = '22023', HINT = 'Try again when you''re at the address.';
  END IF;
  UPDATE public.declutter_porch_places t SET lat = v_lat, lng = v_lng, updated_at = now()
    FROM public.declutter_rough_pickup_points k
   WHERE t.seller_id = v_uid AND k.seller_id = v_uid AND k.lat = t.lat AND k.lng = t.lng
     AND lower(regexp_replace(btrim(t.address), '\s+', ' ', 'g')) = v_key;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_set := v_set + v_n;
  UPDATE public.declutter_order_porch_places t SET lat = v_lat, lng = v_lng
    FROM public.declutter_rough_pickup_points k
   WHERE t.seller_id = v_uid AND k.seller_id = v_uid AND k.lat = t.lat AND k.lng = t.lng
     AND lower(regexp_replace(btrim(t.address), '\s+', ' ', 'g')) = v_key;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_set := v_set + v_n;
  UPDATE public.declutter_item_private t SET pickup_lat = v_lat, pickup_lng = v_lng
    FROM public.declutter_rough_pickup_points k
   WHERE t.seller_id = v_uid AND k.seller_id = v_uid AND k.lat = t.pickup_lat AND k.lng = t.pickup_lng
     AND lower(regexp_replace(btrim(t.pickup_address), '\s+', ' ', 'g')) = v_key;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_set := v_set + v_n;
  IF v_set > 0 THEN
    INSERT INTO public.declutter_seller_set_points (seller_id, lat, lng) VALUES (v_uid, v_lat, v_lng)
    ON CONFLICT (seller_id, lat, lng) DO NOTHING;
  END IF;
  RETURN v_set;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_confirm_pickup_spot(text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_confirm_pickup_spot(text, numeric, numeric) TO authenticated, service_role;

-- Helpr delivery waits for the spot: refused when the pickup the delivery would be priced from is a rough point. The same
-- pickup declutter_delivery_compute uses: the buyer's chosen place when the seller has saved places, else the items'.
-- p_lines NULL = the buyer's cart from that seller (a quote).
CREATE OR REPLACE FUNCTION public.declutter_refuse_rough_delivery(p_buyer uuid, p_seller uuid, p_lines uuid[])
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_rough boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.declutter_porch_places pl WHERE pl.seller_id = p_seller) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.declutter_porch_place_choices ch
        JOIN public.declutter_porch_places pl ON pl.id = ch.place_id AND pl.seller_id = p_seller
        JOIN public.declutter_rough_pickup_points k ON k.seller_id = p_seller AND k.lat = pl.lat AND k.lng = pl.lng
       WHERE ch.buyer_id = p_buyer AND ch.seller_id = p_seller) INTO v_rough;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.declutter_cart_items c
        JOIN public.declutter_item_private p ON p.item_id = c.item_id
        JOIN public.declutter_rough_pickup_points k ON k.seller_id = p_seller AND k.lat = p.pickup_lat AND k.lng = p.pickup_lng
       WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller
         AND (CASE WHEN p_lines IS NULL THEN c.status = 'in_cart' AND c.checkout_by > now() ELSE c.id = ANY (p_lines) END)) INTO v_rough;
  END IF;
  IF v_rough THEN
    RAISE EXCEPTION 'delivery_unavailable' USING ERRCODE = '22023',
      HINT = 'Helpr delivery isn''t available for this order. Choose pickup.';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_refuse_rough_delivery(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refuse_rough_delivery(uuid, uuid, uuid[]) TO service_role;

-- Checkout: declutter_start_checkout writes the order's delivery after it links the lines, so the refusal undoes the order.
CREATE OR REPLACE FUNCTION public.declutter_order_delivery_needs_spot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM public.declutter_refuse_rough_delivery(o.buyer_id, o.seller_id,
            ARRAY(SELECT c.id FROM public.declutter_cart_items c WHERE c.order_id = o.id))
     FROM public.declutter_orders o WHERE o.id = NEW.order_id;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_delivery_needs_spot() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS declutter_order_delivery_needs_spot ON public.declutter_order_deliveries;
CREATE TRIGGER declutter_order_delivery_needs_spot BEFORE INSERT ON public.declutter_order_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.declutter_order_delivery_needs_spot();

-- The readers and the handover steps, each restated from its newest body.

-- declutter_item_address, from 20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql
CREATE OR REPLACE FUNCTION public.declutter_item_address(p_item_id uuid)
 RETURNS TABLE(pickup_address text, pickup_lat numeric, pickup_lng numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_access text := public.declutter_address_access(p_item_id, (SELECT auth.uid()));
  v_pp public.declutter_order_porch_places%ROWTYPE;
  v_seller uuid;
BEGIN
  -- CHANGED (lead 10-30): closed on a held sale: no rows.
  IF v_access = 'held_closed' THEN
    RETURN;
  END IF;
  IF v_access IS DISTINCT FROM 'paid_buyer' AND NOT public.declutter_in_agreed_sale(p_item_id, (SELECT auth.uid())) THEN
    PERFORM public.require_feature('declutter');
  END IF;
  IF v_access IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- D-NEW14 (20261030164712): the paid buyer of an order with a frozen porch place gets THAT place only, never the
  -- item's own address or the seller's other places.
  IF v_access = 'paid_buyer' THEN
    SELECT pp.* INTO v_pp
      FROM public.declutter_cart_items c
      JOIN public.declutter_orders o ON o.id = c.order_id
      JOIN public.declutter_order_porch_places pp ON pp.order_id = o.id
     WHERE c.item_id = p_item_id AND c.status = 'paid' AND o.status = 'paid' AND o.buyer_id = (SELECT auth.uid())
     ORDER BY o.paid_at DESC NULLS LAST LIMIT 1;
    IF v_pp.order_id IS NOT NULL THEN
      -- CHANGED (FTU-0850): a point the seller has not confirmed is never given to the buyer: the address, no pin.
      -- v_seller, not v_pp.seller_id: the frozen place's seller is cleared when their account goes.
      SELECT i.seller_id INTO v_seller FROM public.declutter_items i WHERE i.id = p_item_id;
      RETURN QUERY
        SELECT v_pp.address, CASE WHEN k.lat IS NULL THEN v_pp.lat END, CASE WHEN k.lat IS NULL THEN v_pp.lng END
          FROM (SELECT 1) one
          LEFT JOIN public.declutter_rough_pickup_points k ON k.seller_id = v_seller AND k.lat = v_pp.lat AND k.lng = v_pp.lng;
      RETURN;
    END IF;
  END IF;
  RETURN QUERY
    SELECT p.pickup_address,
           -- CHANGED (FTU-0850): as above, for a sale with no frozen place. The seller still reads their own point.
           CASE WHEN v_access = 'seller' OR k.lat IS NULL THEN p.pickup_lat END,
           CASE WHEN v_access = 'seller' OR k.lat IS NULL THEN p.pickup_lng END
      FROM public.declutter_item_private p
      LEFT JOIN public.declutter_rough_pickup_points k ON k.seller_id = p.seller_id AND k.lat = p.pickup_lat AND k.lng = p.pickup_lng
     WHERE p.item_id = p_item_id;
END;
$function$;

-- Is the point declutter_item_address gives this caller one the seller set themselves? It asks that function, so it
-- answers nobody who isn't given the point, and false while the spot is not confirmed (no point is given then).
CREATE OR REPLACE FUNCTION public.declutter_item_spot_set_by_seller(p_item_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_item_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.declutter_item_address(p_item_id) a
      JOIN public.declutter_items i ON i.id = p_item_id
      JOIN public.declutter_seller_set_points k ON k.seller_id = i.seller_id AND k.lat = a.pickup_lat AND k.lng = a.pickup_lng);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_item_spot_set_by_seller(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_item_spot_set_by_seller(uuid) TO authenticated, service_role;

-- declutter_order_place, from 20261211170000_declutter_no_helpr_becomes_a_meetup.sql
CREATE OR REPLACE FUNCTION public.declutter_order_place(p_order_id uuid)
 RETURNS TABLE(label text, area text, address text, lat numeric, lng numeric, weekdays smallint[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_open boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF o.id IS NULL OR v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (lead 10-30): closed on a held sale, for the buyer.
  -- CHANGED (Q4-95 DEC-169): the buyer's exact address (and lat/lng) ends at the handover, as declutter_item_address's
  -- does: a handed-over order gives the buyer only the area and the weekdays. It read status IN ('paid', 'handed_over'),
  -- and declutter_held_address_closed only ever closes a PAID order, so a handed-over buyer kept it with no end date.
  v_open := v_side = 'seller' OR o.status = 'paid';
  v_open := v_open AND (v_side = 'seller' OR NOT public.declutter_held_address_closed(o.id));
  -- CHANGED (DEC-195): the buyer's only while they come to the seller. Checkout freezes a place on every Helpr delivery too
  -- (where the Helpr picks up), and this read handed it to the buyer, during the delivery and after it became a meetup.
  v_open := v_open AND (v_side = 'seller' OR COALESCE(o.handover, '') IN ('porch', 'pickup_home'));
  RETURN QUERY
    SELECT CASE WHEN v_side = 'seller' THEN pp.label END, pp.area,
           CASE WHEN v_open THEN pp.address END,
           -- CHANGED (FTU-0850): the buyer never gets a point the seller has not confirmed. The address is unchanged.
           CASE WHEN v_open AND (v_side = 'seller' OR k.lat IS NULL) THEN pp.lat::numeric END,
           CASE WHEN v_open AND (v_side = 'seller' OR k.lat IS NULL) THEN pp.lng::numeric END,
           pp.weekdays
      FROM public.declutter_order_porch_places pp
      LEFT JOIN public.declutter_rough_pickup_points k ON k.seller_id = o.seller_id AND k.lat = pp.lat AND k.lng = pp.lng
     WHERE pp.order_id = o.id;
END;
$function$;

-- declutter_delivery_quote, from 20261103072510_declutter_checkout_reach_not_found_is_404.sql
CREATE OR REPLACE FUNCTION public.declutter_delivery_quote(p_seller_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  q record;
BEGIN
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  IF p_seller_id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                  WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id
                    AND c.status = 'in_cart' AND c.checkout_by > now()) THEN
    RAISE EXCEPTION 'cart_empty' USING ERRCODE = '55000';
  END IF;
  IF public.declutter_seller_out(p_seller_id) OR public.are_users_blocked(p_seller_id, v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (FTU-0850): no price from a street or town point the seller has not confirmed yet.
  PERFORM public.declutter_refuse_rough_delivery(v_uid, p_seller_id, NULL);
  SELECT * INTO q FROM public.declutter_delivery_compute(v_uid, p_seller_id, NULL);
  RETURN jsonb_build_object('road_miles', q.road_miles, 'size', q.size, 'delivery_cents', q.delivery_cents,
    'base_cents', q.base_cents, 'per_mile_cents', q.per_mile_cents, 'size_cents', q.size_cents,
    'dropoff_area', q.dropoff_area);
END;
$fn$;

-- declutter_porch_photo, from 20261211004102_q4_78_porch_photo_by_the_day.sql
CREATE OR REPLACE FUNCTION public.declutter_porch_photo(p_order_id uuid, p_photo_path text, p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_m integer;
  v_done jsonb;
  v_day date;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' AND o.handover = 'porch' THEN
    RETURN jsonb_build_object('result', 'already_handed_over');
  END IF;
  IF o.status <> 'paid' OR o.handover <> 'porch' THEN
    RAISE EXCEPTION 'not_a_porch_pickup' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
    RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000';
  END IF;
  -- Audit 1a #4 (20261029201542): the seller puts it out ON the buyer's booked day, never before, so the buyer is
  -- not told to come early and the payout clock does not start early. The day is the booking's porch day, else the
  -- Louisiana date of an older timed booking's slot.
  IF v_side = 'seller' THEN
    SELECT COALESCE(b.pickup_day, (b.slot_start AT TIME ZONE 'America/Chicago')::date) INTO v_day
      FROM public.declutter_bookings b WHERE b.order_id = o.id;
    -- Fail closed: no day read (not_booked_yet above should make that impossible) is refused too, never waved through.
    IF v_day IS NULL OR (now() AT TIME ZONE 'America/Chicago')::date < v_day THEN
      RAISE EXCEPTION 'porch_day_not_yet' USING ERRCODE = '55000',
        HINT = format('Put it out on %s, the day the buyer picked.', to_char(v_day, 'FMDay, Mon FMDD'));
    END IF;
    -- CHANGED (DEC-171, small call S5): and never after it. A photo days later would refuse the buyer's "They didn't
    -- show" (seller_set_out) and start the payout clock on a day the buyer never picked.
    IF (now() AT TIME ZONE 'America/Chicago')::date > v_day THEN
      -- CHANGED (Q4-78 review, kept from 20261211060050): with the photo already in there is no other day to pick
      -- (declutter_book_porch_day refuses seller_set_out), so a retake gets its own code and words.
      IF EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL) THEN
        RAISE EXCEPTION 'porch_photo_closed' USING ERRCODE = '55000',
          HINT = 'Your pickup day has passed, so the porch photo can''t be changed now.';
      END IF;
      RAISE EXCEPTION 'porch_day_over' USING ERRCODE = '55000',
        HINT = 'Your pickup day has passed. Pick another day with the buyer.';
    END IF;
  END IF;
  -- BUY-17 (owner 11-03, lead call the same hour): the buyer's "Picked up" photo finishes the sale and pays the
  -- seller like "I got it" does, so it waits for the seller's porch photo too (same refusal, same reason).
  IF v_side = 'buyer' AND NOT EXISTS (
       SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL) THEN
    RAISE EXCEPTION 'porch_photo_not_in' USING ERRCODE = '22023',
      HINT = 'You can take your pickup photo once the seller posts the porch photo.';
  END IF;
  IF p_photo_path IS NULL
     OR split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
     OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'declutter'
     OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'handover'
     OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
     OR split_part(p_photo_path, '/', 5) = ''
     OR split_part(p_photo_path, '/', 6) <> ''
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  -- Live camera only (20261029002010): uploaded in the last 10 minutes, by the storage server's own clock.
  IF NOT public.handover_photo_is_fresh('declutter-handover', p_photo_path) THEN
    RAISE EXCEPTION 'photo_too_old' USING ERRCODE = '22023',
      HINT = 'Take a new photo now: a handover photo must be taken in the last 10 minutes.';
  END IF;
  -- Both sides' photos are taken at the address (20261028235709): the seller's "Left on porch" as the buyer's
  -- "Picked up".
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'location_required' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (FTU-0850): the seller confirms the exact spot before the item can be marked out for pickup.
  IF v_side = 'seller' AND EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN
    RAISE EXCEPTION 'pickup_spot_needed' USING ERRCODE = '55000',
      HINT = 'Confirm your pickup spot first, then post the porch photo.';
  END IF;
  -- Haversine, metres, to the NEAREST pickup point of the ORDER (D-NEW14, 20261030164712): the porch place frozen
  -- on it at checkout, else (an order with no place) every item's own point, as before (authz review 2.7).
  SELECT min(round(2 * 6371000 * asin(least(1, sqrt(
           power(sin(radians((p_lat - pt.lat) / 2)), 2)
           + cos(radians(pt.lat)) * cos(radians(p_lat)) * power(sin(radians((p_lng - pt.lng) / 2)), 2)))))::integer)
    INTO v_m
    FROM public.declutter_order_pickup_points(o.id) pt;
  IF v_m IS NULL OR v_m > 200 THEN
    RAISE EXCEPTION 'not_at_pickup' USING ERRCODE = '22023', HINT = 'Take the photo at the pickup address.';
  END IF;
  IF v_side = 'seller' THEN
    -- CHANGED (DEC-171, small call S5): a retake swaps the photo but keeps the first set_out_at (the payout clock does
    -- not move) and does not tell the buyer again.
    IF EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL) THEN
      UPDATE public.declutter_handovers SET set_out_photo_path = p_photo_path, set_out_distance_m = v_m
       WHERE order_id = o.id;
      RETURN jsonb_build_object('result', 'set_out', 'distance_m', v_m, 'retake', true);
    END IF;
    UPDATE public.declutter_handovers SET set_out_photo_path = p_photo_path, set_out_at = now(), set_out_distance_m = v_m
     WHERE order_id = o.id;
    -- The buyer's signal to go (20261028225038): its own title, the Pickups switch, Buying.
    PERFORM public.declutter_notice_ref(p_order_id); -- Q2659
    PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'It''s on the porch: pick it up today',
      -- CHANGED (FTU-0835): names the item and says the same step as the Buying card.
      format('The seller put %s out. Pick it up, then tap I got it in Buying.', public.declutter_order_items_named(o.id)),
      '/declutter?tab=buying', o.seller_id);
    RETURN jsonb_build_object('result', 'set_out', 'distance_m', v_m);
  END IF;
  UPDATE public.declutter_handovers
     SET picked_up_photo_path = p_photo_path, picked_up_at = now(), picked_up_distance_m = v_m
   WHERE order_id = o.id;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Your item was picked up',
      'The buyer picked up the item from your porch. A problem report is open, so our team decides before anyone is paid.',
      '/declutter?view=sales', o.buyer_id);
    RETURN jsonb_build_object('result', 'picked_up', 'distance_m', v_m, 'paid', false);
  END IF;
  v_done := public.declutter_complete_handover(o.id, 'porch');
  RETURN jsonb_build_object('result', 'picked_up', 'distance_m', v_m, 'paid', true, 'payout_id', v_done->'payout_id');
END;
$function$;

-- declutter_seller_picked_up, from 20261109224952_notices_card_fee_and_our_team.sql
CREATE OR REPLACE FUNCTION public.declutter_seller_picked_up(p_order_id uuid, p_photo_path text,
  p_lat numeric DEFAULT NULL, p_lng numeric DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_out jsonb;
  v_m integer;
  h public.declutter_handovers;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over');
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF v_side <> 'seller' THEN
    RAISE EXCEPTION 'wrong_side' USING ERRCODE = '42501';
  END IF;
  -- Q2425: handing it over at a safe meeting spot is the same act as at the door.
  IF o.handover NOT IN ('pickup_home', 'meetup') THEN
    RAISE EXCEPTION 'not_a_door_pickup' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
    RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000';
  END IF;
  -- Not before the booked time (lh-money-escrow review #1): the seller cannot
  -- mark it picked up, and be paid, before the buyer could have come.
  IF EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start > now()) THEN
    RAISE EXCEPTION 'before_pickup_time' USING ERRCODE = '55000',
      HINT = 'You can mark it picked up from the booked pickup time.';
  END IF;
  p_photo_path := NULLIF(btrim(p_photo_path), '');
  IF p_photo_path IS NOT NULL THEN
    IF split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'handover'
       OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
       OR split_part(p_photo_path, '/', 5) = ''
       OR split_part(p_photo_path, '/', 6) <> ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = p_photo_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
    -- Live camera only (20261029002010): uploaded in the last 10 minutes, by the storage server's own clock.
    IF NOT public.handover_photo_is_fresh('declutter-handover', p_photo_path) THEN
      RAISE EXCEPTION 'photo_too_old' USING ERRCODE = '22023',
        HINT = 'Take a new photo now: a handover photo must be taken in the last 10 minutes.';
    END IF;
    -- A photo is taken where the handover is (20261028235709): the meeting spot frozen on the order, or the
    -- nearest item pickup point of a door pickup.
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'location_required' USING ERRCODE = '22023';
    END IF;
    IF o.handover = 'meetup' THEN
      SELECT public.helpr_task_distance_m(p_lat, p_lng, m.spot_lat, m.spot_lng) INTO v_m
        FROM public.declutter_order_meetups m WHERE m.order_id = o.id;
      IF v_m IS NULL OR v_m > 200 THEN
        RAISE EXCEPTION 'not_at_meetup' USING ERRCODE = '22023', HINT = 'Take the photo at the meeting spot.';
      END IF;
    ELSE
      -- CHANGED (FTU-0850): a photo is never measured from a point the seller has not confirmed. Asked and measured on
      -- the ORDER's points, as the porch photo: the place frozen at checkout, where the buyer comes, else the items' own.
      IF EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN
        RAISE EXCEPTION 'pickup_spot_needed' USING ERRCODE = '55000',
          HINT = 'Confirm your pickup spot first.';
      END IF;
      SELECT min(public.helpr_task_distance_m(p_lat, p_lng, pt.lat, pt.lng)) INTO v_m
        FROM public.declutter_order_pickup_points(o.id) pt;
      IF v_m IS NULL OR v_m > 200 THEN
        RAISE EXCEPTION 'not_at_pickup' USING ERRCODE = '22023', HINT = 'Take the photo at the pickup address.';
      END IF;
    END IF;
  END IF;
  -- CHANGED (owner 10-30): a paid sale waits for the buyer. A free claim moves no money, so it finishes as before.
  IF o.paid_with = 'free' THEN
    -- complete_handover first (it refuses an open problem); then the photo is kept with the handover.
    v_out := public.declutter_complete_handover(o.id, 'seller');
    IF p_photo_path IS NOT NULL THEN
      UPDATE public.declutter_handovers SET picked_up_photo_path = p_photo_path, picked_up_at = now(), picked_up_distance_m = v_m
       WHERE order_id = o.id AND picked_up_photo_path IS NULL;
    END IF;
    RETURN v_out;
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this sale. Our team decides before anyone is paid.';
  END IF;
  INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
  ON CONFLICT (order_id) DO NOTHING;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  IF h.no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The buyer says you didn''t show. Answer that report on this order.';
  END IF;
  IF h.seller_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'seller_confirmed');
  END IF;
  UPDATE public.declutter_handovers
     SET seller_confirmed_at = now(),
         picked_up_photo_path = COALESCE(picked_up_photo_path, p_photo_path),
         picked_up_at = CASE WHEN picked_up_photo_path IS NULL AND p_photo_path IS NOT NULL THEN now() ELSE picked_up_at END,
         picked_up_distance_m = CASE WHEN picked_up_photo_path IS NULL AND p_photo_path IS NOT NULL THEN v_m ELSE picked_up_distance_m END
   WHERE order_id = o.id;
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'The seller says you have it',
    format('About %s. Tap "I got it" in Buying. If you don''t have it, report a problem there. If we don''t hear from you, the seller is paid in 48 hours.',
           public.declutter_order_items_named(o.id)),
    '/declutter?tab=buying', o.seller_id);
  RETURN jsonb_build_object('result', 'seller_confirmed');
END;
$function$
;

-- declutter_return_dropped_off, from 20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql
CREATE OR REPLACE FUNCTION public.declutter_return_dropped_off(p_request_id uuid, p_photo_path text, p_lat numeric,
  p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  r public.declutter_refund_requests;
  v_m integer;
  v_max integer := 200;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_refund_requests x WHERE x.id = p_request_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'buyer' THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status <> 'returning' OR r.return_way IS DISTINCT FROM 'drop_off' THEN
    RAISE EXCEPTION 'not_a_drop_off' USING ERRCODE = '55000';
  END IF;
  IF r.return_dropped_off_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_dropped_off');
  END IF;
  IF (now() AT TIME ZONE 'America/Chicago')::date < r.return_day THEN
    RAISE EXCEPTION 'before_return_day' USING ERRCODE = '55000',
      HINT = 'You can drop it off from the day the seller picked.';
  END IF;
  IF NOT public.declutter_return_photo_ok(o.id, v_uid, p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  -- Live camera only (20261029002010): uploaded in the last 10 minutes, by the storage server's own clock.
  IF NOT public.handover_photo_is_fresh('declutter-handover', p_photo_path) THEN
    RAISE EXCEPTION 'photo_too_old' USING ERRCODE = '22023',
      HINT = 'Take a new photo now: a handover photo must be taken in the last 10 minutes.';
  END IF;
  -- At the address (20261028235709): within 200 m of the NEAREST pickup point of the ORDER (Q2486, D-NEW14): the porch
  -- place frozen on it at checkout, else (an order with no place) every item's own point, as before.
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'location_required' USING ERRCODE = '22023';
  END IF;
  SELECT min(round(2 * 6371000 * asin(least(1, sqrt(
           power(sin(radians((p_lat - pt.lat) / 2)), 2)
           + cos(radians(pt.lat)) * cos(radians(p_lat)) * power(sin(radians((p_lng - pt.lng) / 2)), 2)))))::integer)
    INTO v_m
    FROM public.declutter_order_pickup_points(o.id) pt;
  -- CHANGED (FTU-0850): a door pickup can finish before the seller confirmed the spot. The buyer bringing the item back
  -- is then at the real house, away from the town point, so the check is the distance the confirm step itself allows.
  IF EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN
    v_max := 40000;
  END IF;
  IF v_m IS NULL OR v_m > v_max THEN
    RAISE EXCEPTION 'not_at_pickup' USING ERRCODE = '22023', HINT = 'Take the photo at the seller''s pickup address.';
  END IF;
  -- v_max > 200: the photo's place could not be checked. The seller, and an admin if it comes to that, are told so.
  UPDATE public.declutter_refund_requests SET return_photo_path = p_photo_path, return_dropped_off_at = now(),
         return_spot_unchecked = v_max > 200
   WHERE id = r.id;
  PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'The buyer brought the item back',
    CASE WHEN v_max > 200
      THEN 'The buyer says they left the item at your pickup address and took a photo. We couldn''t check the spot on the map, so look for it first. If it''s there, tap "I got it back" to send the refund.'
      ELSE 'The buyer left the item at your pickup address and took a photo. Check it, then tap "I got it back" to send the refund.' END,
    '/declutter?view=selling', v_uid);
  RETURN jsonb_build_object('result', 'dropped_off', 'distance_m', v_m);
END;
$fn$;

-- declutter_refund_request_sweep, from 20261030071818_declutter_returns.sql
CREATE OR REPLACE FUNCTION public.declutter_refund_request_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  d record;
  r public.declutter_refund_requests;
  v_n integer := 0;
BEGIN
  FOR d IN
    SELECT x.id, x.order_id FROM public.declutter_refund_requests x
     WHERE (x.status = 'open' AND x.answer_by <= now()) OR (x.status = 'offered' AND x.offer_answer_by <= now())
        OR (x.status = 'returning' AND x.return_by <= now() AND public.declutter_return_backstop_at(x) <= now())
     ORDER BY x.created_at
     LIMIT 200
  LOOP
    BEGIN
      PERFORM public.declutter_lock_order(d.order_id);
      SELECT * INTO r FROM public.declutter_refund_requests WHERE id = d.id FOR UPDATE;
      IF (r.status = 'open' AND r.answer_by <= now()) OR (r.status = 'offered' AND r.offer_answer_by <= now())
         OR (r.status = 'returning' AND public.declutter_return_backstop_at(r) <= now()) THEN
        PERFORM public.declutter_refund_request_to_admin(r.id,
          CASE WHEN r.status = 'open' THEN 'the seller did not answer in 24 hours'
               WHEN r.status = 'returning' AND r.return_dropped_off_at IS NOT NULL
                 THEN 'the buyer dropped the item off with a photo but the seller did not confirm getting it back'
                      -- CHANGED (FTU-0850): the photo's place proves nothing while the seller's spot was unconfirmed.
                      || CASE WHEN r.return_spot_unchecked THEN '. Where the photo was taken was not checked: the map could not find the seller''s address'
                              ELSE '' END
               WHEN r.status = 'returning' THEN 'the seller agreed to a full refund but did not confirm getting the item back in time'
               ELSE format('the seller offered $%s back and the buyer did not answer in 24 hours', to_char(r.offer_cents / 100.0, 'FM999990.00')) END);
        v_n := v_n + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad request never stops the rest; it is logged and retried next run (lh-money-escrow review, should-fix 3).
      PERFORM public.log_cron_defect('declutter_refund_request_sweep', d.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('to_admin', v_n);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_refund_request_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refund_request_sweep() TO service_role;

REVOKE ALL ON FUNCTION public.declutter_item_address(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_item_address(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_order_place(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_place(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_delivery_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_quote(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_porch_photo(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_porch_photo(uuid, text, numeric, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_seller_picked_up(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_picked_up(uuid, text, numeric, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_return_dropped_off(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_return_dropped_off(uuid, text, numeric, numeric) TO authenticated, service_role;

-- The reminder. A sweep, not a trigger on the payment: a claim's lines, a fallen-through delivery and a late place all
-- end in the same state (a paid house pickup on a rough point), and the state is what it reads.
CREATE OR REPLACE FUNCTION public.declutter_confirm_spot_reminder_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  s record;
  v_sent integer := 0;
BEGIN
  FOR r IN
    SELECT k.seller_id, k.lat, k.lng, k.reminded_order, k.reminded_at, k.reminders
      FROM public.declutter_rough_pickup_points k
     WHERE EXISTS (SELECT 1 FROM public.declutter_orders o
                    WHERE o.seller_id = k.seller_id AND o.status = 'paid' AND o.handover IN ('porch', 'pickup_home'))
     ORDER BY k.seller_id, k.lat, k.lng
       FOR UPDATE OF k SKIP LOCKED
  LOOP
   BEGIN
    -- The soonest pickup waiting on this point.
    SELECT o.id, o.buyer_id INTO s
      FROM public.declutter_orders o
      CROSS JOIN LATERAL public.declutter_order_rough_spots(o.id) p
      LEFT JOIN public.declutter_bookings b ON b.order_id = o.id
     WHERE o.seller_id = r.seller_id AND o.status = 'paid' AND o.handover IN ('porch', 'pickup_home')
       AND p.lat = r.lat AND p.lng = r.lng
       -- A door pickup the seller already said is done has no one left to wait for.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.seller_confirmed_at IS NOT NULL)
     ORDER BY b.slot_start NULLS LAST, o.paid_at NULLS LAST, o.id
     LIMIT 1;
    CONTINUE WHEN NOT FOUND;
    -- A new sale is told at once; the same sale once a day, 6 times at most.
    CONTINUE WHEN s.id IS NOT DISTINCT FROM r.reminded_order
              AND (r.reminders >= 6 OR r.reminded_at > now() - interval '24 hours');
    UPDATE public.declutter_rough_pickup_points k
       SET reminded_order = s.id, reminded_at = now(),
           reminders = CASE WHEN s.id IS NOT DISTINCT FROM r.reminded_order THEN r.reminders + 1 ELSE 1 END
     WHERE k.seller_id = r.seller_id AND k.lat = r.lat AND k.lng = r.lng;
    PERFORM public.declutter_notice_about(s.id);
    PERFORM public.declutter_notice_ref(s.id);
    PERFORM public.declutter_pickup_remind(r.seller_id, 'Confirm your pickup spot',
      format('The map couldn''t find your house, and a buyer is coming for %s. When you''re home, open the sale and tap "I''m at this address".',
             public.declutter_order_items_named(s.id)),
      '/declutter?tab=selling', s.buyer_id);
    PERFORM public.declutter_notice_about(NULL);
    v_sent := v_sent + 1;
   EXCEPTION WHEN OTHERS THEN
    -- This seller's claim and notice roll back together (the block's savepoint); the next run tries again.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'declutter confirm-spot reminder failed for one seller',
            jsonb_build_object('source', 'declutter_confirm_spot_reminder_sweep', 'seller_id', r.seller_id::text),
            jsonb_build_object('error', SQLERRM));
   END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_confirm_spot_reminder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_confirm_spot_reminder_sweep() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('declutter-confirm-spot-reminders', interval '1 hour',
            'Owner 12-11 (FTU-0850): a seller who posted with a street or town point is told to confirm the spot once a buyer is coming.',
            'exempt', 'Almost every run finds no sale waiting on an unconfirmed spot: nothing to send is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('declutter-confirm-spot-reminders', '10,25,40,55 * * * *',
      $c$SELECT public.cron_record_work('declutter-confirm-spot-reminders', to_jsonb(public.declutter_confirm_spot_reminder_sweep()));$c$);
  END IF;
END
$do$;

-- Q807: the new tables refuse writes from an unconfirmed-email session (replay-safe; the gate skips tables it already holds).
SELECT public.attach_unconfirmed_email_gate();
