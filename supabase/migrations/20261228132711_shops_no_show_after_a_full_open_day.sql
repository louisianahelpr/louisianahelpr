-- SMA-01 (audit 2026-12-27): a shop that was late could tap "Mark ready" days after the ready day and report the buyer as
-- a no-show the same minute. The buyer had no day to come, and lost the money and got a strike by staying silent.
--
-- The rule now, in one function (shop_no_show_from):
--   * marked ready before the shop closed on the ready day (its last closing time; a day with no hours listed: midnight):
--     a no-show can be reported once that day is over (unchanged);
--   * marked ready after closing time or on a later day, or turned from a Helpr delivery into a pickup on or after the ready day: only once the shop's
--     next full open day is over (its hours; a shop with no open days listed: the next day);
--   * a service has no ready tap: once its day is over (unchanged).
-- The moment is kept on the handover row (no_show_from), so the shop's card and the server read the same one, and a
-- later change of the shop's hours never moves it.
-- No amount, fee or strike rule changes. Replay-safe. Proof: src/test/pglite/shopsAudit1227.pglite.mjs (SMA-01).
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS no_show_from timestamptz;
GRANT SELECT (no_show_from) ON TABLE public.shop_handovers TO authenticated;
COMMENT ON COLUMN public.shop_handovers.no_show_from IS
  'From when the shop may report the buyer as a no-show (shop_no_show_from): the end of the ready day, or of the shop''s next full open day when the buyer was told late.';

CREATE OR REPLACE FUNCTION public.shop_no_show_from(p_order_id uuid, p_ready_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
           WHEN p_ready_at IS NULL THEN NULL
           WHEN t.told_at < t.closes_at THEN t.day_over
           ELSE ((COALESCE(
                  (SELECT min(d.day) FROM (
                     SELECT (t.told_at AT TIME ZONE 'America/Chicago')::date + n AS day FROM generate_series(1, 7) n) d
                    WHERE EXISTS (SELECT 1 FROM public.shop_hours sh
                                   WHERE sh.shop_id = t.shop_id AND sh.weekday = extract(dow FROM d.day)::int)),
                  (t.told_at AT TIME ZONE 'America/Chicago')::date + 1) + 1)::timestamp AT TIME ZONE 'America/Chicago')
         END
    FROM (SELECT o.shop_id,
                 ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS day_over,
                 -- After this nobody can come that day (the same moment as shop_day_closes_at, 20261228134634).
                 COALESCE((SELECT (o.ready_date + max(sh.closes_local)) AT TIME ZONE 'America/Chicago' FROM public.shop_hours sh
                            WHERE sh.shop_id = o.shop_id AND sh.weekday = extract(dow FROM o.ready_date)::int),
                          (o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS closes_at,
                 -- The buyer of a Helpr delivery nobody took only learns that day that they must come themselves.
                 CASE WHEN o.helpr_unfilled_at >= (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')
                      THEN greatest(p_ready_at, o.helpr_unfilled_at,
                                    ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))
                      ELSE p_ready_at END AS told_at
            FROM public.shop_orders o WHERE o.id = p_order_id) t
$fn$;
REVOKE ALL ON FUNCTION public.shop_no_show_from(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_no_show_from(uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_handovers_set_no_show_from()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- A retaken photo keeps the first ready time, so it keeps this moment too.
  IF TG_OP = 'INSERT' OR NEW.ready_at IS DISTINCT FROM OLD.ready_at THEN
    NEW.no_show_from := public.shop_no_show_from(NEW.order_id, NEW.ready_at);
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_handovers_set_no_show_from() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_handovers_no_show_from ON public.shop_handovers;
CREATE TRIGGER trg_shop_handovers_no_show_from
  BEFORE INSERT OR UPDATE OF ready_at ON public.shop_handovers
  FOR EACH ROW EXECUTE FUNCTION public.shop_handovers_set_no_show_from();

CREATE OR REPLACE FUNCTION public.shop_orders_unfilled_moves_no_show_from()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  UPDATE public.shop_handovers h SET no_show_from = public.shop_no_show_from(h.order_id, h.ready_at)
   WHERE h.order_id = NEW.id AND h.ready_at IS NOT NULL;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_unfilled_moves_no_show_from() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_orders_unfilled_moves_no_show_from ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_unfilled_moves_no_show_from
  AFTER UPDATE OF helpr_unfilled_at ON public.shop_orders
  FOR EACH ROW WHEN (NEW.helpr_unfilled_at IS DISTINCT FROM OLD.helpr_unfilled_at)
  EXECUTE FUNCTION public.shop_orders_unfilled_moves_no_show_from();

-- Orders already marked ready and still open.
UPDATE public.shop_handovers h SET no_show_from = public.shop_no_show_from(h.order_id, h.ready_at)
 WHERE h.ready_at IS NOT NULL AND h.no_show_from IS NULL AND h.confirmed_at IS NULL;

-- Restated from 20261222200302_sho263_300_364_problem_windows.sql.
CREATE OR REPLACE FUNCTION public.shops_report_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_said timestamptz;
  v_from timestamptz;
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
  o := public.shop_lock_open_charged_order(o.id, false);
  -- S004 (Shops audit 11-12, High): a Helpr-delivered order's handover is the Helpr's drop-off, not the buyer coming
  -- to the shop, so the shop can never call it the buyer's no-show (a Helpr who never came would strike the buyer and
  -- pay the shop). Only an order that fell back to pickup (no Helpr took it: helpr_unfilled_at) can be one.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivery_no_show' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order, so it can''t be a buyer no-show. If the Helpr didn''t come, report it on the order.';
  END IF;
  IF o.handover_mode <> 'in_person' THEN
    RAISE EXCEPTION 'not_in_person' USING ERRCODE = '55000',
      HINT = 'A left-out order cannot be a no-show; it finishes on its own after the ready date.';
  END IF;
  -- Only an order the shop marked ready (/code-review of shops-m3-v1 #2): a shop
  -- that never said "it's ready" cannot say the buyer failed to come for it.
  -- S049 (Shops audit 11-12): a service or at-home order has no ready tap (its step is "Mark complete"), so it can be a
  -- no-show without one, once its day is over (checked below), as a goods order needs its ready mark.
  IF NOT public.shop_order_is_service(o.id)
     AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'not_ready' USING ERRCODE = '55000',
      HINT = 'Mark the order ready first. A no-show can only be reported for an order you had ready.';
  END IF;
  -- CHANGED (SHO-260, 12-03): the shop said it handed the order over, so it can't now say the buyer never came. If the
  -- buyer says they didn't get it, that is a problem report Louisiana Helpr decides.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_marked_handed_over' USING ERRCODE = '55000',
      HINT = 'You said you handed it over. If the buyer says they didn''t get it, Louisiana Helpr decides.';
  END IF;
  IF now() < ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'too_early_for_no_show' USING ERRCODE = '55000',
      HINT = 'You can report a no-show once the ready date is over.';
  END IF;
  -- (SHO-191, 12-03): an order accepted after its ready date ended can't be the buyer's no-show; the buyer
  -- could not have come on a day that was over before the shop said yes. (Accepted that morning is fine.)
  IF o.accepted_at >= ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'accepted_after_ready_date' USING ERRCODE = '55000',
      HINT = 'This order was accepted after its ready date, so it can''t be a no-show. Cancel it so the buyer is refunded.';
  END IF;
  -- NEW (SMA-01): a buyer told late that it is ready first gets one full day the shop is open.
  IF NOT public.shop_order_is_service(o.id) THEN
    SELECT COALESCE(h.no_show_from, public.shop_no_show_from(o.id, h.ready_at)) INTO v_from
      FROM public.shop_handovers h WHERE h.order_id = o.id;
    IF v_from IS NULL OR now() < v_from THEN
      RAISE EXCEPTION 'no_show_needs_open_day' USING ERRCODE = '55000',
        HINT = 'The buyer was told late that it was ready, so they get one full day you''re open to come. After that you can report a no-show.';
    END IF;
  END IF;
  -- CHANGED (SHO-300/SHO-364, owner 2026-12-22): nothing is paid and nobody gets a strike yet. The buyer has 48 hours to
  -- tap "I was there" (shops_contest_no_show); if they say nothing, shop_handover_sweep closes it (shop_settle_no_show).
  SELECT h.no_show_at INTO v_said FROM public.shop_handovers h WHERE h.order_id = o.id;
  IF v_said IS NULL THEN
    INSERT INTO public.shop_handovers (order_id, no_show_at) VALUES (o.id, now())
    ON CONFLICT (order_id) DO UPDATE SET no_show_at = now() WHERE public.shop_handovers.no_show_at IS NULL;
    v_by := to_char((now() + interval '48 hours') AT TIME ZONE 'America/Chicago', 'FMDay, FMMonth FMDD at FMHH12:MI AM');
    PERFORM public.declutter_notify(o.buyer_id, 'warning',
      CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says you missed your appointment'
           WHEN o.fulfillment = 'shop_delivers' THEN 'The shop says you missed your delivery'
           ELSE 'The shop says you missed your pickup' END,
      format('This is about your order for %s. If you were there, tap "I was there" on the order by %s, and our team looks at it. If we don''t hear from you by then, nothing is refunded, the shop is paid, and you get a Shops strike.',
             to_char(o.ready_date, 'FMMonth FMDD'), v_by),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show reported',
      format('We asked the buyer about your order for %s. If they don''t answer by %s, you are paid for it. If they say they were there, our team looks at it first.',
             to_char(o.ready_date, 'FMMonth FMDD'), v_by),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_no_show(uuid) TO authenticated, service_role;
