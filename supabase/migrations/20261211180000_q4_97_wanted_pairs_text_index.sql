-- DEC-432: "Your Wanted posts" ran the full text match per listing, per open post (about 0.2 s each).
-- A stored search_tsv on each listing with a GIN index replaces to_tsvector() on every row, the post's tsquery is
-- built once per post (not once per listing row), and a latitude box on the listing's area narrows the scan before
-- the exact miles check. Same rules and same results as the 20261030221255 definition: only how the rows are found.
-- Replay-safe: IF NOT EXISTS / CREATE OR REPLACE.

ALTER TABLE public.declutter_items
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('english'::regconfig, coalesce(title, '') || ' ' || coalesce(description, ''))) STORED;

CREATE INDEX IF NOT EXISTS declutter_items_search_tsv_idx ON public.declutter_items USING gin (search_tsv);

CREATE OR REPLACE FUNCTION public.declutter_wanted_pairs(p_item uuid, p_wanted uuid, p_with_blocked boolean)
 RETURNS TABLE(wanted_id uuid, item_id uuid, miles double precision)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT w.id, i.id, public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng)
    FROM public.declutter_wanted w
    CROSS JOIN LATERAL (SELECT public.declutter_wanted_tsquery(w.what) AS tsq OFFSET 0) q
    JOIN public.declutter_items i
      ON public.declutter_wanted_category_near(i.category) && public.declutter_wanted_category_near(w.category)
     AND i.status = 'live'
     AND i.seller_id <> w.user_id
     AND i.is_seed = w.is_seed
     -- And by the LIVE profiles too (an account marked test after it posted
     -- or listed): the Q137 rule, applied before any alert or cap.
     AND COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = w.user_id), false)
       = COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = i.seller_id), false)
   WHERE (p_item IS NOT NULL OR p_wanted IS NOT NULL)
     AND (p_item IS NULL OR i.id = p_item)
     AND (p_wanted IS NULL OR w.id = p_wanted)
     AND w.status = 'open'
     AND w.expires_at > now()
     AND i.search_tsv @@ q.tsq
     AND i.area_lat BETWEEN w.area_lat - (w.radius_miles / 68.0) AND w.area_lat + (w.radius_miles / 68.0)
     AND public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles
     AND (p_with_blocked IS TRUE OR NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = i.seller_id AND b.blocked_id = w.user_id)
               OR (b.blocker_id = w.user_id AND b.blocked_id = i.seller_id)))
     AND NOT public.declutter_seller_out(i.seller_id)
     AND NOT public.declutter_member_out(w.user_id)
     AND NOT COALESCE(public.member_under_18(w.user_id), false)
     AND public.feature_enabled_for_user('declutter', w.user_id)
     AND public.feature_enabled_for_user('declutter_wanted', w.user_id)
   ORDER BY 3, 1, 2;
$function$;
