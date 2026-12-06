-- DEC-208 (Declutter deep audit 12-03): unticking "I'll deliver" quietly made some listings Helpr-delivery-only.
--
-- What was broken: declutter_stop_my_seller_delivery (20261031183416, the newest definition) set a live listing whose
-- only way was 'seller_delivery' to ARRAY['delivery'] (Helpr delivery only), while the saved default in the same call
-- fell back to ARRAY['porch']. A Helpr-only listing can't be picked up, and a FREE listing left with only 'delivery'
-- can't check out at all (declutter_handover_refused allows 'delivery' only when every line is paid). The 'delivery'
-- fallback was a lane's choice (20261031180550 header), not an owner decision.
--
-- The fix: ONE fallback for both, the seller's own pickup way, never 'delivery'. A listing gets 'porch' only when
-- its porch pickup is switched on (porch_ok, default true), else 'pickup_home': declutter_start_checkout refuses porch
-- on any line with porch_ok = false (porch_unavailable), so a saved pickup place alone must not pick porch there.
-- Porch with no saved place still checks out (the place check runs only when the seller has a place).
-- For the saved default (no listing), 'porch' when the seller has a saved pickup place, else 'pickup_home'.
-- Everything else is restated exactly from 20261031183416 (same signature, return, grants).
--
-- REPLAY-SAFETY: CREATE OR REPLACE only; declutter_porch_places exists since 20261030164712.
CREATE OR REPLACE FUNCTION public.declutter_stop_my_seller_delivery()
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
      v_ways := CASE WHEN COALESCE(r.porch_ok, true) THEN ARRAY['porch'] ELSE ARRAY['pickup_home'] END::text[];
    END IF;
    PERFORM set_config('declutter.editing_listing', r.id::text, true);
    UPDATE public.declutter_items SET handovers = v_ways, updated_at = now() WHERE id = r.id AND seller_id = v_uid;
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('declutter.editing_listing', '', true);
  UPDATE public.declutter_seller_defaults d
     SET handovers = CASE WHEN cardinality(array_remove(d.handovers, 'seller_delivery')) < 1
                          THEN CASE WHEN v_has_place THEN ARRAY['porch'] ELSE ARRAY['pickup_home'] END::text[]
                          ELSE array_remove(d.handovers, 'seller_delivery') END,
         updated_at = now()
   WHERE d.member_id = v_uid AND 'seller_delivery' = ANY (d.handovers);
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_stop_my_seller_delivery() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_stop_my_seller_delivery() TO authenticated, service_role;
