-- FTU-1283 (audit 12-16): "New delivery near you" opened the top of the Deliver tab, so the Helpr had to hunt for the
-- delivery among up to 50 cards. The offer now links /declutter?tab=deliver&task=<id>, which DeliverOpenTaskRow
-- (OWN-6) scrolls to. helpr_task_offer_online is restated from 20261215090000 with only the link changed; its
-- triggers are unchanged (CREATE OR REPLACE keeps them).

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
  -- CHANGED 20261215090000 (DEC-197): told apart by the trigger's name, now that a reopen is an UPDATE too.
  v_raise boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_raise';
  -- CHANGED 20261215090000 (DEC-197): a delivery put back up after a back-out, a no-show or a re-post.
  v_reopen boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_reopen';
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
       -- CHANGED 20261215090000 (DEC-197): a reopen is not offered back to the Helpr who just left it.
       AND NOT (v_reopen AND h.user_id IS NOT DISTINCT FROM NEW.released_helpr_id)
     ORDER BY public.helpr_task_distance_m(h.near_lat, h.near_lng, round(NEW.pickup_lat, 2), round(NEW.pickup_lng, 2)), h.user_id
     LIMIT 25
  LOOP
    BEGIN
      -- CHANGED 20261210202012 (FTU-1279): each offer names this delivery, so a raise can tell who already heard.
      PERFORM public.declutter_notice_ref(NEW.id);
      -- CHANGED 20261210202012 (FTU-1279): the raise has its own title; the message is the new pay.
      PERFORM public.declutter_notify(o.user_id, 'job_match',
        -- CHANGED 20261215090000 (DEC-197): a reopen has its own title.
        CASE WHEN v_raise THEN 'Delivery near you pays more' WHEN v_reopen THEN 'Delivery near you is open again'
             ELSE 'New delivery near you' END,
        -- CHANGED 20261203210000 (FTU-1008): the miles are the trip, not how far away it is.
        format('$%s for a %s-mile trip · pickup in %s', (v_pay / 100)::text, NEW.trip_miles, NEW.pickup_area),
        -- CHANGED 20261217120020 (FTU-1283): the link opens this delivery's own card (DeliverOpenTaskRow ?task=).
        '/declutter?tab=deliver&task=' || NEW.id::text, NEW.customer_id);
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

