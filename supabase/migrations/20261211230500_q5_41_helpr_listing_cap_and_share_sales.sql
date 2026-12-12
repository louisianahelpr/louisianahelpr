-- Q5-41 (fix queue 12-03):
--   DEC-554: declutter_helpr_create_listing (restated from 20261101034159, the newest) stops a hired Helpr from burying
--     the seller in drafts: at most 100 waiting (draft or sent for approval) per job and 30 new per hour per Helpr.
--   DEC-557: declutter_manager_share_sales(order_ids) gives the two parties to a manager share the sale's items total
--     and first item title, so the manager's share rows can say which sale each one is.
-- Replay-safe: CREATE OR REPLACE; grants restated.

CREATE OR REPLACE FUNCTION public.declutter_helpr_create_listing(
  p_job_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_condition_stars integer,
  p_delivery_size text,
  p_price_cents integer,
  p_floor_price_cents integer,
  p_area_label text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_job record;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_seller := public.declutter_list_for_seller_job(p_job_id);
  -- DEC-554: a hired Helpr can't bury the seller in drafts. 100 waiting (draft or sent, not yet decided) per job,
  -- and 30 new ones an hour across all their jobs.
  IF (SELECT count(*) FROM public.declutter_listed_for_seller l
        JOIN public.declutter_items i ON i.id = l.item_id
       WHERE l.job_id = p_job_id AND i.status IN ('draft', 'pending_seller_approval')) >= 100 THEN
    RAISE EXCEPTION 'too_many_listings' USING ERRCODE = '22023', HINT = 'This job already has 100 listings waiting.';
  END IF;
  IF (SELECT count(*) FROM public.declutter_listed_for_seller l
       WHERE l.helpr_id = v_uid AND l.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'listing_rate_limited' USING ERRCODE = '22023', HINT = 'That is a lot of listings in an hour. Try again later.';
  END IF;
  SELECT location, latitude, longitude INTO v_job FROM public.jobs WHERE id = p_job_id FOR SHARE;

  IF p_price_cents = 0 THEN
    IF COALESCE(p_floor_price_cents, 0) <> 0 THEN
      RAISE EXCEPTION 'invalid_floor_price' USING ERRCODE = '22023', HINT = 'A free item has no lowest price.';
    END IF;
    p_floor_price_cents := 0;
  ELSIF p_price_cents IS NULL OR p_floor_price_cents IS NULL
     OR p_floor_price_cents < 100 OR p_floor_price_cents > p_price_cents THEN
    RAISE EXCEPTION 'invalid_floor_price'
      USING ERRCODE = '22023', HINT = 'The lowest price must be at least $1 and no more than the price.';
  END IF;
  IF v_job.latitude IS NULL OR v_job.longitude IS NULL THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023';
  END IF;
  IF public.declutter_area_label_problem(p_area_label, v_job.location) IS NOT NULL THEN
    RAISE EXCEPTION 'area_looks_like_address'
      USING ERRCODE = '22023', HINT = 'Use the neighborhood or town, not a street address.';
  END IF;

  INSERT INTO public.declutter_items (
    seller_id, sale_mode, status, title, description, category, condition_stars,
    delivery_size, price_cents, current_price_cents, area_label, area_lat, area_lng)
  VALUES (
    v_seller, 'offers', 'draft', btrim(p_title), COALESCE(btrim(p_description), ''), p_category,
    p_condition_stars, p_delivery_size, p_price_cents, p_price_cents, btrim(p_area_label),
    round(v_job.latitude::numeric, 2), round(v_job.longitude::numeric, 2))
  RETURNING id INTO v_id;
  INSERT INTO public.declutter_item_private (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng)
  VALUES (v_id, v_seller, p_floor_price_cents, btrim(COALESCE(v_job.location, '')), v_job.latitude, v_job.longitude);
  INSERT INTO public.declutter_listed_for_seller (item_id, job_id, helpr_id, seller_id)
  VALUES (v_id, p_job_id, v_uid, v_seller);
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_helpr_create_listing(uuid, text, text, text, integer, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_helpr_create_listing(uuid, text, text, text, integer, text, integer, integer, text) TO authenticated, service_role;

-- DEC-557: what each of the caller's manager shares was a share of. Only the seller or the manager on the share row.
CREATE OR REPLACE FUNCTION public.declutter_manager_share_sales(p_order_ids uuid[])
RETURNS TABLE (order_id uuid, items_cents integer, item_count integer, first_title text)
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
  IF p_order_ids IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT o.id, o.items_cents, count(i.id)::integer,
         (array_agg(i.title ORDER BY ci.created_at, i.id) FILTER (WHERE i.id IS NOT NULL))[1]
    FROM public.declutter_order_manager_shares s
    JOIN public.declutter_orders o ON o.id = s.order_id
    LEFT JOIN public.declutter_cart_items ci ON ci.order_id = o.id
    LEFT JOIN public.declutter_items i ON i.id = ci.item_id
   WHERE s.order_id = ANY (p_order_ids) AND (s.seller_id = v_uid OR s.manager_id = v_uid)
   GROUP BY o.id, o.items_cents;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_manager_share_sales(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_manager_share_sales(uuid[]) TO authenticated, service_role;
