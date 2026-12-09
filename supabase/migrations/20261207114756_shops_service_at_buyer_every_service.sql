-- Fix queue 12-03, packet Q1-24 (SHO-353, missing build): services done at the buyer's place never collected an address.
--
-- Only subtype fabric_cleaning could be done at the buyer's place (20261106164313): shops_set_item_at_buyer refused
-- every other subtype, the CHECK shop_order_lines_at_buyer_fabric forbade it on a line, the line snapshot froze it only
-- for fabric_cleaning, and shops_shop_items read it as false for anything else. So lawn care, pressure washing, pest
-- control, plumbing, a mobile mechanic, pet sitting or a DJ was ordered with no address: once the shop accepted it had
-- nowhere to go, and the buyer's card showed the shop's own address.
--
-- What changes (every service type may be done at the buyer's place; nothing else may):
--   1. The CHECK on shop_order_lines becomes shop_order_lines_at_buyer_service: (NOT at_buyer OR kind = 'service').
--      Every existing at_buyer line is a fabric_cleaning service line, so it already passes.
--   2. shop_order_line_snapshot_tax_kind RESTATED from its newest body (20261108182917), verbatim except the at_buyer
--      line: the line keeps its item's answer for ANY service line (never a custom line, which has no item).
--   3. shops_set_item_at_buyer RESTATED from 20261106164313, verbatim except the refusal: at_buyer_not_allowed now
--      means "not a service" instead of "not carpet or furniture cleaning".
--   4. shops_shop_items RESTATED from 20261106164313, verbatim except 'at_buyer' (any service, not only cleaning), so
--      the order sheet asks for the work address and refuses delivery for every at-home service.
-- Unchanged and already general: shop_order_lines_at_buyer_alone (an at-home line is ordered on its own),
-- shop_order_service_addresses and shops_order_service_address (the buyer reads it; the shop only once it accepted).
-- shop-checkout counts any at_buyer service line as at home and figures the tax at that address (untaxed service
-- types come to $0 there as anywhere).
--
-- MONEY: where the tax is figured for an at-home service (the buyer's address, as H8 (b) already did for cleaning);
-- no amount, fee or payout rule changes. AUTHZ: same signatures, same grants; the owner check is unchanged.
-- REPLAY-SAFE: DROP CONSTRAINT IF EXISTS (both names) then ADD; CREATE OR REPLACE; REVOKE/GRANT restated.
-- Proof: src/test/pglite/shopsServiceAtBuyerEveryService.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-24-at-buyer.test.tsx.

-- 1. Any service line may be at the buyer's place; nothing else.
-- DESTRUCTIVE-DDL-ACK: DROP CONSTRAINT public.shop_order_lines.shop_order_lines_at_buyer_fabric
-- ACK-REASON: the fabric-only CHECK is replaced two statements below by shop_order_lines_at_buyer_service, a strictly wider CHECK (any service line), so at-home services other than cleaning can be ordered.
-- ACK-DATA-LOSS: none; dropping a CHECK removes no rows or values, and every existing at_buyer line (all fabric_cleaning service lines) passes the new CHECK.
ALTER TABLE public.shop_order_lines DROP CONSTRAINT IF EXISTS shop_order_lines_at_buyer_fabric;
ALTER TABLE public.shop_order_lines DROP CONSTRAINT IF EXISTS shop_order_lines_at_buyer_service;
ALTER TABLE public.shop_order_lines ADD CONSTRAINT shop_order_lines_at_buyer_service
  CHECK (NOT at_buyer OR kind = 'service');

-- 2. RESTATED from 20261108182917 (verbatim except the at_buyer line).
CREATE OR REPLACE FUNCTION public.shop_order_line_snapshot_tax_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- CHANGED (digital): a download line keeps its type's answer too (the custom-request fallback finds none for it).
  NEW.tax_kind := CASE WHEN NEW.kind IN ('service', 'digital') THEN
    COALESCE(
      (SELECT st.tax_kind FROM public.shop_items i JOIN public.shop_item_subtypes st ON st.slug = i.subtype
        WHERE i.id = NEW.item_id),
      (SELECT st.tax_kind FROM public.shop_custom_requests cr JOIN public.shop_item_subtypes st ON st.slug = cr.subtype
        WHERE NEW.item_id IS NULL AND cr.id = NEW.custom_request_id)) END;
  -- CHANGED (SHO-353): done at the buyer's place, for any service line (was carpet or furniture cleaning only). A custom
  -- line has no item, so it is never at the buyer's place.
  NEW.at_buyer := COALESCE(NEW.kind = 'service' AND
    (SELECT i.at_buyer FROM public.shop_items i WHERE i.id = NEW.item_id), false);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_line_snapshot_tax_kind() FROM PUBLIC, anon, authenticated;

-- 3. RESTATED from 20261106164313 (verbatim except the refusal).
CREATE OR REPLACE FUNCTION public.shops_set_item_at_buyer(p_item_id uuid, p_at_buyer boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status NOT IN ('draft', 'pending_review', 'live') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (SHO-353): any service may be done at the buyer's place (was carpet or furniture cleaning only).
  IF p_at_buyer IS NULL OR (p_at_buyer AND v_item.kind IS DISTINCT FROM 'service') THEN
    RAISE EXCEPTION 'at_buyer_not_allowed' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shop_items SET at_buyer = p_at_buyer, updated_at = now() WHERE id = p_item_id;
  RETURN p_at_buyer;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_item_at_buyer(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_item_at_buyer(uuid, boolean) TO authenticated, service_role;

-- 4. RESTATED from 20261106164313 (verbatim except 'at_buyer').
CREATE OR REPLACE FUNCTION public.shops_shop_items(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_mine boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_mine := EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id,
             'kind', i.kind,
             'subtype', i.subtype,
             'status', CASE WHEN v_mine THEN i.status ELSE 'live' END,
             'title', i.title,
             'description', i.description,
             'price_cents', i.price_cents,
             'lead_time_days', i.lead_time_days,
             'stock_count', i.stock_count,
             'home_kitchen', i.kind = 'home_food',
             -- CHANGED (SHO-353): done at the buyer's place, for any service (was carpet or furniture cleaning only).
             'at_buyer', i.at_buyer AND i.kind = 'service',
             'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'storage_path', ph.storage_path, 'position', ph.position)
                                          ORDER BY ph.position)
                                   FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
           ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
      FROM public.shop_items i
     WHERE i.shop_id = p_shop_id
       AND (CASE WHEN v_mine THEN i.status <> 'withdrawn'
                 -- D12: a shop that turned selling off shows visitors no items.
                 ELSE i.status = 'live' AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.offers_selling) END)), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_items(uuid) TO authenticated, service_role;
