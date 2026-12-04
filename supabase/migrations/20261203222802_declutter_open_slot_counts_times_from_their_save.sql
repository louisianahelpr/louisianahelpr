-- Fix queue 12-03 Q1-06 review (DEC-158 follow-up): a pickup time the seller saved late in the week no longer
-- counts as open for the days before it was saved.
--
-- declutter_order_had_open_slot (20261203191532) steps through paid_at .. book_by and asks
-- declutter_order_slot_in_windows for each step. Door and porch orders with a frozen place, and meetups at a seller's
-- own spot with hours, read hours fixed at checkout, so they were already right. Every other order falls back to the
-- seller's live declutter_pickup_windows, which are the times as they are when the sweep runs. A seller who added a
-- weekday time on day 6 or 7 (for example after the "Add a pickup time" prompt) made the past days look open, and the
-- buyer got the buyer_no_show strike for a week when nothing could be booked.
--
-- declutter_set_pickup_windows (the only writer; authenticated has SELECT only on the table) deletes the seller's rows
-- and inserts the new list, so the newest created_at among them is when the seller last saved. Those times only
-- existed from then on, so for an order that reads the live times a step counts only at or after that save. What was
-- open before the save is not kept anywhere, so those days give the buyer no strike. The same function refuses an empty
-- list (1 to 21 times), so a seller can't clear every time to turn a real no-show into nobody's fault.
--
-- Restated from 20261203191532 (its newest definition); only the lines marked CHANGED differ. Grants as before.
-- Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/declutterOpenSlotCountsFromSave.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-06.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_order_had_open_slot(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.declutter_orders;
  v_from timestamptz;
  v_to timestamptz;
  -- CHANGED (Q1-06 review): when the seller's live times were last saved, for an order that reads them.
  v_live_from timestamptz;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  -- Not enough to tell: keep the old rule (the caller treats true as "the buyer could have booked").
  IF o.id IS NULL OR o.paid_at IS NULL THEN
    RETURN true;
  END IF;
  v_from := to_timestamp(ceil(extract(epoch FROM o.paid_at) / 900) * 900);
  v_to := COALESCE(o.book_by, o.paid_at + interval '7 days');
  -- CHANGED (Q1-06 review): the same source order as declutter_order_slot_in_windows. With no frozen place hours and
  -- no seller meetup spot hours the order reads the seller's live times, which only count from their last save.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_order_porch_places op WHERE op.order_id = o.id AND op.windows IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.declutter_order_meetups m
                       JOIN public.declutter_meetup_spots s ON s.id = m.spot_id
                      WHERE m.order_id = o.id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL AND s.windows IS NOT NULL) THEN
    SELECT max(w.created_at) INTO v_live_from FROM public.declutter_pickup_windows w WHERE w.seller_id = o.seller_id;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM generate_series(v_from, v_to - interval '30 minutes', interval '15 minutes') s(t)
     WHERE public.declutter_order_slot_in_windows(o.id, o.seller_id, s.t)
       -- CHANGED (Q1-06 review): a live time counts only from the moment the seller saved it.
       AND (v_live_from IS NULL OR s.t >= v_live_from));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_had_open_slot(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_had_open_slot(uuid) TO service_role;
