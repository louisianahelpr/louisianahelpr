-- Q4-79 DEC-311: a moving sale a guest can see.
-- "Share sale" shares the seller's profile (/u/<handle>); the people it is shared with on Facebook are mostly not
-- members, and the sale read (declutter_seller_moving_sale) is signed-in only, so they opened a profile with no sale.
-- New object only; nothing restated. declutter_public_moving_sale(p_handle) is anon-callable and gives only what the
-- banner shows: the move-out date, the sale's name and start, and the live or reserved items in it (title, price now,
-- town, category). Never an address, never the seller's id. It answers only while declutter is open to guests (the
-- declutter switch set to everyone, declutter_open_to_guests) AND declutter_moving_out is set to everyone, and
-- for a profile page that exists (public_profile_by_handle decides who has one, an old handle included).
-- Same rules as the signed-in read: not a hidden or out seller, not a test seller's listing, nothing once the
-- move-out date has passed.
CREATE OR REPLACE FUNCTION public.declutter_public_moving_sale(p_handle text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_page jsonb;
  v_seller uuid;
  v_date date;
  v_name text;
  v_start date;
  v_items jsonb;
BEGIN
  IF p_handle IS NULL OR btrim(p_handle) = '' THEN
    RETURN NULL;
  END IF;
  IF NOT public.declutter_open_to_guests()
     OR NOT EXISTS (SELECT 1 FROM public.feature_switches s
                     WHERE s.key = 'declutter_moving_out' AND s.audience = 'everyone') THEN
    RETURN NULL;
  END IF;
  v_page := public.public_profile_by_handle(p_handle);
  IF v_page IS NULL OR coalesce(v_page->>'handle', '') = '' THEN
    RETURN NULL;
  END IF;
  SELECT p.user_id INTO v_seller FROM public.profiles p WHERE p.handle = v_page->>'handle' LIMIT 1;
  IF v_seller IS NULL OR public.declutter_seller_out(v_seller) THEN
    RETURN NULL;
  END IF;
  SELECT max(p.move_out_on),
         (array_agg(p.sale_name ORDER BY p.updated_at DESC) FILTER (WHERE p.sale_name IS NOT NULL))[1],
         (array_agg(p.sale_starts_on ORDER BY p.updated_at DESC) FILTER (WHERE p.sale_starts_on IS NOT NULL))[1]
    INTO v_date, v_name, v_start
    FROM public.declutter_items i
    JOIN public.declutter_item_private p ON p.item_id = i.id
   WHERE i.seller_id = v_seller
     AND i.in_moving_sale
     AND i.status IN ('live', 'reserved')
     AND NOT i.seller_hidden
     AND i.is_seed IS NOT TRUE;
  IF v_date IS NULL OR v_date < v_today THEN
    RETURN NULL;
  END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'live_at' DESC), '[]'::jsonb) INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', i.id, 'status', i.status, 'title', i.title, 'current_price_cents', i.current_price_cents,
               'area_label', i.area_label, 'category', i.category, 'live_at', coalesce(i.live_at, i.created_at)) AS x
        FROM public.declutter_items i
       WHERE i.seller_id = v_seller
         AND i.in_moving_sale
         AND i.status IN ('live', 'reserved')
         AND NOT i.seller_hidden
         AND i.is_seed IS NOT TRUE
       ORDER BY coalesce(i.live_at, i.created_at) DESC
       LIMIT 101
    ) l;
  IF jsonb_array_length(v_items) = 0 THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'move_out_on', v_date,
    'sale_name', v_name,
    'sale_starts_on', CASE WHEN v_start <= v_date THEN v_start END,
    'items', v_items);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_public_moving_sale(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declutter_public_moving_sale(text) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.declutter_public_moving_sale(text) IS
  'Q4-79 DEC-311: the moving sale on /u/<handle> for a guest (anon included): move-out date, name, start and the live or '
  'reserved items. Only while declutter and declutter_moving_out are set to everyone. Never an address or the seller id.';
