-- Fix queue 1203, packet Q5-29.
--   DEC-102: declutter_answer_bundle refused an under-18 buyer but not one with 3 strikes or a ban (declutter_member_out), so it
--            held items for a buyer who can't check out; the holds lapsed and he earned more strikes. Now it refuses first
--            ('other_side_unavailable', which the app already words for answering a bundle).
--   DEC-550: declutter_manager_end sent nothing when a seller took back a manager offer ('withdrawn'), and the invitee's
--            "asked you to manage their Declutter" notice still said "Open it to accept or decline". Now the invitee is told,
--            and the offer notice carries the grant id (declutter_notice_ref) so a trigger on the grant retires it when
--            the offer is withdrawn, accepted or declined (declutter_retire_ref_notices, 20261102113853).
-- Restated VERBATIM from the newest definitions: declutter_manager_end and declutter_answer_bundle
-- (20261110205345_push_titles_fit_lock_screen.sql), declutter_manager_offer (20261203174219_declutter_manager_invite_opens_selling.sql);
-- changes are marked CHANGED 20261211210000. Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/q529ManagerWithdrawnAndBundleOut.pglite.mjs (3x; red with NEW_MIGRATION=skip).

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
  -- CHANGED 20261211210000 (DEC-550): the offer notice names the grant, so it stops counting once the offer is
  -- taken back, accepted or declined (trg_declutter_manager_grants_retire_notices below).
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(p_manager, 'declutter_listings',
    v_seller || ' asked you to manage their Declutter',
    format('%s asked you to handle %s for %s. Open it to accept or decline.', v_seller, v_parts, v_share),
    -- CHANGED 20261203174219 (DEC-517): Selling is the tab that draws the Accept / Decline card; there is no
    -- 'managing' tab, so the old link fell back to Browse.
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_manager_end(p_grant_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_g public.declutter_manager_grants%ROWTYPE;
  v_to text;
  v_other uuid;
BEGIN
  SELECT * INTO v_g FROM public.declutter_manager_grants WHERE id = p_grant_id FOR UPDATE;
  IF v_g.id IS NULL OR v_uid IS NULL OR (v_g.seller_id <> v_uid AND v_g.manager_id <> v_uid) THEN
    RAISE EXCEPTION 'not_your_grant' USING ERRCODE = '42501';
  END IF;
  IF v_g.status NOT IN ('offered', 'active') THEN
    RETURN v_g.status;
  END IF;
  v_to := CASE WHEN v_g.status = 'offered' AND v_uid = v_g.seller_id THEN 'withdrawn'
               WHEN v_g.status = 'offered' THEN 'declined'
               ELSE 'ended' END;
  UPDATE public.declutter_manager_grants
     SET status = v_to, ended_at = now(), ended_by = v_uid, updated_at = now(),
         responded_at = COALESCE(responded_at, CASE WHEN v_to = 'declined' THEN now() END)
   WHERE id = p_grant_id;
  v_other := CASE WHEN v_uid = v_g.seller_id THEN v_g.manager_id ELSE v_g.seller_id END;
  -- CHANGED 20261211210000 (DEC-550): taking an offer back tells the invitee; their "asked you" notice is retired by the trigger below.
  IF v_to = 'withdrawn' THEN
    PERFORM public.declutter_notify(v_other, 'declutter_listings',
      format('%s took back their offer', public.declutter_manager_first_name(v_uid)),
      format('%s took back their offer to have you manage their Declutter. There is nothing to answer.',
             public.declutter_manager_first_name(v_uid)),
      '/declutter?tab=selling', v_uid);
  END IF;
  IF v_to = 'ended' THEN
    PERFORM public.declutter_notify(v_other, 'declutter_listings', CASE WHEN v_uid = v_g.seller_id
        THEN format('%s ended your Declutter access', public.declutter_manager_first_name(v_uid))
        ELSE format('%s stopped managing your Declutter', public.declutter_manager_first_name(v_uid)) END,
      CASE WHEN v_uid = v_g.seller_id
        THEN format('%s ended your access to their Declutter. Sales already paid for still go through.',
                    public.declutter_manager_first_name(v_uid))
        ELSE format('%s stopped managing your Declutter.', public.declutter_manager_first_name(v_uid)) END,
      '/declutter?tab=selling', v_uid);
  END IF;
  RETURN v_to;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_answer_bundle(p_request_id uuid, p_accept_item_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_req record;
  v_all boolean := p_accept_item_ids IS NULL;
  v_row record;
  v_item record;
  v_line uuid;
  v_accepted integer := 0;
  v_gone integer := 0;
BEGIN
  -- Q281 ban gate (lander 11-04): a banned account cannot ask for, or answer, a bundle (the same refusal as declutter_request_free).
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  SELECT * INTO v_req FROM public.declutter_bundle_requests r WHERE r.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.seller_id <> v_uid THEN
    RAISE EXCEPTION 'bundle_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_req.status <> 'open' OR v_req.respond_by <= now() THEN
    RAISE EXCEPTION 'bundle_not_open' USING ERRCODE = '55000', HINT = 'This request is already closed.';
  END IF;
  IF NOT v_all AND EXISTS (SELECT 1 FROM unnest(p_accept_item_ids) x
                            WHERE x IS NULL OR NOT EXISTS (SELECT 1 FROM public.declutter_bundle_request_items bi
                                                             WHERE bi.request_id = p_request_id AND bi.item_id = x)) THEN
    RAISE EXCEPTION 'bundle_item_not_in_request' USING ERRCODE = '22023';
  END IF;

  IF NOT v_all AND cardinality(p_accept_item_ids) = 0 THEN
    UPDATE public.declutter_bundle_requests SET status = 'declined', closed_at = now() WHERE id = p_request_id;
    UPDATE public.declutter_bundle_request_items SET outcome = 'not_picked' WHERE request_id = p_request_id;
    PERFORM public.declutter_notify(v_req.buyer_id, 'new_offers', 'Bundle request declined',
      'The seller said no to your bundle request this time. Nothing was charged.', '/declutter?tab=buying', v_uid);
    RETURN 0;
  END IF;

  -- CHANGED 20261211210000 (DEC-102): a buyer out of Declutter (3 strikes or a ban) can't check out, so nothing is held for them.
  IF public.member_under_18(v_req.buyer_id) OR public.declutter_member_out(v_req.buyer_id) THEN
    RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
  END IF;
  -- Review 11-04: the buyer's saved card once, before anything is held. A buyer who removed it is asked to save one,
  -- and the request stays open so the seller can answer again: nothing held, nothing charged. -1 tells the seller.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_buyer_cards c WHERE c.user_id = v_req.buyer_id) THEN
    -- Q2731: asked at most once per request (card_asked_at), however often the seller taps.
    UPDATE public.declutter_bundle_requests SET card_asked_at = now() WHERE id = p_request_id AND card_asked_at IS NULL;
    IF FOUND THEN
      PERFORM public.declutter_notify(v_req.buyer_id, 'payment', 'Save a card to get your bundle',
        'The seller wants to accept your bundle request. Save a card in Declutter so they can; it is charged only when you check out.',
        '/declutter?tab=buying', v_uid);
    END IF;
    RETURN -1;
  END IF;

  -- Q2731: one notice to each side for the whole bundle: declutter_take_item (20261104124645) skips its per-item
  -- ones while this is 'on'. Transaction-local; turned off again after the loop.
  PERFORM set_config('declutter.bundle_take', 'on', true);
  FOR v_row IN
    SELECT bi.item_id, bi.price_cents FROM public.declutter_bundle_request_items bi
     WHERE bi.request_id = p_request_id ORDER BY bi.item_id
  LOOP
    IF NOT v_all AND NOT (v_row.item_id = ANY (p_accept_item_ids)) THEN
      UPDATE public.declutter_bundle_request_items SET outcome = 'not_picked'
       WHERE request_id = p_request_id AND item_id = v_row.item_id;
      CONTINUE;
    END IF;
    BEGIN
      -- The buyer's checks again (card, blocks, seed rules, still live), as the buyer.
      SELECT * INTO v_item FROM public.declutter_lock_buyable_item(v_row.item_id, v_req.buyer_id);
      -- Review 11-04: a price under $1 today (made free meanwhile) is never taken through the bundle.
      IF v_item.o_seller_id <> v_uid OR least(v_row.price_cents, v_item.o_price_cents) < 100 THEN
        RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000';
      END IF;
      v_line := public.declutter_take_item(v_row.item_id, v_req.buyer_id, least(v_row.price_cents, v_item.o_price_cents),
                                           'offer', NULL);
      UPDATE public.declutter_bundle_request_items SET outcome = 'accepted', line_id = v_line
       WHERE request_id = p_request_id AND item_id = v_row.item_id;
      v_accepted := v_accepted + 1;
    EXCEPTION WHEN SQLSTATE '55000' OR SQLSTATE 'PT404' OR SQLSTATE 'P0002' OR SQLSTATE '22023' THEN
      -- Sold, held for someone else, hidden, blocked, or no longer an offers-mode sale (22023, review 11-04)
      -- meanwhile: never charged; the rest of the bundle goes on.
      UPDATE public.declutter_bundle_request_items SET outcome = 'unavailable'
       WHERE request_id = p_request_id AND item_id = v_row.item_id;
      v_gone := v_gone + 1;
    END;
  END LOOP;
  PERFORM set_config('declutter.bundle_take', 'off', true);

  UPDATE public.declutter_bundle_requests
     SET status = CASE WHEN v_accepted > 0 THEN 'answered' ELSE 'declined' END, closed_at = now()
   WHERE id = p_request_id;
  PERFORM public.declutter_notice_ref(p_request_id); -- Q2659
  IF v_accepted > 0 THEN
    PERFORM public.declutter_notify(v_req.buyer_id, 'payment', 'Bundle accepted: pay within 24 hours',
      format('The seller accepted %s of your items%s. They are in your cart; pay within 24 hours or they go back on sale.',
             v_accepted, CASE WHEN v_gone > 0 THEN format(' (%s sold meanwhile)', v_gone) ELSE '' END),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notice_ref(p_request_id); -- Q2659
    PERFORM public.declutter_notify(v_uid, 'declutter_sales', 'Bundle accepted: waiting on payment', -- M1 (audit 11-08)
      format('You accepted %s of the items. The buyer has 24 hours to check out and pay.', v_accepted),
      '/declutter?tab=selling', v_req.buyer_id);
  ELSE
    PERFORM public.declutter_notify(v_req.buyer_id, 'new_offers', 'Bundle request closed',
      'The items you asked for are no longer available. Nothing was charged.', '/declutter?tab=buying', v_uid);
  END IF;
  RETURN v_accepted;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_manager_offer(uuid, text, integer, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_manager_offer(uuid, text, integer, boolean, boolean, boolean, boolean, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_manager_end(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_manager_end(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_answer_bundle(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_answer_bundle(uuid, uuid[]) TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_declutter_manager_grants_retire_notices ON public.declutter_manager_grants;
CREATE TRIGGER trg_declutter_manager_grants_retire_notices
  AFTER UPDATE OF status ON public.declutter_manager_grants
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();
