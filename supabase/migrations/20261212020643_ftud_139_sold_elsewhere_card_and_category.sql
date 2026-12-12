-- FTUD-139 (Declutter first-time-user audit 12-11): an old link to an item the seller sold somewhere else
-- (status 'sold_elsewhere', 40 of the 64 ended items) showed only "No longer available" and a row of random new
-- items, because declutter_item_sold_visible (20261211190300) answered true for 'sold' and 'completed' only, so the
-- greyed Sold card never drew. It now answers 'sold_elsewhere' too: the item did sell, and the card shows only the
-- title and cover, as for any sold item. Every other rule (never reported, seller not out, not blocked with the
-- caller, no test item while seeds are hidden, Declutter on) is unchanged.
--
-- declutter_sold_item_card also returns the item's category key, so the page can show "Similar items" from the same
-- category and a "See more <category>" button instead of random new items. A category is a fixed key the item page
-- already shows a guest for a live item; no seller, price, town or path is added.
--
-- REPLAY-SAFETY: CREATE OR REPLACE throughout; every table and helper read exists from earlier migrations
-- (20261028192719 sold_elsewhere, 20261109194234 the card, 20261211190300 the blocked rule).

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
       SELECT i.status IN ('sold', 'completed', 'sold_elsewhere')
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
  'F061 + Q5-05 + FTUD-139: may a sold item''s page show what it was? Status sold, completed or sold_elsewhere only, '
  'never reported, seller not out, not blocked with the signed-in caller, no test item while seeds are hidden, '
  'Declutter not switched off. Internal; read by declutter_sold_item_card and the photo path.';

CREATE OR REPLACE FUNCTION public.declutter_sold_item_card(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_title text;
  v_category text;
BEGIN
  IF p_item_id IS NULL OR NOT public.declutter_item_sold_visible(p_item_id) THEN
    RETURN NULL;
  END IF;
  SELECT i.title, i.category INTO v_title, v_category FROM public.declutter_items i WHERE i.id = p_item_id;
  RETURN jsonb_build_object(
    'title', v_title,
    'category', v_category,
    'photo_id', (SELECT ph.id FROM public.declutter_item_photos ph
                  WHERE ph.item_id = p_item_id ORDER BY ph.position, ph.id LIMIT 1));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_sold_item_card(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declutter_sold_item_card(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.declutter_sold_item_card(uuid) IS
  'F061 + FTUD-139: a SOLD Declutter item''s title, category key and cover photo id, for its page''s greyed "Sold" '
  'card and its Similar items row (anon included). NULL for every other item (withdrawn, removed, rejected, hidden, '
  'test, switched off, blocked, no such id).';
