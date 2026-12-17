-- SHO-461 (Shops audit 12-03, lane ml-1216 sho-06): the Shops orders queue marked test rows from profiles.is_seed only
-- (shop_orders.is_seed / shop_strikes.is_seed), while the paperwork and held-item cards use is_test_subject, which also
-- covers test_accounts rows and fixture or reserved emails. An order between a fixture-email account and anyone could
-- show in Problems, Payouts, Refunds and Strikes. The admin screen drops rows with is_seed true (withoutTestRows).
--
--   shops_admin_queue   VERBATIM from 20261209061500 except is_seed on each list (CHANGED below):
--                       problems / refunds / payouts: o.is_seed OR is_test_subject(buyer) OR is_test_subject(seller);
--                       strikes: k.is_seed OR is_test_subject(k.user_id).
--
-- Read only (STABLE); no money, no gate. REPLAY-SAFETY: CREATE OR REPLACE, grants restated.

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
             h.ready_photo_path, h.ready_at, h.problem_photo_path,
             -- CHANGED (SHO-461): the same test check as the paperwork and held-item cards (test_accounts, fixture emails).
             (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) AS is_seed,
             -- NEW (SHO-255): the shop's side of the problem, so the admin decides from both sides.
             h.shop_side_note, h.shop_side_photo_path, h.shop_side_at,
             -- NEW (SHO-442): the Helpr's side of a Helpr delivery.
             o.fulfillment,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.pickup_photo_path END AS helpr_pickup_photo_path,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.dropoff_photo_path END AS helpr_dropoff_photo_path,
             -- NEW (SHO-445): who bought it and what, and how it was handed over, so the card can be decided.
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name,
             o.is_digital,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('title', l.title, 'quantity', l.quantity, 'kind', l.kind,
                                                           'at_buyer', l.at_buyer) ORDER BY l.title, l.id)
                         FROM public.shop_order_lines l WHERE l.order_id = o.id), '[]'::jsonb) AS lines,
             -- NEW (SHO-453): who opened the problem. The Helpr's answer and the 60-day sweep write their own notes
             -- (shop_helpr_answer_no_show, shop_handover_sweep); a download report comes from the buyer of a download.
             CASE WHEN h.problem_note LIKE 'The Helpr answers the shop''s "didn''t come" report:%' THEN 'helpr_answer'
                  -- NEW (SHO-255): the Helpr's own problems on a Helpr delivery are not the buyer's.
                  WHEN h.problem_note LIKE 'The Helpr can''t finish the delivery:%' THEN 'helpr_cant_finish'
                  WHEN h.problem_note LIKE 'The Helpr says the shop wasn''t there for the pickup%' THEN 'helpr_pickup_no_show'
                  WHEN h.held_admin_at IS NOT NULL AND h.problem_note LIKE 'Nobody has said anything about this handover for 60 days%' THEN 'no_confirm_60d'
                  WHEN o.is_digital THEN 'download'
                  ELSE 'buyer' END AS problem_source,
             -- NEW (SHO-372): the files of a download order, so the admin can open what the buyer got.
             CASE WHEN o.is_digital THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('file_id', f.id, 'file_name', f.file_name)
                                                                     ORDER BY f.position, f.id)
                                                     FROM public.shop_item_files f
                                                    WHERE f.checked_at IS NOT NULL
                                                      AND f.item_id IN (SELECT l2.item_id FROM public.shop_order_lines l2
                                                                         WHERE l2.order_id = o.id AND l2.kind = 'digital')), '[]'::jsonb)
                  ELSE '[]'::jsonb END AS files
        FROM public.shop_orders o
        JOIN public.shop_handovers h ON h.order_id = o.id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        -- NEW (SHO-442): at most one row (helpr_tasks_one_per_source), so no problem is listed twice.
        LEFT JOIN public.helpr_tasks ht ON ht.source_kind = 'shop_delivery' AND ht.source_id = o.id
       WHERE o.status = 'accepted' AND h.problem_at IS NOT NULL) x),
    'refunds', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT r.id AS refund_id, r.order_id, r.reason, r.fee_policy, r.refund_cents, r.status, r.attempts, r.last_error,
             r.created_at, r.next_attempt_at,
             -- CHANGED (SHO-461)
             (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) AS is_seed,
             -- NEW (SHO-447): whose order it is, in words.
             s.name AS shop_name, (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name
        FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id
        LEFT JOIN public.shops s ON s.id = o.shop_id
       -- CHANGED (SHO-447): only refunds still open. 'settled_by_hand' (and 'succeeded') are done, so they leave the
       -- list; a cap keeps one bad day from growing it forever.
       WHERE r.status IN ('pending', 'failed', 'held_for_review')
       ORDER BY r.created_at LIMIT 200) x),
    'payouts', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT p.id AS payout_id, p.order_id, o.seller_id, s.name AS shop_name, p.amount_cents, p.status, p.attempts,
             p.last_error, p.review_reason, p.created_at, (ph.helper_id IS NOT NULL) AS on_hold, ph.reason AS hold_reason,
             -- CHANGED (SHO-461)
             (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) AS is_seed,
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
             public.shop_active_strike_count(k.user_id) AS active_count,
             -- CHANGED (SHO-461)
             (k.is_seed OR public.is_test_subject(k.user_id)) AS is_seed,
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
