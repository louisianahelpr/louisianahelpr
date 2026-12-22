-- Fix queue 12-03 Q5-103 (Shops custom requests): SHO-334, SHO-350. Ported from fqq/Q5-103-1203
-- (20261204071812, never landed) onto the newest definitions.
--
-- SHO-334: the shop's request card read "A buyer's request" on every row while order cards and the chat show the
--   buyer's first name. shops_my_custom_requests now returns 'buyer_first_name' on the shop's rows, under the shop
--   chat's rule (shops_talk_view: no name across a block or a ban via declutter_names_hidden), NULL for a deleted
--   (anonymized) buyer and always NULL on the buyer's own rows.
-- SHO-350: when the order of a quoted price closes without a charge, the request goes back to 'quoted' with no
--   reason on the card. New column shop_custom_requests.reopened_at, stamped by the reopen trigger; the read returns
--   'reopened' (stamped, still quoted and the price still good). A new order moves the row to 'accepted', so the
--   flag only shows on a reopened price.
--   shop_orders_custom_request_reopen restated VERBATIM from its newest CREATE (20261206213618) plus the stamp;
--   shops_my_custom_requests restated VERBATIM from its newest CREATE (20261217021244) plus the two keys.
--
-- MONEY: none. AUTHZ: same callers and grants; a definer read gains the buyer's first name for the shop.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/shopsCustomRequestNameReopen.pglite.mjs (NEW_MIGRATION=skip red).

ALTER TABLE public.shop_custom_requests ADD COLUMN IF NOT EXISTS reopened_at timestamptz;

CREATE OR REPLACE FUNCTION public.shop_orders_custom_request_reopen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  r record;
  v_name text;
  v_owner uuid;
  v_taking boolean;
BEGIN
  IF OLD.status = 'held' AND NEW.status IN ('declined', 'expired', 'cancelled') THEN
    FOR r IN
      UPDATE public.shop_custom_requests cr
         SET status = CASE WHEN cr.expires_at > now() THEN 'quoted' ELSE 'expired' END,
             order_id = NULL,
             closed_at = CASE WHEN cr.expires_at > now() THEN NULL ELSE cr.expires_at END,
             -- NEW (SHO-350): stamped so the card can say the last order didn't go through; a price that ran out has no
             -- order left to place, so it carries no stamp.
             reopened_at = CASE WHEN cr.expires_at > now() THEN now() END,
             updated_at = now()
       WHERE cr.order_id = NEW.id
         AND cr.status = 'accepted'
      RETURNING cr.buyer_id, cr.shop_id, cr.status
    LOOP
      SELECT s.name, s.owner_id, NOT s.paused AND s.hidden_at IS NULL AND s.custom_orders <> 'off'
        INTO v_name, v_owner, v_taking FROM public.shops s WHERE s.id = r.shop_id;
      CONTINUE WHEN v_owner IS NULL OR public.are_users_blocked(r.buyer_id, v_owner);
      IF r.status = 'expired' THEN
        -- Money review should-fix 2: past its 7 days the price ends; say so as the request sweep does (never across a
        -- block).
        PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order price ended',
          format('The price from %s for your custom order ended after 7 days. You can ask the shop again.', v_name),
          '/shops/orders', v_owner);
      ELSIF NEW.status IN ('declined', 'expired') AND v_taking THEN
        -- CHANGED (SHO-323): the shop couldn't do that day, but its price still stands. The buyer who cancelled the
        -- order themselves already knows.
        PERFORM public.declutter_notify(r.buyer_id, 'info', 'Your custom order price is still open',
          format('%s''s price is still open. Pick another day in Shops > Orders.', v_name),
          '/shops/orders', v_owner);
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_custom_request_reopen() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_shop_orders_custom_request_reopen ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_custom_request_reopen AFTER UPDATE OF status ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_reopen();

CREATE OR REPLACE FUNCTION public.shops_my_custom_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.created_at DESC)
      FROM (
        SELECT r.created_at, jsonb_build_object(
                 'id', r.id, 'shop_id', r.shop_id, 'shop_name', s.name,
                 'role', CASE WHEN r.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END,
                 'description', r.description, 'wanted_date', r.wanted_date, 'payment_plan', r.payment_plan,
                 -- A quote past its 7 days reads as expired here; shop_custom_request_sweep stores it and tells the buyer.
                 'status', CASE WHEN r.status = 'quoted' AND r.expires_at <= now() THEN 'expired' ELSE r.status END,
                 'quote_cents', r.quote_cents, 'quote_note', r.quote_note, 'ready_from', r.ready_from,
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at,
                 -- CHANGED (SHO-036 review): 'shop_closed' when the shop's close withdrew it.
                 'closed_reason', r.closed_reason,
                 -- SHO-343: the priced kind, so the order form says "Pickup only" for goods and not a service.
                 'subtype', r.subtype,
                 'kind', (SELECT st.kind FROM public.shop_item_subtypes st WHERE st.slug = r.subtype),
                 -- SHO-328, SHO-350 (20261221210901): where the work is done, and when a price came back.
                 'at_buyer', r.at_buyer, 'reopened_at', r.reopened_at,
                 -- NEW (SHO-334): the buyer's first name, for the shop's side only, under the shop chat's rule
                 -- (shops_talk_view: none across a block or a ban, declutter_names_hidden) and none for a deleted buyer.
                 'buyer_first_name', CASE WHEN r.buyer_id = v_uid OR public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL
                                          ELSE NULLIF(split_part((SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p
                                                                    WHERE p.user_id = r.buyer_id AND p.anonymized_at IS NULL), ' ', 1), '') END,
                 -- NEW (SHO-350): true when an order of this price closed without a charge and the price is good again.
                 'reopened', r.reopened_at IS NOT NULL AND r.status = 'quoted' AND r.expires_at > now()) AS j
          FROM public.shop_custom_requests r
          JOIN public.shops s ON s.id = r.shop_id
         WHERE (r.buyer_id = v_uid OR s.owner_id = v_uid)
           AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
         ORDER BY r.created_at DESC
         LIMIT 100) x), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_my_custom_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_custom_requests() TO authenticated, service_role;
