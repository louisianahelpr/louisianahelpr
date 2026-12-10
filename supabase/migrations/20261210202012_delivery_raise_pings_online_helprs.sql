-- FTU-1279 (fix queue 12-3, Q4-23): a paid "Raise the pay" reached no online Helpr.
--
-- The problem: a Helpr who went online for deliveries (helpr_go_online) hears about a delivery only through
-- trg_helpr_tasks_offer_online, which fires AFTER INSERT on helpr_tasks. A buyer raises the pay only while the
-- delivery is still open, long after that insert, so the raise (a second card charge) only changed the number on the
-- Deliver list. Nobody online was told, and the buyer's screen says Helprs looking at deliveries see the new pay.
--
-- The fix: helpr_task_offer_online is restated VERBATIM from 20261203210000_q5_154_notice_wording.sql, changing only
-- the lines marked CHANGED 20261210202012, and a second trigger runs it when a paid raise lands
-- (AFTER UPDATE OF raised_cents, only when raised_cents went UP; declutter_delivery_raise_paid is the one writer).
--   - Same recipients as a new delivery: online now, in their radius, and could take it right now (every check kept).
--   - On a raise, a Helpr this delivery was offered to in the last hour is skipped, so a raise right after the order
--     does not ping the same people twice. Each offer now carries the delivery's id (declutter_notice_ref, stored in
--     notifications.declutter_ref) so "offered this delivery" is exact. No retire trigger reads helpr_tasks ids.
--   - The raise notice: 'Delivery near you pays more' / '$28 for a 7-mile trip · pickup in Mid City' (the new pay, same
--     words as the first offer, so the Spanish pattern in noticeEs.ts already covers the message). Its own title:
--     'Delivery pay raised' is the BUYER's money receipt (routed and emailed as a payment notice by that title).
--   - Never blocks the raise: every notice is still in its own sub-block, a failure is a WARNING.
--
-- MONEY: none. No amount, fee, refund or status changes; declutter_delivery_raise_paid is not touched. The trigger
-- reads the row the raise already wrote. AUTHZ: no member-callable function added; the trigger function stays
-- REVOKEd from PUBLIC, anon and authenticated.
-- REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. No new function, so no types-file or null-arg entry.
-- Proof: src/test/pglite/deliveryRaisePingsOnline.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red) and
-- src/test/fixQueue1203/q4-23.test.tsx.

-- ── helpr_task_offer_online: from 20261203210000_q5_154_notice_wording.sql ──
CREATE OR REPLACE FUNCTION public.helpr_task_offer_online()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_pay integer;
  -- CHANGED 20261210202012 (FTU-1279): an UPDATE is a paid raise (trg_helpr_tasks_offer_raise).
  v_raise boolean := TG_OP = 'UPDATE';
BEGIN
  IF NEW.status <> 'open' OR NEW.open_until <= now() THEN
    RETURN NEW;
  END IF;
  -- CHANGED 20261210202012 (FTU-1279): only a raise that went up pings anyone.
  IF v_raise AND NEW.raised_cents <= OLD.raised_cents THEN
    RETURN NEW;
  END IF;
  v_pay := public.helpr_payout_round_down_cents(NEW.pay_cents - NEW.fee_cents);
  -- The offer is a courtesy on top of the Deliver list: it must never stop a paid order's delivery
  -- task from being created. Each Helpr's notice is its own sub-block (one failure loses one offer,
  -- not every offer: lh-authz-rls review #3); a failure is raised as a WARNING and the insert goes on.
  BEGIN
  UPDATE public.helpr_delivery_online SET near_lat = NULL, near_lng = NULL
   WHERE online_until <= now() AND near_lat IS NOT NULL;
  FOR o IN
    SELECT h.user_id
      FROM public.helpr_delivery_online h
     WHERE h.online_until > now() AND h.near_lat IS NOT NULL
       AND public.helpr_task_distance_m(h.near_lat, h.near_lng, round(NEW.pickup_lat, 2), round(NEW.pickup_lng, 2))
           <= h.radius_miles * 1609.344
       -- Could this Helpr take it right now? helpr_task_assert_helpr's and helpr_tasks_open_near's
       -- checks, for this member instead of the caller (they went online through the gate; this
       -- re-checks at offer time: a ban, strikes or a lapsed payout gate since then means no offer).
       AND h.user_id IS DISTINCT FROM NEW.customer_id AND h.user_id IS DISTINCT FROM NEW.pickup_contact_id
       AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = h.user_id
                     AND COALESCE(pr.ban_status, 'active') NOT IN ('banned', 'temp_banned', 'permanently_banned')
                     AND pr.under_13_blocked_at IS NULL)
       AND NOT public.member_under_18(h.user_id)
       AND public.declutter_active_strike_count(h.user_id) < 3
       AND NOT ('unknown' = ANY (public.helper_accept_missing(h.user_id)) OR 'payout_setup' = ANY (public.helper_accept_missing(h.user_id)))
       AND public.helpr_task_vehicle_fits(h.user_id, NEW.size)
       AND NOT public.are_users_blocked(h.user_id, NEW.customer_id)
       AND NOT public.are_users_blocked(h.user_id, NEW.pickup_contact_id)
       AND public.helpr_task_same_stripe_mode(h.user_id, NEW.customer_id)
       -- The member switch, per Helpr: someone the 'declutter' switch stops covering gets no offers.
       AND public.feature_enabled_for_user('declutter', h.user_id)
       -- CHANGED 20261210202012 (FTU-1279): a raise skips anyone offered this delivery in the last hour.
       AND NOT (v_raise AND EXISTS (SELECT 1 FROM public.notifications n
                                     WHERE n.user_id = h.user_id AND n.declutter_ref = NEW.id
                                       AND n.created_at > now() - interval '1 hour'))
     ORDER BY public.helpr_task_distance_m(h.near_lat, h.near_lng, round(NEW.pickup_lat, 2), round(NEW.pickup_lng, 2)), h.user_id
     LIMIT 25
  LOOP
    BEGIN
      -- CHANGED 20261210202012 (FTU-1279): each offer names this delivery, so a raise can tell who already heard.
      PERFORM public.declutter_notice_ref(NEW.id);
      -- CHANGED 20261210202012 (FTU-1279): the raise has its own title; the message is the new pay.
      PERFORM public.declutter_notify(o.user_id, 'job_match',
        CASE WHEN v_raise THEN 'Delivery near you pays more' ELSE 'New delivery near you' END,
        -- CHANGED 20261203210000 (FTU-1008): the miles are the trip, not how far away it is.
        format('$%s for a %s-mile trip · pickup in %s', (v_pay / 100)::text, NEW.trip_miles, NEW.pickup_area),
        '/declutter?view=deliver', NEW.customer_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'helpr_task_offer_online: offer of task % to % not sent: %', NEW.id, o.user_id, SQLERRM;
    END;
  END LOOP;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'helpr_task_offer_online: offers for task % not sent: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_offer_online() FROM PUBLIC, anon, authenticated;

-- CHANGED 20261210202012 (FTU-1279): a paid raise runs the same offer. declutter_delivery_raise_paid is the one place
-- that raises raised_cents, inside its own transaction after the payment is recorded.
DROP TRIGGER IF EXISTS trg_helpr_tasks_offer_raise ON public.helpr_tasks;
CREATE TRIGGER trg_helpr_tasks_offer_raise AFTER UPDATE OF raised_cents ON public.helpr_tasks
  FOR EACH ROW WHEN (NEW.raised_cents > OLD.raised_cents) EXECUTE FUNCTION public.helpr_task_offer_online();
