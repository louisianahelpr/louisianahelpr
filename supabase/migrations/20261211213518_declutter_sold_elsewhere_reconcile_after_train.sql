-- Reconcile (land of train/ftux-1203 into main, 12-11): the train's 20261209210000_q4_53_declutter_offers_bundles_recheck.sql
-- restates declutter_mark_sold_elsewhere with an OLDER body (photos deleted, their paths returned) than main's newer
-- 20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql (owner 12-10: photos stay, so sold items show on
-- the profile). db-deploy's --include-all would apply q4_53 AFTER 20261210225145 on prod, so prod would lose the owner's
-- change while a fresh replay keeps it (scripts/check-out-of-order-restatements.mjs).
-- This file restates 20261210225145's definition verbatim, with the newest timestamp, so both prod and a replay end on
-- it. That body already carries q4_53's one change (close_reason = 'sold' on the offers it voids, guarded by the column).
-- MONEY: none. AUTHZ: grants restated as they were. REPLAY-SAFE: CREATE OR REPLACE; grants restated.

CREATE OR REPLACE FUNCTION public.declutter_mark_sold_elsewhere(p_item_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Not the selling gate on purpose (as declutter_withdraw_item): an under-18 or struck member may still
  -- close their own listing.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status = 'sold_elsewhere' THEN
    RETURN ARRAY[]::text[];
  END IF;
  -- Up, paused, waiting for review or off sale. Reserved / sold / completed are an in-app sale; a draft was
  -- never listed; rejected / removed are Louisiana Helpr's.
  IF v_item.status NOT IN ('pending_review', 'live', 'paused', 'ended') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  -- CHANGED (carried from the train's 20261209210000, DEC-085): the offers it closes say why (close_reason 'sold'),
  -- where that column exists; plpgsql plans only the branch it runs, so this is safe before the column does.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'declutter_offers' AND column_name = 'close_reason') THEN
    UPDATE public.declutter_offers SET close_reason = 'sold' WHERE item_id = p_item_id AND status = 'open';
  END IF;
  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item no longer available',
      format('"%s" sold elsewhere, so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  -- CHANGED (owner 12-10, "all my sold things should show on my profile"): the photos STAY, so the profile's Sold
  -- grid shows the item; no photo row is deleted (nothing is queued for declutter-photo-purge) and no path goes back
  -- to the app to delete. Saves still go: nobody can buy it here any more.
  DELETE FROM public.declutter_watchlist WHERE item_id = p_item_id;
  UPDATE public.declutter_items SET status = 'sold_elsewhere', updated_at = now() WHERE id = p_item_id;
  RETURN ARRAY[]::text[];
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_mark_sold_elsewhere(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_mark_sold_elsewhere(uuid) TO authenticated, service_role;
