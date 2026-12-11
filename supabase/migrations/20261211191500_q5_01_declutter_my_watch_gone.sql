-- Q5-01 (DEC-020): saved items the member can no longer open, named. declutter_my_watch_gone() lists the caller's
-- hearts whose item RLS no longer shows them: its title and why ('sold' or 'gone'). The title stays null when the
-- seller is hidden or blocked either way, so a block never leaks a listing. Caller's own rows only.
CREATE OR REPLACE FUNCTION public.declutter_my_watch_gone()
RETURNS TABLE (item_id uuid, title text, reason text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT w.item_id,
         CASE WHEN i.id IS NULL OR i.seller_hidden
                OR i.seller_id = ANY (COALESCE((SELECT public.declutter_my_block_partners()), '{}'::uuid[]))
              THEN NULL ELSE i.title END,
         CASE WHEN i.status = 'sold' THEN 'sold' ELSE 'gone' END
    FROM public.declutter_watchlist w
    LEFT JOIN public.declutter_items i ON i.id = w.item_id
   WHERE w.user_id = (SELECT auth.uid())
     AND (SELECT auth.uid()) IS NOT NULL
     AND (i.id IS NULL
          OR i.seller_id <> (SELECT auth.uid())
             AND NOT (i.status IN ('live', 'reserved') AND NOT i.seller_hidden
                      AND NOT (i.seller_id = ANY (COALESCE((SELECT public.declutter_my_block_partners()), '{}'::uuid[]))))
             AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                              WHERE c.item_id = i.id AND c.buyer_id = (SELECT auth.uid()) AND c.status = 'paid'))
   ORDER BY w.created_at DESC;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_watch_gone() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_watch_gone() TO authenticated, service_role;
