-- DEC-311 (Declutter deep audit 12-03): "Share sale" shares the seller's profile, but a guest who opens it saw no sale
-- (PublicProfileMovingSale drew nothing signed out; declutter_seller_moving_sale raises not_authenticated for anon).
-- The people a seller shares a moving sale with on Facebook are mostly not members yet.
--
-- declutter_public_moving_sale(p_handle): for a GUEST, the sale on that member's public page: the sale's name and start
-- (the same values declutter_seller_moving_sale gives members), and its live or reserved items
-- (id, title, price, status, cover photo path), newest first, at most 48. Never an address. Answers NULL unless
-- Declutter and moving-out mode are open to everyone, the handle has a public page, the seller is not hidden or out,
-- and the move-out date has not passed. Test (is_seed) items never show to guests. A member gets NULL here and reads
-- the member banner (declutter_seller_moving_sale), which knows blocks and follows.
--
-- Never the move-out date (lead 12-13, review of PR #5289): to a stranger it says the day the house will be empty. It
-- still ends the sale (NULL once it has passed) and caps the start, but it is not in the answer.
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
  IF (SELECT auth.uid()) IS NOT NULL OR p_handle IS NULL OR length(p_handle) > 64
     OR NOT public.declutter_open_to_guests()
     OR NOT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter_moving_out' AND s.audience = 'everyone') THEN
    RETURN NULL;
  END IF;
  -- The page's own rules decide who has one; its handle is the CURRENT one (an old handle moves).
  v_page := public.public_profile_by_handle(p_handle);
  IF v_page IS NULL OR coalesce(v_page ->> 'handle', '') = '' THEN
    RETURN NULL;
  END IF;
  SELECT p.user_id INTO v_seller FROM public.profiles p WHERE p.handle = v_page ->> 'handle' LIMIT 1;
  IF v_seller IS NULL OR public.declutter_seller_hidden(v_seller) OR public.declutter_seller_out(v_seller) THEN
    RETURN NULL;
  END IF;

  SELECT max(pv.move_out_on),
         (array_agg(pv.sale_name ORDER BY pv.updated_at DESC) FILTER (WHERE pv.sale_name IS NOT NULL))[1],
         (array_agg(pv.sale_starts_on ORDER BY pv.updated_at DESC) FILTER (WHERE pv.sale_starts_on IS NOT NULL))[1]
    INTO v_date, v_name, v_start
    FROM public.declutter_items i
    JOIN public.declutter_item_private pv ON pv.item_id = i.id
   WHERE i.seller_id = v_seller
     AND i.in_moving_sale
     AND i.status IN ('live', 'reserved')
     AND NOT i.seller_hidden
     AND NOT i.is_seed;
  IF v_date IS NULL OR v_date < v_today THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'title', x.title, 'current_price_cents', x.current_price_cents, 'status', x.status,
           'category', x.category, 'photo_path', x.photo_path) ORDER BY x.live_at DESC NULLS LAST, x.id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT i.id, i.title, i.current_price_cents, i.status, i.category, i.live_at,
             (SELECT ph.storage_path FROM public.declutter_item_photos ph WHERE ph.item_id = i.id ORDER BY ph.position LIMIT 1) AS photo_path
        FROM public.declutter_items i
       WHERE i.seller_id = v_seller
         AND i.in_moving_sale
         AND i.status IN ('live', 'reserved')
         AND NOT i.seller_hidden
         AND NOT i.is_seed
       ORDER BY i.live_at DESC NULLS LAST, i.id
       LIMIT 48
    ) x;

  RETURN jsonb_build_object(
    'sale_name', v_name,
    -- A start after a moved move-out date is not shown (as declutter_seller_moving_sale).
    'sale_starts_on', CASE WHEN v_start <= v_date THEN v_start END,
    'items', v_items);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_public_moving_sale(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_public_moving_sale(text) TO anon, service_role;
