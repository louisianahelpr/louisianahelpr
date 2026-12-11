-- Q5-05 (fix queue 1203, Declutter item page).
--
-- DEC-070 / FTU-1081: the link card said "Pick it up nearby" on every item, even one the seller only delivers.
-- declutter_public_item_card (20261027194426) now also says whether the item can be picked up: true when the seller
-- ticked no ways (an older item, picked up at the porch or the door) or ticked porch or meetup. Nothing else of the
-- card changes (still title, price now, town, cover photo id; never the seller id, description, floor, address or path).
--
-- DEC-064: a member in a block with the seller still got a sold item's title and cover from declutter_sold_item_card,
-- because declutter_item_sold_visible (20261109194234) never asked about blocks, while the items policy
-- (20261102022901) hides a blocked partner's listings. It now answers false for a signed-in caller who is blocked
-- with the seller (either way round). A signed-out caller has no one to be blocked with, as before. The photo path
-- reads the same rule and is called by service_role (no caller), so it is unchanged.
--
-- REPLAY-SAFETY: CREATE OR REPLACE throughout; are_users_blocked exists from 20260418053532.

CREATE OR REPLACE FUNCTION public.declutter_public_item_card(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_i public.declutter_items%ROWTYPE;
BEGIN
  IF p_item_id IS NULL OR NOT public.declutter_item_link_visible(p_item_id) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_i FROM public.declutter_items WHERE id = p_item_id;
  RETURN jsonb_build_object(
    'title', v_i.title,
    'price_cents', v_i.current_price_cents,
    'area_label', v_i.area_label,
    'pickup', (v_i.handovers IS NULL OR v_i.handovers && ARRAY['porch','meetup']::text[]),
    'photo_id', (SELECT ph.id FROM public.declutter_item_photos ph
                  WHERE ph.item_id = v_i.id ORDER BY ph.position LIMIT 1));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_public_item_card(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declutter_public_item_card(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.declutter_public_item_card(uuid) IS
  'Q2426 + Q5-05: the link card for a shared Declutter item (anon included): title, price now, town, whether it can be '
  'picked up, cover photo id. Never the seller id, description, floor, pickup address or storage path. NULL for any '
  'item the card may not show.';

CREATE OR REPLACE FUNCTION public.declutter_item_sold_visible(p_item_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_item_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.feature_switches f
                  WHERE f.key = 'declutter' AND f.audience IN ('testers', 'everyone'))
     AND COALESCE((
       SELECT i.status IN ('sold', 'completed')
          AND NOT i.seller_hidden
          AND (NOT i.is_seed OR NOT public.seed_hidden_in_discovery())
          AND NOT EXISTS (SELECT 1 FROM public.reports r
                           WHERE r.reported_type = 'declutter_item' AND r.reported_id = i.id)
          AND ((SELECT auth.uid()) IS NULL OR NOT public.are_users_blocked(i.seller_id, (SELECT auth.uid())))
         FROM public.declutter_items i
        WHERE i.id = p_item_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_item_sold_visible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_item_sold_visible(uuid) TO service_role;
COMMENT ON FUNCTION public.declutter_item_sold_visible(uuid) IS
  'F061 + Q5-05: may a sold item''s page show what it was? Status sold or completed only, never reported, seller not '
  'out, not blocked with the signed-in caller, no test item while seeds are hidden, Declutter not switched off. '
  'Internal; read by declutter_sold_item_card and the photo path.';
