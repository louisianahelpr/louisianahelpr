-- Fix queue 12-03, packet Q4-18, finding DEC-172 (Declutter: a paid order's card after a block or a ban).
--
-- What was wrong: the order card and its handover sheets ("Did Ann take it?", "Ann hasn't posted the porch photo yet",
-- the no-show sheet) read the other person's name through get_safe_profiles (useOrderOtherPerson -> fetchSellerCard).
-- get_safe_profiles has no user_blocks check, so after either side blocked the other, or one of them was banned, the
-- card still named them. That goes against 20261112010100's rule: once either side blocks or is banned, a Declutter
-- card no longer names the other member.
--
-- What this does: NEW public.declutter_order_other_first_name(p_order_id) -> text, for the order's two parties only.
-- It returns the other party's first name (the first word of member_display_name, the masked "First L." every member
-- read uses), or NULL when declutter_names_hidden(caller, other) is true (a block either way, or an active ban on
-- either), when the other account is gone, or when the caller is not a party (never "exists but not yours"). The app
-- (useOrderOtherPerson) then says "the seller" / "the buyer" and shows no name or photo.
-- Not behind the declutter switch on purpose: a paid order's card must keep working with Declutter paused, and the
-- read only ever narrows what the old get_safe_profiles read showed.
-- Grants: authenticated and service_role, never anon (revoked by role name). SECURITY DEFINER because it calls
-- declutter_names_hidden (service_role only) and reads profiles; read only, STABLE.
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/declutterOrderOtherFirstName.pglite.mjs (3x replay).
-- Guard: src/test/fixQueue1203/q4-18.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_order_other_first_name(p_order_id uuid)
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
  v_other uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT o.buyer_id, o.seller_id INTO v_buyer, v_seller FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF NOT FOUND OR (v_buyer IS DISTINCT FROM v_uid AND v_seller IS DISTINCT FROM v_uid) THEN
    RETURN NULL;
  END IF;
  v_other := CASE WHEN v_buyer = v_uid THEN v_seller ELSE v_buyer END;
  IF v_other IS NULL OR public.declutter_names_hidden(v_uid, v_other) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT NULLIF(split_part(btrim(public.member_display_name(p.full_name, NULL)), ' ', 1), '')
            FROM public.profiles p WHERE p.user_id = v_other);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_other_first_name(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_other_first_name(uuid) TO authenticated, service_role;
