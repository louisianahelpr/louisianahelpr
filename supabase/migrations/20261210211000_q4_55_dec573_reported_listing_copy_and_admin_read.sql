-- Fix queue 1203, packet Q4-55, DEC-573 (Declutter deep audit 12-03): an admin judged a reported listing blind.
--   1. A listing report kept no copy: report_message_party_and_copy has no declutter_item branch and sets
--      reported_content NULL, so once the seller edits or hides the listing the evidence is gone. A new BEFORE INSERT
--      trigger, trg_reports_declutter_item_copy, keeps the title, price, words and photo paths as they read when it
--      was reported. Postgres fires BEFORE triggers of one table in name order, and "trg_reports_declutter_item_copy"
--      sorts after "trg_report_message_party_and_copy" (s > _), so it runs after that one cleared the copy. It refuses
--      a listing the reporter can't be shown (the rule of that function's question branch, from the items read policy:
--      the seller's own, a live or reserved one not hidden, a test listing only where test listings show, or one they
--      bought) and the seller's own listing, as the shop_item branch does.
--   2. "View Listing" read the items table, whose read policy has no admin branch, so a paused, held, hidden or
--      taken-down listing read as not found. declutter_admin_item(p_item_id) is an admin-only read of one listing, its
--      photos and the review note, whatever its status.
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.

CREATE OR REPLACE FUNCTION public.report_declutter_item_copy()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  it public.declutter_items%ROWTYPE;
  v_paths text;
BEGIN
  IF NEW.reported_type IS DISTINCT FROM 'declutter_item' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO it FROM public.declutter_items WHERE id = NEW.reported_id;
  IF it.id IS NULL
     OR (NOT public.is_server_context()
         AND NOT (it.seller_id = NEW.reporter_id
                  OR (it.status IN ('live', 'reserved') AND NOT it.seller_hidden
                      AND (NOT it.is_seed OR NOT (SELECT public.seed_hidden_in_discovery())))
                  OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                              WHERE c.item_id = it.id AND c.buyer_id = NEW.reporter_id AND c.status = 'paid'))) THEN
    RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF NOT public.is_server_context() AND NEW.reporter_id IS NOT DISTINCT FROM it.seller_id THEN
    RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
  END IF;
  SELECT string_agg(p.storage_path, ', ' ORDER BY p.position, p.created_at) INTO v_paths
    FROM public.declutter_item_photos p WHERE p.item_id = it.id;
  NEW.reported_content := left(concat_ws(E'\n', 'Item: ' || it.title,
    'Price: $' || to_char(it.current_price_cents / 100.0, 'FM999990.00'),
    NULLIF(btrim(COALESCE(it.description, '')), ''),
    'Photos: ' || v_paths), 4000);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.report_declutter_item_copy() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reports_declutter_item_copy ON public.reports;
CREATE TRIGGER trg_reports_declutter_item_copy
  BEFORE INSERT ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public.report_declutter_item_copy();

CREATE OR REPLACE FUNCTION public.declutter_admin_item(p_item_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  it public.declutter_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO it FROM public.declutter_items WHERE id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN jsonb_build_object(
    'item_id', it.id, 'title', it.title, 'description', it.description, 'price_cents', it.current_price_cents,
    'status', it.status, 'seller_id', it.seller_id, 'seller_hidden', it.seller_hidden,
    'is_seed', COALESCE(it.is_seed, false), 'category', it.category, 'condition_stars', it.condition_stars,
    'review_note', (SELECT pr.review_note FROM public.declutter_item_private pr WHERE pr.item_id = it.id),
    'photo_paths', COALESCE((SELECT jsonb_agg(p.storage_path ORDER BY p.position, p.created_at)
                               FROM public.declutter_item_photos p WHERE p.item_id = it.id), '[]'::jsonb));
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_item(uuid) TO authenticated, service_role;
