-- SHO-464 (fix queue 12-03, Q5-108): Admin > Shops orders shows strikes as "Shop 3f2a9c1b" and a waiting payout as
-- "pending" with no reason.
--
-- What was missing: shops_admin_queue (newest 20261203170024) returned only the struck member's user id, and nothing
-- from payout_payee_waits, so the screen could only print an 8-character id and a bare status.
--
-- This restates shops_admin_queue from 20261203170024 byte for byte, plus:
--   'strikes': member_name (profiles.full_name of the struck member; the admin already sees full names elsewhere) and
--              shop_name (the member's shop, shops.owner_id is UNIQUE, only when offender_side = 'shop', else NULL).
--   'payouts': wait_category and waiting_since (payout_payee_waits for payout_kind 'shop' and this payout; the primary
--              key is (payout_kind, payout_id), so a payout is never listed twice). NULL when the payout is not waiting.
--
-- No money moves. AUTHZ: unchanged, admin only (admin_only for anyone else), grants restated as 20261203170024 left
-- them. REPLAY-SAFE: CREATE OR REPLACE only.
-- PGlite proof: src/test/pglite/shopsAdminQueueStrikeNamesPayoutWaits.pglite.mjs.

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
             p.last_error, p.review_reason, p.created_at, (ph.helper_id IS NOT NULL) AS on_hold, ph.reason AS hold_reason, o.is_seed,
             -- NEW (SHO-464): why the payout waits on the shop owner's Stripe setup, and since when.
             w.category AS wait_category, w.first_waiting_at AS waiting_since
        FROM public.shop_payouts p
        JOIN public.shop_orders o ON o.id = p.order_id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        LEFT JOIN public.payout_holds ph ON ph.helper_id = o.seller_id
        -- NEW (SHO-464): at most one row (primary key payout_kind, payout_id).
        LEFT JOIN public.payout_payee_waits w ON w.payout_kind = 'shop' AND w.payout_id = p.id
       -- held_for_review too (/code-review of shops-m3-v1 #6): a payout no cron will send is exactly one an admin must see.
       WHERE p.status IN ('pending', 'failed', 'held_for_review')) x),
    'facilitator', jsonb_build_object(
      'year', extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer,
      'ytd_cents', public.facilitated_la_sales_cents(extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer),
      'warn_cents', 8000000, 'duty_cents', 10000000),
    'strikes', (SELECT COALESCE(jsonb_agg(x ORDER BY x.given_at DESC), '[]'::jsonb) FROM (
      SELECT k.id AS strike_id, k.user_id, k.offender_side, k.reason, k.order_id, k.given_at, k.expires_at,
             public.shop_active_strike_count(k.user_id) AS active_count, k.is_seed,
             -- NEW (SHO-464): who it is, in words.
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = k.user_id) AS member_name,
             CASE WHEN k.offender_side = 'shop' THEN (SELECT ks.name FROM public.shops ks WHERE ks.owner_id = k.user_id) END AS shop_name
        FROM public.shop_strikes k
       WHERE k.removed_at IS NULL AND k.expires_at > now()
       ORDER BY k.given_at DESC LIMIT 200) x));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_queue() TO authenticated, service_role;
