-- DEC-197 (Declutter deep audit 12-03, owner "fix all, use your picks" 12-15): a delivery put back up reached nobody,
-- and a delivery nobody takes was never seen by staff until the 48-hour close.
--
-- Before: an online Helpr heard about a delivery only when it was CREATED (trg_helpr_tasks_offer_online, AFTER INSERT)
-- or when its pay was raised (trg_helpr_tasks_offer_raise, 20261210202012). helpr_task_reopen (a back-out or a no-show)
-- and declutter_delivery_return_finish's 're-post' set status back to 'open' and told only the buyer and the seller,
-- so the re-opened delivery waited on the Deliver list with nobody pinged.
--
-- 1. helpr_task_offer_online is restated VERBATIM from 20261210202012_delivery_raise_pings_online_helprs.sql, changing
--    only the lines marked CHANGED 20261215090000, and a third trigger runs it when a task goes back to 'open'
--    (AFTER UPDATE OF status, only when status became 'open'). Same recipients as a new delivery (online now, in
--    range, could take it right now), except the Helpr who just left it (released_helpr_id). Title:
--    'Delivery near you is open again'; the message is the same pay/miles/area line as the first offer.
--    The raise and the reopen are told apart by TG_NAME (both are UPDATEs).
-- 2. Staff alert: a real (not seed, not a test member's) delivery open 12 hours with no Helpr alerts every admin
--    once (helpr_tasks.unfilled_alerted_at, claimed under SKIP LOCKED before anything is sent), from a new hourly
--    sweep helpr_task_unfilled_alert_sweep() (cron 'helpr-unfilled-alert' at :50). A reopen clears the claim and restarts
--    open_since, so a delivery that is open again and unfilled 12 hours later alerts again.
--
-- OWNER CHOICES (recorded, not changed here): offers still go only to Helprs who are online (Q2440, owner-approved
-- 2026-10-27: "Offline Helprs get nothing new"). Checkout already says "If no Helpr takes it in 2 days, what you
-- paid for delivery comes back" (dbuy.co.noHelprRefund), so no new checkout copy.
--
-- MONEY: none. No amount, fee, refund or status changes. AUTHZ: no member-callable function added; both functions
-- are REVOKEd from PUBLIC, anon and authenticated.
-- REPLAY-SAFE: CREATE OR REPLACE, ADD COLUMN IF NOT EXISTS, DROP TRIGGER IF EXISTS, cron unschedule-then-schedule.
-- Proof: src/test/pglite/deliveryReopenOffersAndUnfilledAlert.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red;
-- MUTANT=<name> is red) and src/test/dec197DeliveryReopenOffers.test.ts.

-- ── 1. helpr_task_offer_online: from 20261210202012_delivery_raise_pings_online_helprs.sql ──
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

-- CHANGED 20261215090000 (DEC-197): a task that goes back to 'open' (helpr_task_reopen, or the buyer's re-post in
-- declutter_delivery_return_finish) runs the same offer.
DROP TRIGGER IF EXISTS trg_helpr_tasks_offer_reopen ON public.helpr_tasks;
CREATE TRIGGER trg_helpr_tasks_offer_reopen AFTER UPDATE OF status ON public.helpr_tasks
  FOR EACH ROW WHEN (NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open') EXECUTE FUNCTION public.helpr_task_offer_online();

-- The raise trigger, restated unchanged from 20261210202012 (the function above now names it in TG_NAME).
DROP TRIGGER IF EXISTS trg_helpr_tasks_offer_raise ON public.helpr_tasks;
CREATE TRIGGER trg_helpr_tasks_offer_raise AFTER UPDATE OF raised_cents ON public.helpr_tasks
  FOR EACH ROW WHEN (NEW.raised_cents > OLD.raised_cents) EXECUTE FUNCTION public.helpr_task_offer_online();

-- ── 2. The staff alert for a delivery nobody took in 12 hours ──
ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS unfilled_alerted_at timestamptz;
COMMENT ON COLUMN public.helpr_tasks.unfilled_alerted_at IS
  'DEC-197: when staff were told this delivery had no Helpr for 12 hours (once per open spell; a reopen clears it).';
ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS open_since timestamptz NOT NULL DEFAULT now();
COMMENT ON COLUMN public.helpr_tasks.open_since IS
  'DEC-197: when this delivery last became open (created, or put back up); the 12-hour staff alert counts from it.';

-- A reopen starts a new open spell, so its 12-hour clock and its alert start over.
CREATE OR REPLACE FUNCTION public.helpr_task_unfilled_alert_reset()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open' THEN
    NEW.unfilled_alerted_at := NULL;
    NEW.open_since := now();
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_unfilled_alert_reset() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_helpr_tasks_unfilled_alert_reset ON public.helpr_tasks;
CREATE TRIGGER trg_helpr_tasks_unfilled_alert_reset BEFORE UPDATE OF status ON public.helpr_tasks
  FOR EACH ROW EXECUTE FUNCTION public.helpr_task_unfilled_alert_reset();

-- Hourly. The 12 hours count from open_since (the task's creation, or its last reopen).
-- Test data never reaches an admin (owner rule): seed tasks and test members' tasks are left out.
CREATE OR REPLACE FUNCTION public.helpr_task_unfilled_alert_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  t record;
  a record;
  v_sent integer := 0;
BEGIN
  FOR t IN
    SELECT k.id, k.source_id, k.title, k.pickup_area, k.open_until
      FROM public.helpr_tasks k
     WHERE k.status = 'open' AND k.unfilled_alerted_at IS NULL AND k.open_until > now()
       AND k.open_since <= now() - interval '12 hours'
       AND k.is_seed IS NOT TRUE
       AND NOT public.is_test_subject(k.customer_id) AND NOT public.is_test_subject(k.pickup_contact_id)
     ORDER BY k.open_since, k.id LIMIT 100
       FOR UPDATE OF k SKIP LOCKED
  LOOP
   BEGIN
    UPDATE public.helpr_tasks SET unfilled_alerted_at = now() WHERE id = t.id AND unfilled_alerted_at IS NULL;
    CONTINUE WHEN NOT FOUND;
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notice_ref(t.source_id);
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Delivery with no Helpr yet',
        format('The delivery of "%s" (order %s, pickup in %s) has been open 12 hours and no Helpr has taken it. See Waiting orders in Admin, Declutter.',
               t.title, left(t.source_id::text, 8), t.pickup_area),
        '/admin?view=declutter&order=' || t.source_id::text);
    END LOOP;
    v_sent := v_sent + 1;
   EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'helpr unfilled delivery alert failed for one task',
            jsonb_build_object('source', 'helpr_task_unfilled_alert_sweep', 'task_id', t.id::text),
            jsonb_build_object('error', SQLERRM));
   END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_unfilled_alert_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_unfilled_alert_sweep() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('helpr-unfilled-alert', interval '3 hours',
            'Helpr delivery staff alert (DEC-197): hourly at :50, tells admins once about a real delivery open 12 hours with no Helpr.',
            'exempt',
            'While no real delivery has waited 12 hours for a Helpr, a run that sends nothing is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'helpr-unfilled-alert') THEN
      PERFORM cron.unschedule('helpr-unfilled-alert');
    END IF;
    PERFORM cron.schedule('helpr-unfilled-alert', '50 * * * *',
      $c$SELECT public.cron_record_work('helpr-unfilled-alert', to_jsonb(public.helpr_task_unfilled_alert_sweep()));$c$);
  END IF;
END
$do$;
