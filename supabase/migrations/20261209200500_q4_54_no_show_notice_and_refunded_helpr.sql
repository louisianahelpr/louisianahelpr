-- Fix queue 12-03, packet Q4-54 (Declutter: free items and donations). Two findings from the 12-03 audits, each
-- checked against the newest function bodies in this repo before this file was written.
--
-- FTU-1160: when the seller reports a missed pickup, the buyer's notice gave no way to say "I was there". The order
--   card already offers "I was there" (FTU-0802, the problem form) while the miss stands; both first-miss notices
--   (paid and free) now end with "If you were there, report it on your order." so the notice points to it.
-- DEC-526: a refunded order hid the Helpr job the buyer had already booked. declutter_setup_helpr refused every order
--   that was not paid or handed over (item_not_found), and the card's Add a Helpr panel shows nothing on that error.
--   A refunded order with at least one of the buyer's own linked jobs now answers with those jobs and nothing to
--   offer (items and item_details empty); one with no linked job is refused as before. Still the caller's own order
--   (buyer_id = auth.uid()) and own jobs (customer_id = auth.uid()) only.
--
-- Each function is restated from its newest definition; only the lines marked CHANGED (Q4-54) differ:
--   declutter_report_no_show  20261203175522_declutter_porch_no_show_and_free_pause
--   declutter_setup_helpr     20261103061500_homes_declutter_helpr_reads_not_found_is_404
-- Grants are as before. Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/q454RefundedHelprAndNoShowNotice.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q4-54.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_report_no_show(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  b public.declutter_bookings;
  h public.declutter_handovers;
  v_side text;
  v_from timestamptz;
  -- CHANGED (Q1-06, DEC-381): the item, for the free asker's first-miss notice.
  v_title text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO b FROM public.declutter_bookings WHERE order_id = o.id FOR UPDATE;
  IF b.order_id IS NULL OR b.slot_start IS NULL THEN
    RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  -- CHANGED (owner 10-30): one side's word against the other's goes to Louisiana Helpr. The seller said it was handed
  -- over: the buyer reports a problem. The buyer reported the seller: the seller answers that, and can't report back.
  IF v_side = 'buyer' AND h.seller_confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'seller_confirmed' USING ERRCODE = '55000',
      HINT = 'The seller says it was handed over. If you don''t have it, report a problem.';
  END IF;
  IF v_side = 'seller' AND h.seller_confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_confirmed' USING ERRCODE = '55000',
      HINT = 'You said it was handed over. If that''s wrong, report a problem.';
  END IF;
  IF v_side = 'seller' AND h.no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The buyer says you didn''t show. Answer that report on this order.';
  END IF;
  -- A porch DAY (20261028225038): the seller has all day to put it out, so the buyer's report opens when the day
  -- ends (declutter_pickup_anchor); a booked time keeps its 15 minutes.
  v_from := CASE WHEN b.pickup_day IS NOT NULL THEN public.declutter_pickup_anchor(b.slot_start, b.pickup_day)
                 ELSE b.slot_start + interval '15 minutes' END;
  IF o.handover = 'porch' AND v_side = 'seller' THEN
    IF h.picked_up_at IS NOT NULL THEN
      RAISE EXCEPTION 'already_picked_up' USING ERRCODE = '55000';
    END IF;
    -- CHANGED (Q1-06, DEC-156): the buyer could not pick it up before the porch photo was in (porch_photo_not_in), so a
    -- seller who never posted it can't say the buyer missed it.
    IF h.set_out_at IS NULL THEN
      RAISE EXCEPTION 'porch_photo_first' USING ERRCODE = '55000',
        HINT = 'Post the porch photo when you put it out. Without it the buyer could not pick it up.';
    END IF;
    v_from := COALESCE(b.porch_until,
      ((b.slot_start AT TIME ZONE 'America/Chicago')::date + 1)::timestamp AT TIME ZONE 'America/Chicago');
  ELSIF o.handover = 'porch' AND v_side = 'buyer' AND h.set_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'seller_set_out' USING ERRCODE = '55000',
      HINT = 'The seller set the item out. If it is not there, report a problem.';
  END IF;
  IF now() < v_from THEN
    RAISE EXCEPTION 'too_early' USING ERRCODE = '55000',
      HINT = CASE WHEN b.pickup_day IS NOT NULL THEN 'Wait until the pickup day is over.' ELSE 'Wait 15 minutes after the booked time.' END;
  END IF;
  IF v_side = 'buyer' THEN
    -- CHANGED (owner 10-30): no refund and no strike on one tap. The sweep closes it if the seller doesn't answer.
    RETURN public.declutter_start_no_show_answer(o.id);
  END IF;
  IF b.buyer_missed_at IS NULL AND now() + interval '30 minutes' <= o.paid_at + interval '7 days' THEN
    UPDATE public.declutter_bookings
       SET buyer_missed_at = now(), slot_start = NULL, slot_end = NULL, porch_mode = NULL, porch_until = NULL, updated_at = now()
     WHERE order_id = o.id;
    -- CHANGED (Q1-06, DEC-155): the missed day's porch photo no longer counts for the rebooked pickup. It is kept as
    -- evidence (missed_set_out_photo_path, still attached for declutter_handover_photo_unattached) and the seller posts
    -- a new one when they put it out again.
    IF o.handover = 'porch' THEN
      UPDATE public.declutter_handovers
         SET missed_set_out_photo_path = COALESCE(set_out_photo_path, missed_set_out_photo_path),
             set_out_at = NULL, set_out_photo_path = NULL, set_out_note = NULL, set_out_distance_m = NULL
       WHERE order_id = o.id;
    END IF;
    -- CHANGED (Q1-06, DEC-381): a free asker hears about the giver, the free pickup and the 30-day pause.
    IF o.paid_with = 'free' THEN
      SELECT string_agg(i.title, ', ' ORDER BY i.title) INTO v_title
        FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'You missed your free pickup',
        format('The giver says you didn''t come for "%s". You can pick one new time. Miss again and it goes back up, you get a strike, and you can''t ask for free items for 30 days. If you were there, report it on your order.',  -- CHANGED (Q4-54 FTU-1160)
               COALESCE(v_title, 'your free item')),
        '/declutter?view=cart', o.seller_id);
    ELSE
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'You missed your pickup',
        'The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike. If you were there, report it on your order.',  -- CHANGED (Q4-54 FTU-1160)
        '/declutter?view=cart', o.seller_id);
    END IF;
    RETURN jsonb_build_object('result', 'buyer_may_rebook');
  END IF;
  RETURN public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',
    'You missed a booked Declutter pickup again. The item price was refunded.');
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_setup_helpr(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_add_helpr');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders
   WHERE id = p_order_id AND buyer_id = v_uid;
  -- CHANGED (Q4-54 DEC-526): a refunded order still answers with the buyer's own linked jobs, and nothing to offer
  -- (no items, no item_details), so the order card keeps the Helpr job already booked in view. With no linked job it
  -- is refused as before.
  IF FOUND AND o.status = 'refunded'
     AND EXISTS (SELECT 1 FROM public.declutter_order_jobs l JOIN public.jobs j ON j.id = l.job_id
                  WHERE l.order_id = o.id AND j.customer_id = v_uid) THEN
    RETURN jsonb_build_object(
      'order_id', o.id,
      'status', o.status,
      'handover', o.handover,
      'items', '[]'::jsonb,
      'item_details', '[]'::jsonb,
      'pickup_at', NULL,
      'jobs', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
                 'job_id', j.id, 'title', j.title, 'category', j.category::text,
                 'status', j.status, 'payment_status', j.payment_status)
               ORDER BY l.created_at, j.id)
          FROM public.declutter_order_jobs l
          JOIN public.jobs j ON j.id = l.job_id
         WHERE l.order_id = o.id AND j.customer_id = v_uid), '[]'::jsonb));
  END IF;
  -- A seller who can no longer sell (banned, suspended, 3 strikes, ...:
  -- declutter_seller_out) leaves an order that is about to be refunded:
  -- nothing is offered on it (lh-money-escrow review of 4f45a073f #2).
  IF NOT FOUND OR o.status NOT IN ('paid', 'handed_over')
     OR (o.status = 'handed_over' AND COALESCE(o.handed_over_at, o.paid_at, '-infinity'::timestamptz) < now() - interval '30 days')
     OR public.declutter_seller_out(o.seller_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN jsonb_build_object(
    'order_id', o.id,
    'status', o.status,
    'handover', o.handover,
    'items', COALESCE((
      SELECT jsonb_agg(i.title ORDER BY c.created_at, i.id)
        FROM public.declutter_cart_items c
        JOIN public.declutter_items i ON i.id = c.item_id
       WHERE c.order_id = o.id AND c.buyer_id = v_uid), '[]'::jsonb),
    -- 20261028201659: what each item is, same order as 'items' (#27: no "Hang it on the wall" for a mug).
    'item_details', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('title', i.title, 'category', i.category, 'delivery_size', i.delivery_size)
                       ORDER BY c.created_at, i.id)
        FROM public.declutter_cart_items c
        JOIN public.declutter_items i ON i.id = c.item_id
       WHERE c.order_id = o.id AND c.buyer_id = v_uid), '[]'::jsonb),
    'pickup_at', (SELECT b.slot_start FROM public.declutter_bookings b WHERE b.order_id = o.id),
    'jobs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'job_id', j.id, 'title', j.title, 'category', j.category::text,
               'status', j.status, 'payment_status', j.payment_status)
             ORDER BY l.created_at, j.id)
        FROM public.declutter_order_jobs l
        JOIN public.jobs j ON j.id = l.job_id
       WHERE l.order_id = o.id AND j.customer_id = v_uid), '[]'::jsonb));
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_setup_helpr(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_setup_helpr(uuid) TO authenticated, service_role;
