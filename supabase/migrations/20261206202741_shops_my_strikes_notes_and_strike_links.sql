-- SHO-418 (fix queue 1203, Q2-05): a Shops strike says what it is for, and its notice opens the page that lists it.
--
--   shop_give_strike          VERBATIM from 20261203210504 plus: the notice names the reason in words (the same words
--                             ShopMyStrikes shows), and links a shop's strike to /shops/dashboard (where ShopMyStrikes
--                             is mounted) and a buyer's to /shops/orders (which now mounts it too).
--   shops_admin_give_strike   VERBATIM from 20261103052255 plus: the admin's required note is stored on the strike
--                             (shop_strikes.member_note), so the member reads why instead of only "Given by Louisiana
--                             Helpr support". The admin dialog says the member sees it.
--   shops_admin_remove_strike VERBATIM from 20261103050349 plus: the notice links the side's own strikes page.
--   shops_my_strikes          VERBATIM from 20261111011855 plus member_note in its result (a new OUT column, so it is
--                             dropped and created again; same grants).
--
-- shop_strikes stays service_role only (RLS on, no policy); shops_my_strikes is still the member's only read, of
-- their own rows. REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS; the CHECK is added only when missing; DROP FUNCTION IF
-- EXISTS before the one return-type change; CREATE OR REPLACE for the rest; grants restated.

ALTER TABLE public.shop_strikes ADD COLUMN IF NOT EXISTS member_note text;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shop_strikes_member_note_len') THEN
    ALTER TABLE public.shop_strikes ADD CONSTRAINT shop_strikes_member_note_len CHECK (member_note IS NULL OR char_length(member_note) <= 500);
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_reason text, p_order uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
  v_count integer;
  -- NEW (SHO-418): what the strike is for, in the words ShopMyStrikes shows (src/lib/shops/strikes.ts REASON_WORDS).
  v_why text := CASE p_reason
    WHEN 'buyer_cancelled_late' THEN 'you cancelled an order too late'
    WHEN 'buyer_no_show' THEN 'you didn''t pick up an order'
    WHEN 'shop_cancelled' THEN 'your shop cancelled an accepted order'
    WHEN 'no_ready_photo' THEN 'your shop didn''t send the ready photo in time'
    WHEN 'problem_shop_fault' THEN 'a problem with an order was your shop''s fault'
    WHEN 'admin_strike' THEN 'given by Louisiana Helpr support'
    ELSE 'a Shops order problem' END;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;
  -- NEW (SHO-455): one active strike per member per order, whatever the reason.
  IF p_order IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.shop_strikes k
     WHERE k.order_id = p_order AND k.user_id = p_user
       AND k.removed_at IS NULL AND k.expires_at > now()) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.shop_strikes (user_id, offender_side, reason, order_id, expires_at, is_seed)
  VALUES (p_user, p_side, p_reason, p_order, now() + interval '1 year',
          COALESCE((SELECT o.is_seed FROM public.shop_orders o WHERE o.id = p_order), false))
  ON CONFLICT (order_id, user_id, reason) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    v_count := public.shop_active_strike_count(p_user);
    -- S046 (Shops audit 11-12): never "4 of 3". Under the limit, the count toward it; at or past it, the count and that
    -- Shops opens again once enough of them end (ShopMyStrikes names the day).
    PERFORM public.declutter_notify(p_user, 'warning', 'Shops strike',
      CASE WHEN v_count < 3
        THEN format('You got a Shops strike (%s of 3): %s. It ends in a year. At 3, Shops closes for you until one ends.', v_count, v_why)
        ELSE format('You got a Shops strike: %s. You now have %s, so Shops is closed for you until you are back under 3. Each strike ends a year after it was given.', v_why, v_count)
      END
        || ' If this is wrong, contact Louisiana Helpr support.',
      -- CHANGED (SHO-418): the page that lists the strike. A shop's strikes show on its dashboard; a buyer's on My orders.
      CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END);
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) TO service_role;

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

DROP FUNCTION IF EXISTS public.shops_my_strikes();
CREATE OR REPLACE FUNCTION public.shops_my_strikes()
RETURNS TABLE (id uuid, offender_side text, reason text, given_at timestamptz, expires_at timestamptz, member_note text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, s.offender_side, s.reason, s.given_at, s.expires_at, s.member_note
      FROM public.shop_strikes s
     WHERE s.user_id = v_uid
       AND s.removed_at IS NULL
       AND s.expires_at > now()
     ORDER BY s.expires_at ASC, s.id ASC;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_strikes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_strikes() TO authenticated, service_role;
