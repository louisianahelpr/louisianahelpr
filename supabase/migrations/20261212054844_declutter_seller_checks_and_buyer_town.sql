-- Vinted vs Declutter part 2 (12-11), items 9 and 17 (owner 12-12 "Build all 17").
--
-- 9. declutter_seller_checks(p_seller_id): the checks a seller's account really has, as two booleans for the item
--    page's seller card ("Email checked", "Phone checked"). Email = profiles.email_verified; phone = a confirmed phone
--    on the sign-in record (auth.users.phone_confirmed_at). Never the ID check (owner: ID is only at offer/hire, never
--    in Declutter), never the email address or phone number, never a date. Signed-in members only, and only about a
--    member with a Declutter listing past draft; nothing when the caller and the seller have a block between them or
--    either is banned (declutter_names_hidden).
--
-- 17. declutter_order_buyer_town(p_order_id): the buyer's town for the top of a new order chat, to the order's SELLER
--    only, on a paid order that is not refunded (lead 12-12, review note 8): status 'paid' or 'handed_over', and no
--    declutter_refunds row for it other than a failed one (a refund after handover leaves the order handed_over, so
--    the refund row is the only sign), and no unfailed declutter_hand_refunds row (a refund made in Stripe by hand
--    can be recorded with no declutter_refunds row). The town is the part of the profile's place before the first comma, and only when it holds
--    no digit (a street number or zip is never shown). Never the address, zip, parish or coordinates. Nothing when a
--    block or ban stands between the two.
--
-- Replay-safe: CREATE OR REPLACE only. Proof: src/test/pglite/declutterSellerChecksBuyerTown.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_seller_checks(p_seller_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email boolean;
  v_phone boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_seller_id IS NULL OR public.declutter_names_hidden(v_uid, p_seller_id) THEN
    RETURN NULL;
  END IF;
  -- Review note (lh-authz-rls): answer only for a Declutter seller (a listing past draft), not for any member id.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.seller_id = p_seller_id AND i.status <> 'draft') THEN
    RETURN NULL;
  END IF;
  SELECT COALESCE(p.email_verified, false) INTO v_email FROM public.profiles p WHERE p.user_id = p_seller_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT u.phone_confirmed_at IS NOT NULL INTO v_phone FROM auth.users u WHERE u.id = p_seller_id;
  RETURN jsonb_build_object('email', v_email, 'phone', COALESCE(v_phone, false));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_seller_checks(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_checks(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_order_buyer_town(p_order_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_buyer uuid;
  v_seller uuid;
  v_paid timestamptz;
  v_status text;
  v_town text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT o.buyer_id, o.seller_id, o.paid_at, o.status INTO v_buyer, v_seller, v_paid, v_status
    FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF NOT FOUND OR v_seller IS DISTINCT FROM v_uid OR v_buyer IS NULL OR v_paid IS NULL
     OR v_status IS NULL OR v_status NOT IN ('paid', 'handed_over') THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_refunds r WHERE r.order_id = p_order_id AND r.status IS DISTINCT FROM 'failed')
     OR EXISTS (SELECT 1 FROM public.declutter_hand_refunds h WHERE h.order_id = p_order_id AND h.failed_at IS NULL) THEN
    RETURN NULL;
  END IF;
  IF public.declutter_names_hidden(v_uid, v_buyer) THEN
    RETURN NULL;
  END IF;
  SELECT NULLIF(btrim(split_part(p.location, ',', 1)), '') INTO v_town FROM public.profiles p WHERE p.user_id = v_buyer;
  IF v_town IS NULL OR v_town ~ '[0-9]' OR length(v_town) > 40 THEN
    RETURN NULL;
  END IF;
  RETURN v_town;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_buyer_town(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_buyer_town(uuid) TO authenticated, service_role;
