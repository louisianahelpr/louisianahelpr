-- Fix queue 1203, packet Q1-05. DEC-517 (deep audit 12-03): "<Seller> asked you to manage their Declutter" linked to
-- '/declutter?tab=managing'. No such tab exists, so the app opened Browse and the invitee had nothing to accept. The
-- Accept / Decline card is on Selling. declutter_manager_offer is restated VERBATIM from its newest definition
-- (20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql) with only the link
-- changed (marked "CHANGED 20261203174219"), and notices already sent are pointed at Selling too. The app also reads an
-- old ?tab=managing as Selling (tabFromOldTabLink, src/lib/declutter/tabs.ts).
--
-- Replay-safe: CREATE OR REPLACE of the same signature (grants restated); the UPDATE is idempotent.
-- Proof: src/test/pglite/fixQueueQ105.pglite.mjs (applies this file 3x).

CREATE OR REPLACE FUNCTION public.declutter_manager_offer(
  p_manager uuid,
  p_share_type text,
  p_share_value integer,
  p_can_list boolean,
  p_can_prices boolean,
  p_can_offers boolean,
  p_can_messages boolean,
  p_can_pickups boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_id uuid;
  v_seller text;
  v_share text;
  v_parts text;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_manager');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_manager IS NULL OR p_manager = v_uid OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p_manager) THEN
    RAISE EXCEPTION 'manager_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF public.are_users_blocked(v_uid, p_manager) THEN
    RAISE EXCEPTION 'manager_blocked' USING ERRCODE = '42501';
  END IF;
  IF p_share_type NOT IN ('percent', 'flat') OR p_share_value IS NULL OR p_share_value < 0
     OR (p_share_type = 'percent' AND p_share_value > 100)
     OR (p_share_type = 'flat' AND p_share_value > 1000000) THEN
    RAISE EXCEPTION 'invalid_share' USING ERRCODE = '22023',
      HINT = 'Pick a percent from 0 to 100, or a dollar amount per sold item.';
  END IF;
  IF NOT (COALESCE(p_can_list, false) OR COALESCE(p_can_prices, false) OR COALESCE(p_can_offers, false)
          OR COALESCE(p_can_messages, false) OR COALESCE(p_can_pickups, false)) THEN
    RAISE EXCEPTION 'no_parts_chosen' USING ERRCODE = '22023', HINT = 'Choose at least one thing for them to handle.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_manager_grants WHERE seller_id = v_uid AND status IN ('offered', 'active')) THEN
    RAISE EXCEPTION 'already_has_manager' USING ERRCODE = '23505',
      HINT = 'End your current manager (or take back your offer) first.';
  END IF;

  INSERT INTO public.declutter_manager_grants (seller_id, manager_id, share_type, share_pct, share_cents,
    can_list, can_prices, can_offers, can_messages, can_pickups)
  VALUES (v_uid, p_manager, p_share_type,
    CASE WHEN p_share_type = 'percent' THEN p_share_value END,
    CASE WHEN p_share_type = 'flat' THEN p_share_value END,
    COALESCE(p_can_list, false), COALESCE(p_can_prices, false), COALESCE(p_can_offers, false),
    COALESCE(p_can_messages, false), COALESCE(p_can_pickups, false))
  RETURNING id INTO v_id;

  v_seller := public.declutter_manager_first_name(v_uid);
  v_share := CASE WHEN p_share_type = 'percent' THEN p_share_value::text || '% of each sale'
                  ELSE '$' || to_char(p_share_value / 100.0, 'FM999990.00') || ' per item sold' END;
  v_parts := array_to_string(ARRAY_REMOVE(ARRAY[
    CASE WHEN p_can_list THEN 'listing' END, CASE WHEN p_can_prices THEN 'prices' END,
    CASE WHEN p_can_offers THEN 'offers' END, CASE WHEN p_can_messages THEN 'messages' END,
    CASE WHEN p_can_pickups THEN 'pickups' END], NULL), ', ');
  PERFORM public.declutter_notify(p_manager, 'declutter_listings',
    v_seller || ' asked you to manage their Declutter',
    format('%s asked you to handle %s for %s. Open it to accept or decline.', v_seller, v_parts, v_share),
    -- CHANGED 20261203174219 (DEC-517): Selling is the tab that draws the Accept / Decline card; there is no
    -- 'managing' tab, so the old link fell back to Browse.
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_manager_offer(uuid, text, integer, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_manager_offer(uuid, text, integer, boolean, boolean, boolean, boolean, boolean) TO authenticated, service_role;

-- Notices already sent with the old link open Selling too.
UPDATE public.notifications SET link = '/declutter?tab=selling' WHERE link = '/declutter?tab=managing';
