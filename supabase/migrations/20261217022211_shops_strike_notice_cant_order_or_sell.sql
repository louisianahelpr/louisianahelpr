-- SHO-433 (Shops audit 12-03, lane ml-1216 sho-06): "paused" meant two things in Shops: the shop's own Pause button
-- (visitors read "This shop is paused for now") and the 3-strike limit ("Shops closes for you", "Shops is paused for
-- you"). A struck owner could think they paused their own shop. The strike notice now says what the limit stops, in the
-- same words as ShopMyStrikes and the shop_strikes_blocked error: "you can't order or sell in Shops".
--
--   shop_give_strike   VERBATIM from 20261206202741 except the two notice sentences (CHANGED below).
--
-- Notice words only: no money, no gate, no grant change. REPLAY-SAFETY: CREATE OR REPLACE, grants restated.

CREATE OR REPLACE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_reason text, p_order uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
  v_count integer;
  -- NEW (SHO-418): what the strike is for, in the words ShopMyStrikes shows (src/lib/shops/strikes.ts REASON_WORDS).
  v_why text := CASE p_reason
    WHEN 'buyer_cancelled_late' THEN 'you cancelled an order too late'
    WHEN 'buyer_no_show' THEN 'you didn''t pick up an order'
    WHEN 'shop_cancelled' THEN 'your shop cancelled an accepted order'
    WHEN 'no_ready_photo' THEN 'your shop didn''t send the ready photo in time'
    WHEN 'problem_shop_fault' THEN 'a problem with an order was your shop''s fault'
    WHEN 'admin_strike' THEN 'given by Louisiana Helpr support'
    ELSE 'a Shops order problem' END;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;
  -- NEW (SHO-455): one active strike per member per order, whatever the reason.
  IF p_order IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.shop_strikes k
     WHERE k.order_id = p_order AND k.user_id = p_user
       AND k.removed_at IS NULL AND k.expires_at > now()) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.shop_strikes (user_id, offender_side, reason, order_id, expires_at, is_seed)
  VALUES (p_user, p_side, p_reason, p_order, now() + interval '1 year',
          COALESCE((SELECT o.is_seed FROM public.shop_orders o WHERE o.id = p_order), false))
  ON CONFLICT (order_id, user_id, reason) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    v_count := public.shop_active_strike_count(p_user);
    -- S046 (Shops audit 11-12): never "4 of 3". Under the limit, the count toward it; at or past it, the count and that
    -- Shops opens again once enough of them end (ShopMyStrikes names the day).
    -- CHANGED (SHO-433): "you can't order or sell in Shops" in place of "Shops closes/is closed for you".
    PERFORM public.declutter_notify(p_user, 'warning', 'Shops strike',
      CASE WHEN v_count < 3
        THEN format('You got a Shops strike (%s of 3): %s. It ends in a year. At 3 strikes you can''t order or sell in Shops until one ends.', v_count, v_why)
        ELSE format('You got a Shops strike: %s. You now have %s, so you can''t order or sell in Shops until you are back under 3. Each strike ends a year after it was given.', v_why, v_count)
      END
        || ' If this is wrong, contact Louisiana Helpr support.',
      -- CHANGED (SHO-418): the page that lists the strike. A shop's strikes show on its dashboard; a buyer's on My orders.
      CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END);
  END IF;
  RETURN v_id;
END;
$fn$
;
REVOKE ALL ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) TO service_role;
