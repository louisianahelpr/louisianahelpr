-- FTU-1309: Free says "ask" everywhere. The giver's notice was titled "New request for your free item" while the item
-- page says "Who asked"; it now says "Someone asked for your free item" (its text already names who).
-- Only that title changes: the rest is 20261213071506 word for word. Redefines an existing function, same grants.

CREATE OR REPLACE FUNCTION public.declutter_request_free(p_item_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_seller uuid;
  v_price integer;
  v_status text;
  v_mode text;
  v_seed boolean;
  v_title text;
  v_open integer;
  v_until timestamptz;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  SELECT i.seller_id, i.current_price_cents, i.status, i.sale_mode, i.is_seed, i.title
    INTO v_seller, v_price, v_status, v_mode, v_seed, v_title
    FROM public.declutter_items i WHERE i.id = p_item_id FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('live', 'reserved')
     OR public.are_users_blocked(v_seller, v_uid)
     OR public.declutter_seller_out(v_seller)
     OR (v_seed AND public.seed_hidden_for(v_uid)) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_seller = v_uid THEN
    RAISE EXCEPTION 'own_item' USING ERRCODE = '22023';
  END IF;
  IF v_mode <> 'offers' THEN
    RAISE EXCEPTION 'sale_mode_unavailable' USING ERRCODE = '22023';
  END IF;
  IF v_price <> 0 THEN
    RAISE EXCEPTION 'not_free' USING ERRCODE = '22023', HINT = 'This item is not free any more. Check its price.';
  END IF;
  IF v_status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Someone else got this item first.';
  END IF;
  -- The 30-day pause after a missed free pickup (owner 2026-10-29).
  SELECT p.free_blocked_until INTO v_until FROM public.declutter_free_pauses p
   WHERE p.user_id = v_uid AND p.free_blocked_until > now();
  IF FOUND THEN
    RAISE EXCEPTION 'free_paused' USING ERRCODE = '42501',
      HINT = format('You can ask for free items again on %s.',
                    to_char(v_until AT TIME ZONE 'America/Chicago', 'FMMonth FMDD'));
  END IF;
  -- Serialised per member: the same advisory lock the old claim used.
  PERFORM pg_advisory_xact_lock(hashtextextended('declutter_free_claims:' || v_uid::text, 0));
  SELECT r.id INTO v_id FROM public.declutter_free_requests r
   WHERE r.item_id = p_item_id AND r.requester_id = v_uid AND r.status = 'open';
  IF FOUND THEN
    RETURN v_id;
  END IF;
  -- At most 3 at a time: open asks + free lines still waiting for a pickup choice + free pickups not done yet.
  SELECT (SELECT count(*) FROM public.declutter_free_requests r WHERE r.requester_id = v_uid AND r.status = 'open')
       + (SELECT count(*) FROM public.declutter_cart_items c
           WHERE c.buyer_id = v_uid AND c.price_cents = 0 AND c.swap_id IS NULL AND c.status = 'in_cart' AND c.checkout_by > now())
       + (SELECT count(*) FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
           WHERE c.buyer_id = v_uid AND c.status = 'paid' AND c.swap_id IS NULL AND o.status = 'paid' AND o.paid_with = 'free')
    INTO v_open;
  IF v_open >= (public.declutter_free_rules() ->> 'max_open_claims')::integer THEN
    RAISE EXCEPTION 'free_claim_limit' USING ERRCODE = '54000',
      HINT = 'You have 3 free items asked for or waiting. Pick those up or take back an ask first.';
  END IF;
  INSERT INTO public.declutter_free_requests (item_id, requester_id, seller_id)
  VALUES (p_item_id, v_uid, v_seller)
  RETURNING id INTO v_id;
  -- Named, never "Someone" (owner 2026-10-21): the giver sees who asked on the item page anyway.
  -- CHANGED 20261213071506 (DEC-460): the notice carries the request, so it clears once the giver answers it.
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(v_seller, 'declutter_offers', 'Someone asked for your free item',
    format('%s asked for "%s". Open it to see who asked and pick who gets it.',
           COALESCE((SELECT public.member_display_name(p.full_name, 'A neighbor') FROM public.profiles p WHERE p.user_id = v_uid), 'A neighbor'), v_title),
    '/declutter/item/' || p_item_id::text, v_uid);
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_request_free(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_request_free(uuid) TO authenticated, service_role;
