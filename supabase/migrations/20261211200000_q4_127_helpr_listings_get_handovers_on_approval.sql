-- Q4-127 / DEC-525: a listing a Helpr wrote went live with handovers NULL, and checkout reads NULL as "every way"
-- (home pickup, Helpr delivery, seller delivery) on an item the seller never set up. On approval the listing now takes
-- the seller's saved ways (declutter_seller_defaults.handovers), else porch pickup (the app's own default), through the
-- normal declutter_set_handovers path before declutter_publish_item. A free listing is porch only. No new NULL-handover
-- listing goes live. Restates 20261101034159's declutter_approve_listed_for_me (same signature, same grants).
CREATE OR REPLACE FUNCTION public.declutter_approve_listed_for_me(
  p_item_ids uuid[],
  p_bought_for_personal_use boolean,
  p_not_in_the_business boolean,
  p_not_a_frequent_seller boolean,
  p_keeps_item_until_handover boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_id uuid;
  v_status text;
  v_ways text[];
  v_out jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 OR cardinality(p_item_ids) > 100 THEN
    RAISE EXCEPTION 'invalid_items' USING ERRCODE = '22023';
  END IF;
  FOREACH v_id IN ARRAY p_item_ids LOOP
    IF NOT EXISTS (SELECT 1 FROM public.declutter_items i JOIN public.declutter_listed_for_seller l ON l.item_id = i.id
                    WHERE i.id = v_id AND i.seller_id = v_uid AND l.seller_id = v_uid
                      AND i.status = 'pending_seller_approval') THEN
      v_out := v_out || jsonb_build_object('item_id', v_id, 'error', 'item_not_found');
      CONTINUE;
    END IF;
    BEGIN
      UPDATE public.declutter_items SET status = 'draft' WHERE id = v_id AND status = 'pending_seller_approval';
      -- DEC-525: the ways buyers can get it, never left NULL (NULL means "every way" at checkout).
      IF (SELECT i.handovers FROM public.declutter_items i WHERE i.id = v_id) IS NULL THEN
        IF (SELECT i.price_cents FROM public.declutter_items i WHERE i.id = v_id) = 0 THEN
          v_ways := ARRAY['porch']::text[];
        ELSE
          v_ways := COALESCE((SELECT d.handovers FROM public.declutter_seller_defaults d WHERE d.member_id = v_uid),
                             ARRAY['porch']::text[]);
        END IF;
        PERFORM public.declutter_set_handovers(v_id, v_ways);
      END IF;
      PERFORM public.declutter_attest_item(v_id, p_bought_for_personal_use, p_not_in_the_business,
                                           p_not_a_frequent_seller, p_keeps_item_until_handover);
      v_status := public.declutter_publish_item(v_id);
      UPDATE public.declutter_listed_for_seller SET decided_at = now() WHERE item_id = v_id;
      v_out := v_out || jsonb_build_object('item_id', v_id, 'status', v_status);
    EXCEPTION WHEN OTHERS THEN
      -- The sub-block rolls back: the listing stays waiting for approval.
      v_out := v_out || jsonb_build_object('item_id', v_id, 'error', SQLERRM);
    END;
  END LOOP;
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_approve_listed_for_me(uuid[], boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_approve_listed_for_me(uuid[], boolean, boolean, boolean, boolean) TO authenticated, service_role;

-- DEC-278: the manager's payout list can say a failed payout has stopped (12 tries, none after), so it reads attempts.
GRANT SELECT (attempts) ON TABLE public.declutter_manager_payouts TO authenticated;
