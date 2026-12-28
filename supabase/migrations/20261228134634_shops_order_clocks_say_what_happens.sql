-- Shops audit 2026-12-27: each notice of a shop order says the clock that really runs, and the last gaps in those clocks
-- close. The one table both sides follow is docs/specs/shops-order-stages.md. No fee, amount or strike rule changes.
--   SSH-13  the ready notice never says "cancel for free" (a refund keeps a small card cost), and midnight reads as the
--           end of the day before.
--   SMA-01  a buyer told late that it is ready hears how long they have to come.
--   SSH-02  while the 48 hours run, an order that is wrong or damaged can be reported as such (shops_report_wrong), and
--           the notice says so. It used to offer only "I didn't get it".
--   SSH-14  the pickup address stays on the card while the paid order is open (it went away 7 days after the ready day,
--           while the order stays open for up to 60). It goes once the shop marks the order handed over or it goes to our team.
--   SSH-19  the shop answers by its closing time on the ready day, so nobody is charged at 11 PM for a pickup that day.
--   SMA-17  the reminder about a missing ready photo names the day the buyer is refunded, and one more goes out on it.
--   SMA-23  a late cancel, a no-show and a missed photo tell the shop the item is not back in its stock count.
-- Replay-safe. Proof: src/test/pglite/shopsAudit1227.pglite.mjs.

-- "Thursday, December 31 at 3:10 PM", or "the end of Wednesday, December 30" for a clock that stops at midnight.
CREATE OR REPLACE FUNCTION public.shop_until_words(p_at timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN (p_at AT TIME ZONE 'America/Chicago')::time = time '00:00'
              THEN 'the end of ' || to_char((p_at AT TIME ZONE 'America/Chicago') - interval '1 day', 'FMDay, FMMonth FMDD')
              ELSE to_char(p_at AT TIME ZONE 'America/Chicago', 'FMDay, FMMonth FMDD at FMHH12:MI AM') END
$fn$;
REVOKE ALL ON FUNCTION public.shop_until_words(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_until_words(timestamptz) TO service_role;

-- When the shop closes on that day (its last closing time), or the end of the day when it lists no hours for it.
CREATE OR REPLACE FUNCTION public.shop_day_closes_at(p_shop_id uuid, p_day date)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((SELECT (p_day + max(h.closes_local)) AT TIME ZONE 'America/Chicago' FROM public.shop_hours h
                    WHERE h.shop_id = p_shop_id AND h.weekday = extract(dow FROM p_day)::int),
                  (p_day + 1)::timestamp AT TIME ZONE 'America/Chicago')
$fn$;
REVOKE ALL ON FUNCTION public.shop_day_closes_at(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_day_closes_at(uuid, date) TO service_role;

-- SMA-23: said only when the shop counts that item's stock (a leading space, or nothing).
CREATE OR REPLACE FUNCTION public.shop_order_stock_words(p_order_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN EXISTS (
           SELECT 1 FROM public.shop_order_lines l
             LEFT JOIN public.shop_items i ON i.id = l.item_id
             LEFT JOIN public.shop_item_variants v ON v.id = l.variant_id
            WHERE l.order_id = p_order_id AND CASE WHEN l.variant_id IS NULL THEN i.stock_count IS NOT NULL ELSE v.stock_count IS NOT NULL END)
         THEN ' It is not back in your stock count. Add it if you can still sell it.' ELSE '' END
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_stock_words(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_stock_words(uuid) TO service_role;

-- SMA-23. Restated from 20261106165310_shops_item_variants.sql: a plain item's count stops at 9999 like an option's (the
-- table refuses more, so a buyer's cancel failed on a shop that had set 9999 again).
CREATE OR REPLACE FUNCTION public.shop_return_stock(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM 1 FROM public.shop_items i JOIN public.shop_order_lines ol ON ol.item_id = i.id
   WHERE ol.order_id = p_order_id ORDER BY i.id FOR UPDATE OF i;
  PERFORM 1 FROM public.shop_item_variants v JOIN public.shop_order_lines ol ON ol.variant_id = v.id
   WHERE ol.order_id = p_order_id ORDER BY v.id FOR UPDATE OF v;
  UPDATE public.shop_item_variants v SET stock_count = least(v.stock_count + ol.quantity, 9999), updated_at = now()
    FROM public.shop_order_lines ol
   WHERE ol.order_id = p_order_id AND ol.variant_id = v.id AND v.stock_count IS NOT NULL;
  UPDATE public.shop_items i SET stock_count = least(i.stock_count + ol.quantity, 9999), updated_at = now()
    FROM public.shop_order_lines ol
   WHERE ol.order_id = p_order_id AND ol.item_id = i.id AND i.stock_count IS NOT NULL AND ol.variant_id IS NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_return_stock(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_return_stock(uuid) TO service_role;

-- SSH-14. Restated from 20261203154334_shops_pickup_address_not_for_downloads.sql without the 7-day end.
CREATE OR REPLACE FUNCTION public.shops_order_pickup_address(p_order_id uuid)
RETURNS TABLE (line1 text, line2 text, city text, state text, postal_code text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
  SELECT a.line1, a.line2, a.city, a.state_code, a.postal_code
  FROM public.shop_orders o
  JOIN public.shop_pickup_addresses a ON a.shop_id = o.shop_id
  WHERE o.id = p_order_id
    AND auth.uid() IS NOT NULL
    -- The address is the order's seller's own (defence if shops ever change hands).
    AND a.owner_id = o.seller_id
    AND (o.seller_id = auth.uid()
         OR (o.buyer_id = auth.uid()
             -- CHANGED (SSH-14): no 7-day end; for as long as the paid order is open and still to be fetched.
             AND o.status = 'accepted'
             -- It is often the maker's home, so it goes away once the buyer has no reason left to go there: the shop marked
             -- the order handed over, or it is with our team (a problem, or day 60).
             AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id
                              AND (h.shop_confirmed_at IS NOT NULL OR h.problem_at IS NOT NULL OR h.held_admin_at IS NOT NULL))
             -- SHO-068: a download is never picked up, so its buyer never reads where the shop is.
             AND NOT o.is_digital
             -- audit 11-08 #2: only a buyer who picks up at the shop, and never for work at the buyer's place.
             AND (o.fulfillment = 'pickup'
                  OR (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NOT NULL))
             AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = o.id AND l.at_buyer)
             AND NOT public.is_caller_banned()));
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_pickup_address(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_pickup_address(uuid) TO authenticated, service_role;

-- SSH-13, SMA-01, SSH-02. Restated from 20261222200303_sho273_ready_tap_once_accepted.sql.
CREATE OR REPLACE FUNCTION public.shops_mark_ready(p_order_id uuid, p_photo_path text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_was_ready timestamptz;
  v_free_before timestamptz;
  v_free_after timestamptz;
  v_cancel text;
  v_late text := '';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet. Mark the order ready once it is.';
  END IF;
  IF p_photo_path IS NULL AND o.handover_mode = 'in_person' THEN
    NULL;  -- in person: the photo is optional
  ELSIF p_photo_path IS NULL
     OR split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
     OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'shops'
     OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'handover'
     OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
     OR split_part(p_photo_path, '/', 5) = ''
     OR split_part(p_photo_path, '/', 6) <> ''
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'Take a photo of the order first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  SELECT h.ready_at INTO v_was_ready FROM public.shop_handovers h WHERE h.order_id = o.id;
  v_free_before := public.shop_order_free_cancel_until(o.id);
  -- A retake replaces the photo but keeps the first ready time (the clock never moves later) and tells nobody again.
  INSERT INTO public.shop_handovers (order_id, ready_photo_path, ready_at) VALUES (o.id, p_photo_path, now())
  ON CONFLICT (order_id) DO UPDATE
    SET ready_photo_path = COALESCE(EXCLUDED.ready_photo_path, public.shop_handovers.ready_photo_path),
        ready_at = COALESCE(public.shop_handovers.ready_at, EXCLUDED.ready_at)
   WHERE public.shop_handovers.confirmed_at IS NULL;
  IF v_was_ready IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
  END IF;
  -- CHANGED (SHO-273): the notice says what the tap did to the buyer's cancel. A preorder can be cancelled until it is
  -- marked ready, whatever its date, so for a preorder the tap always ends it.
  -- CHANGED (SSH-13): never "free": a cancel in time keeps a small card processing cost.
  v_free_after := public.shop_order_free_cancel_until(o.id);
  v_cancel := CASE
    WHEN o.preorder_item_id IS NOT NULL THEN ' You can no longer cancel it.'
    WHEN v_free_after > now() THEN format(' You can still cancel for a refund until %s.', public.shop_until_words(v_free_after))
    WHEN v_free_before > now() THEN ' You can no longer cancel for a refund.'
    ELSE '' END;
  -- NEW (SMA-01): ready after closing on its day, for a buyer who comes for it: until when the shop waits (no_show_from).
  IF o.handover_mode = 'in_person' AND now() >= public.shop_day_closes_at(o.shop_id, o.ready_date)
     AND o.fulfillment <> 'shop_delivers' AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)
     AND NOT public.shop_order_is_service(o.id) THEN
    SELECT format(' It was ready late, so you have until %s to pick it up.', public.shop_until_words(h.no_show_from)) INTO v_late
      FROM public.shop_handovers h WHERE h.order_id = o.id AND h.no_show_from IS NOT NULL;
  END IF;
  -- H5 review note: the ready notice says the buyer's 48 hours. Left out, they run from the later of this photo and
  -- the start of the ready date (shop_handover_sweep (a)), so the notice names that exact moment, Louisiana time.
  -- CHANGED (SSH-02): "report it on the order" covers an order that never came and one that is wrong.
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your order is ready',
    -- CHANGED (SHO-489): starts with the shop's name and quotes the item.
    public.shop_order_shop_words(o.id) || ': ' || CASE WHEN o.handover_mode = 'porch'
      THEN format('Your order of %s for %s is left out for you. Tap "I got it" when you have it. If it isn''t there, or something is wrong with it, report it on the order by %s; after that the shop is paid.',
                  public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'),
                  public.shop_until_words(greatest(now(), (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours'))
      -- S017 (Shops audit 11-12): a service, a shop delivery or a Helpr delivery is not "ready to pick up at the shop".
      WHEN public.shop_order_is_service(o.id) THEN format('The shop is ready for your order of %s for %s. Once the work is done, tap "It''s done". Once the shop marks it done, you have 48 hours to tap "Something''s wrong" if it isn''t; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'shop_delivers' THEN format('Your order of %s for %s is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to report a problem; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN format('Your order of %s for %s is ready, and a Helpr will deliver it.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      ELSE format('Your order of %s for %s is ready to pick up at the shop.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
           || COALESCE(v_late, '')
           || ' Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to report a problem; after that the shop is paid.'
    END || v_cancel,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_ready(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_ready(uuid, text) TO authenticated, service_role;

-- SSH-02. Restated from 20261222200308_sho284_shop_order_deadline_emails.sql.
CREATE OR REPLACE FUNCTION public.shops_mark_handed_over(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  v_by text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet, so this order cannot be handed over.';
  END IF;
  -- S015 (Shops audit 11-12): on a Helpr-delivered order the Helpr's drop-off is the handover (the buyer's or the
  -- task's confirm completes it), so the shop's own "Handed over" tap would start the 48-hour auto-pay even if the
  -- Helpr never delivered. Refused, unless no Helpr took it and it became a pickup (helpr_unfilled_at).
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivers_handover' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order. It finishes when the buyer has it, so there is nothing to mark.';
  END IF;
  IF o.handover_mode = 'porch' THEN
    RAISE EXCEPTION 'porch_uses_photo' USING ERRCODE = '22023',
      HINT = 'This order is left out for pickup. Take the ready photo instead; it tells the buyer.';
  END IF;
  -- SHO-376 reverted in the landing train: an early handover starts the payout clock early, a money-timing change
  -- for the owner to decide. Every order (preorders too) still waits for its ready date, as on origin/main.
  IF public.shop_local_today() < o.ready_date THEN
    RAISE EXCEPTION 'not_ready_date_yet' USING ERRCODE = '55000',
      HINT = 'You can mark it handed over from the ready date on.';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id;
  IF h.problem_at IS NOT NULL THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  IF h.shop_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_marked', 'order_id', o.id);
  END IF;
  INSERT INTO public.shop_handovers (order_id, shop_confirmed_at) VALUES (o.id, now())
  ON CONFLICT (order_id) DO UPDATE SET shop_confirmed_at = now(), no_show_at = NULL  -- SHO-300: the shop takes its no-show report back
   WHERE public.shop_handovers.shop_confirmed_at IS NULL AND public.shop_handovers.confirmed_at IS NULL;
  -- CHANGED (SHO-284): the notice (and its email) names the moment, the same 48 hours shop_handover_sweep waits.
  v_by := public.shop_until_words(now() + interval '48 hours');
  -- S017 (Shops audit 11-12): a service is "done" ("It's done" / "Something's wrong"), a shop delivery "delivered".
  -- CHANGED (SSH-02): both ways to report are named, "I didn't get it" and "Something's wrong".
  PERFORM public.declutter_notify(o.buyer_id, 'payment',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says the work is done' ELSE 'The shop says you have your order' END,
    CASE
      WHEN public.shop_order_is_service(o.id) THEN
        format('The shop marked your order for %s as done. If it is, tap "It''s done". If something''s wrong, tap "Something''s wrong" by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
      WHEN o.fulfillment = 'shop_delivers' THEN
        format('The shop marked your order for %s as delivered. If you have it, tap "I got it". If you don''t have it, or something is wrong with it, report it on the order by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
      ELSE
        format('The shop marked your order for %s as handed over. If you have it, tap "I got it". If you don''t have it, or something is wrong with it, report it on the order by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'marked', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_handed_over(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_handed_over(uuid) TO authenticated, service_role;

-- SSH-02: the buyer has the order and something is wrong with it, while the 48 hours after the shop's "Handed over" (or
-- a left-out order's photo) run. The same hold as "I didn't get it" (shops_report_not_received does every check and
-- write); reported_after_at makes both sides and our team read "something is wrong", never "did not get".
CREATE OR REPLACE FUNCTION public.shops_report_wrong(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF (o.status = 'accepted' AND o.captured_at IS NOT NULL AND NOT o.is_digital AND h.no_show_at IS NULL
      AND (h.shop_confirmed_at IS NOT NULL OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL))) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'Once the shop says you have this order, you can report what is wrong with it here.';
  END IF;
  IF h.problem_at IS NULL THEN
    UPDATE public.shop_handovers SET reported_after_at = now() WHERE order_id = o.id;
  END IF;
  RETURN public.shops_report_not_received(o.id, p_note, p_photo_path);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_wrong(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_wrong(uuid, text, text) TO authenticated, service_role;

-- SSH-02. Restated from 20261222200302_sho263_300_364_problem_windows.sql: our team's alert no longer says "did not get"
-- when the buyer has the order and something is wrong with it.
CREATE OR REPLACE FUNCTION public.shops_report_not_received(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what happened, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  -- Open: a charged order not handed over yet, from its ready date (or the
  -- shop's ready tap). Once the buyer said "I got it" or the clock finished it,
  -- the order is final.
  IF (o.status = 'accepted' AND o.captured_at IS NOT NULL
      AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL OR h.reported_after_at IS NOT NULL)) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'Only a paid order that is due and not picked up can be reported here.';
  END IF;
  -- NEW (SHO-255 review): a report the buyer took back is not sent again. A pickup or delivery is finished by the
  -- withdraw (shops_confirm_pickup), so this only matters for a download, which the withdraw leaves open for its sweep.
  IF h.problem_withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'withdrawn_report' USING ERRCODE = '55000',
      HINT = 'You took this report back, so it can''t be sent again. To tell us more, contact support.';
  END IF;
  -- NEW (S018): the photo, when given, is the caller's own uploaded problem photo for THIS order (exactly
  -- <buyer>/shops/problem/<order>/<file>, the shop-handover bucket).
  IF p_photo_path IS NOT NULL AND NOT (array_length(string_to_array(p_photo_path, '/'), 1) = 5
       AND split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'shops'
       AND split_part(p_photo_path, '/', 3) = 'problem'
       AND split_part(p_photo_path, '/', 4) = o.id::text
       AND split_part(p_photo_path, '/', 5) <> ''
       AND char_length(p_photo_path) <= 300
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'That photo didn''t finish uploading. Try again.';
  END IF;
  -- The photo goes on the row only when this report opens the problem (an open problem keeps its own note and photo).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path) VALUES (o.id, now(), v_note, p_photo_path)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  -- S017 (Shops audit 11-12): a service has no pickup, and a delivery is not picked up.
  -- CHANGED (SSH-02): an order the buyer has is "a problem", never a pickup or delivery that failed.
  PERFORM public.declutter_notify(o.seller_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) OR h.reported_after_at IS NOT NULL THEN 'Problem reported'
         WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Delivery problem reported'
         ELSE 'Pickup problem reported' END,
    CASE WHEN h.no_show_at IS NOT NULL THEN
      format('The buyer says they were there for the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN public.shop_order_is_service(o.id) OR h.reported_after_at IS NOT NULL THEN
      format('The buyer says something is wrong with the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The buyer says they did not get the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  -- Every admin is told (as Declutter's problem reports, 20261017055502): the money waits for them.
  -- NEW (S048): test data never reaches one (owner rule), the same explicit skip as the download alert (20261108185110).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      -- CHANGED (SHO-292): the alert names what went wrong: a service, a delivery or a pickup (it said pickup for all).
      PERFORM public.declutter_notify(a.user_id, 'warning',
        CASE WHEN public.shop_order_is_service(o.id) THEN 'Shops service problem reported'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Shops delivery problem reported'
             ELSE 'Shops pickup problem reported' END,
        CASE WHEN public.shop_order_is_service(o.id)
               THEN 'A buyer says something is wrong with a paid Shops service. The shop''s payout is held until you decide it.'
             WHEN h.reported_after_at IS NOT NULL
               THEN 'A buyer has a paid Shops order and says something is wrong with it. The shop''s payout is held until you decide it.'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers')
               THEN 'A buyer says they did not get a paid Shops delivery. The shop''s payout is held until you decide it.'
             ELSE 'A buyer says they did not get a paid Shops order. The shop''s payout is held until you decide it.' END,
        '/admin?view=shops');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_not_received(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_not_received(uuid, text, text) TO authenticated, service_role;

-- SMA-23. Restated from 20261222200302_sho263_300_364_problem_windows.sql.
CREATE OR REPLACE FUNCTION public.shop_settle_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  h public.shop_handovers;
  v_owed integer;
BEGIN
  o := public.shop_lock_open_charged_order(p_order_id, false);
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF (h.no_show_at + interval '48 hours' <= now() AND h.shop_confirmed_at IS NULL AND h.confirmed_at IS NULL) IS NOT TRUE THEN
    RAISE EXCEPTION 'no_show_not_due' USING ERRCODE = '55000';
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_no_show', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000';
  END IF;
  v_owed := public.shop_owe_shop(o.id);
  PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_no_show', o.id);
  -- Delivery (20261106180902): a shop-delivered order was not received, not "not picked up".
  PERFORM public.declutter_notify(o.buyer_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Missed appointment' WHEN o.fulfillment = 'shop_delivers' THEN 'Missed delivery' ELSE 'Missed pickup' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      -- S049: a service's words (no pickup, nothing delivered).
      format('The shop says you weren''t there for your order on %s. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN o.fulfillment = 'shop_delivers' THEN
      -- S019 (Shops audit 11-12): the words read backwards ("says you didn't receive it ... if you did receive it").
      format('The shop says you weren''t there for the delivery of your order for %s. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The shop says you did not pick up your order for %s. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you did pick it up, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show recorded',
    format('The buyer didn''t answer in 48 hours, so you are paid for the order ($%s).', to_char(v_owed / 100.0, 'FM999999990.00'))
      || public.shop_order_stock_words(o.id),  -- NEW (SMA-23)
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_settle_no_show(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_settle_no_show(uuid) TO service_role;

-- SMA-23. Restated from 20261222200302_sho263_300_364_problem_windows.sql.
CREATE OR REPLACE FUNCTION public.shops_buyer_cancel_order(p_order_id uuid, p_expect text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_until timestamptz;
  v_free boolean;
  r public.shop_refunds;
  v_owed integer;
  v_delivery integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-311 reverted in the landing train: who may cancel for a refund is a money rule, kept as it was (owner call).
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_expect IS NULL OR p_expect NOT IN ('free', 'late') THEN
    RAISE EXCEPTION 'invalid_expect' USING ERRCODE = '22023';
  END IF;
  -- 1. The row lock FIRST (the ready tap and the clock take the same lock).
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- NEW (SHO-300): a reported no-show is answered with "I was there", not cancelled around.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.no_show_at IS NOT NULL) THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The shop says you missed this order. If you were there, tap "I was there".';
  END IF;
  -- 2. ONE reading of the window, under the lock.
  v_until := public.shop_order_free_cancel_until(o.id);
  v_free := v_until IS NOT NULL AND now() < v_until;
  IF (p_expect = 'free') IS DISTINCT FROM v_free THEN
    RAISE EXCEPTION 'cancel_terms_changed' USING ERRCODE = '55000',
      HINT = 'The cancel-for-a-refund time for this order has changed. Look again before cancelling.';
  END IF;
  -- 3. Recorded on the order before commit; Stripe runs after it.
  IF v_free THEN
    UPDATE public.shop_orders SET status = 'refunded', close_reason = 'buyer_cancelled_free', closed_at = now()
     WHERE id = o.id AND status = 'accepted';
    r := public.shop_write_refund(o.id, 'buyer_cancelled', NULL);
    PERFORM public.shop_return_stock(o.id);
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
      -- CHANGED (SHO-318): says the items went back into the shop's stock (shop_return_stock above).
      format('The buyer cancelled the order for %s inside your refund time. Don''t make it; the items went back into your stock.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled',
      -- CHANGED (SHO-314): the buyer's one name for the kept money, "a small card processing cost" (the dialog's
      -- words); the tax clause read as if the order's sales tax were kept.
      format('$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00')),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancelled_free', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  -- NEW (SHO-321): the shop's own delivery fee goes back when no trip was made. Written before the shop's pay is
  -- worked out, so shop_owe_shop leaves it out.
  INSERT INTO public.shop_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents)
  SELECT o.id, o.stripe_payment_intent_id, 'no_trip', public.shop_untaken_delivery_cents(o.id)
   WHERE public.shop_untaken_delivery_cents(o.id) > 0
  ON CONFLICT (order_id) DO NOTHING;
  v_owed := public.shop_owe_shop(o.id);
  -- NEW (SHO-309): a Helpr delivery nobody picked up yet goes back on its own (trg_shop_orders_close_helpr_task wrote
  -- the row during the UPDATE above), so the buyer's words and the answer say so instead of "nothing is refunded".
  SELECT COALESCE(d.refund_cents, 0) INTO v_delivery FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
  v_delivery := COALESCE(v_delivery, 0);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the shop doesn't hand it over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.' ||
           CASE WHEN o.fulfillment = 'shop_delivers' AND v_delivery > 0 THEN ' What the buyer paid for delivery went back to them, since you hadn''t driven yet.' ELSE '' END,
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00'))
      || public.shop_order_stock_words(o.id),  -- NEW (SMA-23)
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    -- CHANGED (SHO-309): with a delivery refund the order is not refunded, but the delivery money is.
    CASE WHEN v_delivery > 0 AND o.fulfillment = 'shop_delivers'
      THEN format('You cancelled after the shop''s cancel-for-a-refund time, so the shop is paid for the items. The $%s you paid for delivery is coming back to you, since no trip was made.', to_char(v_delivery / 100.0, 'FM999999990.00'))
      WHEN v_delivery > 0
      THEN 'You cancelled after the shop''s cancel-for-a-refund time, so the order isn''t refunded and the shop is paid for it. Your delivery money is coming back separately.'
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

-- SMA-23. Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shop_refund_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  a record;
  v_done integer := 0;
BEGIN
  FOR c IN
    SELECT so.id FROM public.shop_orders so
      LEFT JOIN public.shop_handovers h ON h.order_id = so.id
     WHERE so.status = 'accepted' AND so.captured_at IS NOT NULL AND so.handover_mode = 'porch'
       -- Preorders (20261108184654) run on their own clock: 7 days after ready-by (shop_preorder_sweep).
       AND so.preorder_item_id IS NULL
       AND h.ready_photo_path IS NULL AND h.problem_at IS NULL
       -- CHANGED (SMA-17): the start of ready day + 4 in Louisiana, so the clock change never moves it by an hour.
       AND ((so.ready_date + 4)::timestamp AT TIME ZONE 'America/Chicago') <= now()
     ORDER BY so.ready_date, so.id LIMIT 100
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      -- Re-read under the lock: a photo posted since the scan wins.
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_photo_path IS NOT NULL) THEN
        CONTINUE;
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'no_ready_photo', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'no_ready_photo', NULL);
      PERFORM public.shop_give_strike(o.seller_id, 'shop', 'no_ready_photo', o.id);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
        format('%s: your order of %s for %s was never marked ready, so all $%s is on its way back to your card.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
        -- CHANGED (S010 leftover, F089 plain words, no number): "card processing cost", never "card fee".
        format('You never posted the ready photo for the order for %s, so the buyer was refunded in full. The card processing cost comes out of your next payout, and it counts as a Shops strike.',
               to_char(o.ready_date, 'FMMonth FMDD')) || public.shop_order_stock_words(o.id),  -- NEW (SMA-23)
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      -- Test stuff never reaches an admin (owner 2026-10-30): a cron has no
      -- signed-in member and the link is bare '/admin', so the skip is here.
      IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
        FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
          PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order refunded by the clock',
            'A left-out Shops order had no ready photo 3 days after its date, so the buyer was refunded and the shop got a strike.', '/admin');
        END LOOP;
      END IF;
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_refund_sweep', c.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('no_ready_photo_refunded', v_done);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_sweep() TO service_role;
