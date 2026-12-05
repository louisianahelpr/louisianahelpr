-- THE SELLER SEES THE LISTING A HELPR WROTE BEFORE SHE APPROVES IT (fix queue 12-03, DEC-522; DEC-519's thumbnail).
--
-- What was broken: declutter_listed_for_me (newest definition
-- 20261112052501_names_hidden_wanted_listed_shop_talk.sql) returned only the item id, job id, title, price, lowest
-- price, the Helpr's first name and when it was sent. ListedForYouCard drew a title and a price, then Approve, which
-- puts the listing on sale under the seller's name. She never saw the photos, the description, the condition or the
-- town the Helpr typed, and "Lowest $25" was never explained.
--
-- The fix: the same function, the same rows and the same name rule (the Helpr's first word only, '' across a block
-- or a ban), plus what the card needs to show the listing: description, category, condition_stars, delivery_size,
-- area_label, the cover photo's storage path, the photo count, and drops_on (the price drops each evening: the price
-- drop sweep's own conditions, declutter_price_drop_sweep 20261120014036: offers mode, a drop step above 0, a lowest
-- price under the price, drops not stopped). The seller already reads her own item and its photos through RLS
-- (items policy seller branch, 20261102022901), so the card's "See it like a buyer" link opens the real page.
--
-- Replay-safe: the return shape changes, so DROP FUNCTION IF EXISTS then CREATE. Nothing else calls it (grep of
-- supabase/migrations: only its own definitions). Grants restated as 20261112052501 left them.

DROP FUNCTION IF EXISTS public.declutter_listed_for_me();
CREATE FUNCTION public.declutter_listed_for_me()
RETURNS TABLE (item_id uuid, job_id uuid, title text, price_cents integer, floor_price_cents integer,
               helpr_first_name text, sent_at timestamptz,
               description text, category text, condition_stars integer, delivery_size text, area_label text,
               cover_path text, photo_count integer, drops_on boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM public.require_feature('declutter');
  RETURN QUERY
    SELECT l.item_id, l.job_id, i.title, i.price_cents, pv.floor_price_cents,
           -- CHANGED 20261112052501: '' across a block or a ban (either side); ListedForYouCard then says "Your Helpr".
           CASE WHEN public.declutter_names_hidden(l.seller_id, l.helpr_id) THEN ''
                ELSE split_part(COALESCE(p.full_name, ''), ' ', 1) END, l.sent_at,
           -- ADDED (DEC-522): what the seller needs to see before her OK.
           i.description, i.category, i.condition_stars::integer, i.delivery_size, i.area_label,
           ph.cover_path, COALESCE(ph.n, 0)::integer,
           (i.sale_mode = 'offers' AND i.drop_pct > 0
            AND pv.floor_price_cents IS NOT NULL AND pv.floor_price_cents < i.price_cents AND NOT COALESCE(i.drops_stopped, false))
      FROM public.declutter_listed_for_seller l
      JOIN public.declutter_items i ON i.id = l.item_id
      -- The lowest price the Helpr set, so the seller sees it before approving (lh-authz-rls review, 11-01).
      LEFT JOIN public.declutter_item_private pv ON pv.item_id = l.item_id
      LEFT JOIN public.profiles p ON p.user_id = l.helpr_id
      LEFT JOIN LATERAL (
        SELECT (array_agg(f.storage_path ORDER BY f.position, f.created_at))[1] AS cover_path, count(*) AS n
          FROM public.declutter_item_photos f WHERE f.item_id = l.item_id) ph ON true
     WHERE l.seller_id = (SELECT auth.uid()) AND i.seller_id = (SELECT auth.uid())
       AND i.status = 'pending_seller_approval'
     ORDER BY l.sent_at, l.created_at;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_listed_for_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_listed_for_me() TO authenticated, service_role;
