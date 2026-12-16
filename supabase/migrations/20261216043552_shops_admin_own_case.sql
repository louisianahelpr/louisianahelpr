-- SHOPS ADMIN: NO ADMIN DECIDES THEIR OWN CASE (deep audit Shops 12-03: SHO-421).
--
-- What was broken: shops_admin_give_strike, shops_admin_remove_strike,
-- shops_admin_pay_shop and shops_admin_refund_order checked only
-- has_role(admin). An admin could remove their own Shops strikes (escaping the
-- 3-strike pause), strike the buyer of their own shop, pay their own shop on a
-- problem order, or refund an order they are part of. Every other Shops admin
-- action already refuses the admin's own case (own_item, own_review, own_shop).
-- The fix: each of the four refuses 'own_case' (42501) when the caller is the
-- order's buyer or seller (give, pay, refund) or the strike's member (remove),
-- right after the admin check and before anything is read for writing.
--
-- Bodies: each restated VERBATIM from its newest CREATE (give/remove
-- 20261206202741, pay 20261019071055, refund 20261109224952); the only change
-- in each is the block marked NEW (SHO-421). No money step changes. Same
-- signatures; grants restated. Replay-safe: CREATE OR REPLACE only.

-- RESTATED from 20261206202741_shops_my_strikes_notes_and_strike_links.sql (newest CREATE).
CREATE OR REPLACE FUNCTION public.shops_admin_give_strike(p_order_id uuid, p_side text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  o public.shop_orders;
  v_user uuid;
  v_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never on an order the admin is part of.
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF p_side IS NULL OR p_side NOT IN ('buyer', 'shop') THEN
    RAISE EXCEPTION 'invalid_side' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_user := CASE WHEN p_side = 'buyer' THEN o.buyer_id ELSE o.seller_id END;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'member_gone' USING ERRCODE = '55000';
  END IF;
  v_id := public.shop_give_strike(v_user, p_side, 'admin_strike', o.id);
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'strike_exists' USING ERRCODE = '23505', HINT = 'That side already has an admin strike for this order.';
  END IF;
  -- NEW (SHO-418): the admin's note is the reason the member reads on the strike (shops_my_strikes.member_note).
  UPDATE public.shop_strikes SET member_note = v_note WHERE id = v_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_give_strike', 'shop_strike', v_id::text,
          jsonb_build_object('order_id', o.id, 'side', p_side, 'user_id', v_user, 'note', v_note));
  RETURN jsonb_build_object('result', 'given', 'strike_id', v_id, 'active', public.shop_active_strike_count(v_user));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_give_strike(p_order_id uuid, p_side text, p_note text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_give_strike(p_order_id uuid, p_side text, p_note text) TO authenticated, service_role;

-- RESTATED from 20261206202741_shops_my_strikes_notes_and_strike_links.sql (newest CREATE).
CREATE OR REPLACE FUNCTION public.shops_admin_remove_strike(p_strike_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  s public.shop_strikes;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never the admin's own strike.
  IF EXISTS (SELECT 1 FROM public.shop_strikes x WHERE x.id = p_strike_id AND x.user_id = v_uid) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  UPDATE public.shop_strikes SET removed_at = now(), removed_by = v_uid, removed_note = v_note
   WHERE id = p_strike_id AND removed_at IS NULL
  RETURNING * INTO s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'strike_not_found' USING ERRCODE = 'PT404';
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_remove_strike', 'shop_strike', s.id::text, jsonb_build_object('user_id', s.user_id, 'note', v_note));
  PERFORM public.declutter_notify(s.user_id, 'info', 'Shops strike removed',
    'Louisiana Helpr removed one of your Shops strikes.',
    -- CHANGED (SHO-418): the page that lists that side's strikes.
    CASE WHEN s.offender_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END);
  RETURN jsonb_build_object('result', 'removed', 'strike_id', s.id, 'active', public.shop_active_strike_count(s.user_id));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_remove_strike(p_strike_id uuid, p_note text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_remove_strike(p_strike_id uuid, p_note text) TO authenticated, service_role;

-- RESTATED from 20261019071055_shops_refunds_cancels_strikes.sql (newest CREATE).
CREATE OR REPLACE FUNCTION public.shops_admin_pay_shop(p_order_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_note text := btrim(COALESCE(p_note, ''));
  v_out jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never on an order the admin is part of.
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  o := public.shop_lock_open_charged_order(p_order_id, true);
  v_out := public.shop_complete_handover(o.id, 'admin');
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_pay_shop', 'shop_order', o.id::text, jsonb_build_object('note', v_note));
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_pay_shop(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_pay_shop(uuid, text) TO authenticated, service_role;

-- RESTATED from 20261109224952_notices_card_fee_and_our_team.sql (newest CREATE).
CREATE OR REPLACE FUNCTION public.shops_admin_refund_order(p_order_id uuid, p_reason text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_note text := btrim(COALESCE(p_note, ''));
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never on an order the admin is part of.
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('problem_shop_fault', 'problem_no_fault', 'problem_our_mistake', 'shop_removed') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  o := public.shop_lock_open_charged_order(p_order_id, true);
  UPDATE public.shop_orders SET status = 'refunded', close_reason = 'admin_refunded', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, p_reason, v_note);
  IF p_reason = 'problem_shop_fault' THEN
    PERFORM public.shop_give_strike(o.seller_id, 'shop', 'problem_shop_fault', o.id);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_refund_order', 'shop_order', o.id::text,
          jsonb_build_object('reason', p_reason, 'note', v_note, 'refund_cents', r.refund_cents, 'refund_id', r.id));
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
    format('Louisiana Helpr refunded your order for %s: $%s is on its way back to your card%s. Card refunds usually show up in 5 to 10 business days.',
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00'),
           CASE WHEN r.kept_cents > 0 THEN ', less the card cost' || CASE WHEN r.tax_kept_cents > 0 THEN ' and the sales tax on it' ELSE '' END ELSE '' END),
    '/shops/orders', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
    format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out.', to_char(o.ready_date, 'FMMonth FMDD'))
      || CASE WHEN r.fee_policy = 'full_shop_pays_fee'
              THEN format(' The $%s card cost comes out of your next payout.', to_char(r.card_fee_cents / 100.0, 'FM999990.00')) ELSE '' END
      || CASE WHEN p_reason = 'problem_shop_fault' THEN ' It counts as a Shops strike.' ELSE '' END,
    '/shops/dashboard', o.buyer_id);
  RETURN jsonb_build_object('result', 'refunded', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$function$;

REVOKE ALL ON FUNCTION public.shops_admin_refund_order(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_order(uuid, text, text) TO authenticated, service_role;
