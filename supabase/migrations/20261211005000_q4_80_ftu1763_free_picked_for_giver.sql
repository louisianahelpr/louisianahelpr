-- Fix queue 1203 Q4-80, FTU-1763 (review): the giver's own free-item page after the pick, when no time was booked.
--
-- What was wrong: declutter_pick_free_request books the asked time at the pick when it can; when the asker gave no
-- time, or the time can't be used, it falls back to declutter_take_item: the item is 'reserved' and the picked person
-- gets an 'in_cart' line with 48 hours to choose a pickup. On that path there is no order, so the giver's page could
-- read no name (declutter_order_other_first_name needs an order) and said only "Your listing: Claimed".
--
-- What this does: NEW public.declutter_free_picked_for_item(p_item_id) -> TABLE(first_name text, choose_by timestamptz).
-- For the caller's OWN free item (current_price_cents = 0) while it is 'reserved', the one waiting line's person and
-- the line's checkout_by (when their 48 hours end). first_name is the first word of member_display_name (the masked
-- "First L." every member read uses), NULL when declutter_names_hidden(caller, them) is true (a block either way, or
-- an active ban on either) or the account is gone, as declutter_order_other_first_name does. No row for anyone else's
-- item, an item that is not reserved, a priced item, or no waiting line (never "exists but not yours").
-- Not behind the declutter switch, like declutter_order_other_first_name: it only reads the caller's own listing.
-- Grants: authenticated and service_role, never anon (revoked by role name). SECURITY DEFINER because it calls
-- declutter_names_hidden (service_role only) and reads profiles; read only, STABLE.
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/q4-80FreePickedForGiver.pglite.mjs (3x replay).
-- Guard: src/test/fixQueue1203/q4-80.picked.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_free_picked_for_item(p_item_id uuid)
RETURNS TABLE(first_name text, choose_by timestamptz)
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
  IF p_item_id IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT CASE WHEN public.declutter_names_hidden(v_uid, c.buyer_id) THEN NULL
                ELSE (SELECT NULLIF(split_part(btrim(public.member_display_name(p.full_name, NULL)), ' ', 1), '')
                        FROM public.profiles p WHERE p.user_id = c.buyer_id) END,
           c.checkout_by
      FROM public.declutter_items i
      JOIN public.declutter_cart_items c
        ON c.item_id = i.id AND c.seller_id = v_uid AND c.status = 'in_cart'
     WHERE i.id = p_item_id
       AND i.seller_id = v_uid
       AND i.status = 'reserved'
       AND i.current_price_cents = 0
     ORDER BY c.created_at DESC
     LIMIT 1;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_free_picked_for_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_free_picked_for_item(uuid) TO authenticated, service_role;
