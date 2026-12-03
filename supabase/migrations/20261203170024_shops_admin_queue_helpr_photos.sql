-- SHO-442 (fix queue 12-03, Q1-04): the admin's "I didn't get it" card on a Helpr-delivered shop order shows the
-- Helpr's pickup and drop-off photos.
--
-- What was missing: shops_admin_queue (newest 20261107035259) returned the shop's ready photo and the problem photo,
-- but nothing from the order's Helpr task. Since SHO-251 (20261203155644), "Pay the shop" on a Helpr delivery also
-- confirms and pays the Helpr, so the admin decided two payouts without the Helpr's drop-off proof.
--
-- This restates shops_admin_queue from 20261107035259 byte for byte, plus, in 'problems' only: o.fulfillment, and for
-- fulfillment = 'helpr_delivers' the task's pickup_photo_path and dropoff_photo_path (helpr_tasks, source_kind =
-- 'shop_delivery', source_id = the order; one task per source, helpr_tasks_one_per_source) as helpr_pickup_photo_path
-- and helpr_dropoff_photo_path. Any other order gets NULL for both. The paths are in the private helpr-tasks bucket;
-- an admin opens them with a signed link (helpr_task_photo_access already lets an admin read every task photo).
--
-- No money moves. AUTHZ: unchanged, admin only (admin_only for anyone else), grants restated as 20261107035259 left
-- them. REPLAY-SAFE: CREATE OR REPLACE only.
-- PGlite proof: src/test/pglite/shopsAdminQueueHelprPhotos.pglite.mjs.

CREATE OR REPLACE FUNCTION public.shops_admin_queue()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'problems', (SELECT COALESCE(jsonb_agg(x ORDER BY x.problem_at), '[]'::jsonb) FROM (
      SELECT o.id AS order_id, o.buyer_id, o.seller_id, o.shop_id, s.name AS shop_name, o.ready_date, o.items_cents,
             o.total_cents, o.card_fee_cents, o.tax_cents, o.handover_mode, h.problem_at, h.problem_note,
             h.ready_photo_path, h.ready_at, h.problem_photo_path, o.is_seed,
             -- NEW (SHO-442): the Helpr's side of a Helpr delivery.
             o.fulfillment,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.pickup_photo_path END AS helpr_pickup_photo_path,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.dropoff_photo_path END AS helpr_dropoff_photo_path
        FROM public.shop_orders o
        JOIN public.shop_handovers h ON h.order_id = o.id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        -- NEW (SHO-442): at most one row (helpr_tasks_one_per_source), so no problem is listed twice.
        LEFT JOIN public.helpr_tasks ht ON ht.source_kind = 'shop_delivery' AND ht.source_id = o.id
       WHERE o.status = 'accepted' AND h.problem_at IS NOT NULL) x),
    'refunds', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT r.id AS refund_id, r.order_id, r.reason, r.fee_policy, r.refund_cents, r.status, r.attempts, r.last_error,
             r.created_at, r.next_attempt_at, o.is_seed
        FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id
       WHERE r.status <> 'succeeded') x),
    'payouts', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT p.id AS payout_id, p.order_id, o.seller_id, s.name AS shop_name, p.amount_cents, p.status, p.attempts,
             p.last_error, p.review_reason, p.created_at, (ph.helper_id IS NOT NULL) AS on_hold, ph.reason AS hold_reason, o.is_seed
        FROM public.shop_payouts p
        JOIN public.shop_orders o ON o.id = p.order_id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        LEFT JOIN public.payout_holds ph ON ph.helper_id = o.seller_id
       -- held_for_review too (/code-review of shops-m3-v1 #6): a payout no cron will send is exactly one an admin must see.
       WHERE p.status IN ('pending', 'failed', 'held_for_review')) x),
    'facilitator', jsonb_build_object(
      'year', extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer,
      'ytd_cents', public.facilitated_la_sales_cents(extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer),
      'warn_cents', 8000000, 'duty_cents', 10000000),
    'strikes', (SELECT COALESCE(jsonb_agg(x ORDER BY x.given_at DESC), '[]'::jsonb) FROM (
      SELECT k.id AS strike_id, k.user_id, k.offender_side, k.reason, k.order_id, k.given_at, k.expires_at,
             public.shop_active_strike_count(k.user_id) AS active_count, k.is_seed
        FROM public.shop_strikes k
       WHERE k.removed_at IS NULL AND k.expires_at > now()
       ORDER BY k.given_at DESC LIMIT 200) x));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_queue() TO authenticated, service_role;
