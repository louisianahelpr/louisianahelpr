-- SHO-255 (Shops audit 12-03, fix queue 1203 Q1-25): a problem report freezes the money, so both sides get a say,
-- as Declutter's do (declutter_problem_add_side, declutter_withdraw_problem).
--   1. shop_handovers.shop_side_note, shop_side_photo_path, shop_side_at: the shop's side of an open problem.
--      Members read shop_side_at only (the shop's card knows it already answered); the note and the photo path are
--      for the admin who decides (shops_admin_queue), never the buyer.
--      shop_handovers.problem_withdrawn_at: when the buyer took a report back (the row keeps no other trace of it).
--   2. shops_add_problem_side(p_order_id, p_note, p_photo_path): the SHOP only, while a problem on its own accepted
--      order is open. Note 1 to 1,000 characters, no contact details (contact_leak_reason, as every Shops note). The
--      optional photo is the shop's own upload for THIS order in the new 'side' folder of the shop-handover bucket.
--      Sent again before the decision, it replaces the earlier words and photo (Declutter's rule).
--   3. shops_withdraw_problem(p_order_id): the BUYER only, while their own report is open. Not a problem the 60-day
--      hold opened (held_admin_at), not a Helpr's answer to a shop's "didn't come" report, not a Helpr's "can't finish"
--      and not a Helpr's "the shop wasn't there": those are not the buyer's to take back. It clears the problem and then runs the buyer's own "I got it" (shops_confirm_pickup),
--      so every rule of that tap still holds (a Helpr delivery confirms its task; a refusal rolls the withdraw back).
--      A download has no "I got it": its problem is cleared and the 72-hour sweep finishes it as usual.
--   4. shop_handover_photo_access RESTATED from 20261112090512 (newest CREATE): the 'side' folder. Write: the shop,
--      its own folder, its own accepted order with an open problem, not banned. Read: the uploader and an admin.
--   5. shops_admin_queue RESTATED from 20261208005306 (newest CREATE): each problem carries the shop's side, and a
--      Helpr's "can't finish" / "the shop wasn't there" get their own problem_source (not 'buyer').
-- Like every handover RPC (shopsHandoverPayout.test.ts 1, L91) neither new RPC needs the 'shops' switch: an order's
-- money is held either way, and a paused shop must still be able to answer for it.
-- MONEY: no amount changes. The withdraw finishes the order only through shops_confirm_pickup, the buyer's own tap.
-- AUTHZ: lh-authz-rls (two member RPCs, one storage folder). REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE,
-- grants restated.
-- Proof: src/test/pglite/shopsProblemSideWithdraw.pglite.mjs (3x; NEW_MIGRATION=skip red).

-- 1. The shop's side, and the buyer's take-back.
ALTER TABLE public.shop_handovers
  ADD COLUMN IF NOT EXISTS shop_side_note text,
  ADD COLUMN IF NOT EXISTS shop_side_photo_path text,
  ADD COLUMN IF NOT EXISTS shop_side_at timestamptz,
  ADD COLUMN IF NOT EXISTS problem_withdrawn_at timestamptz;
COMMENT ON COLUMN public.shop_handovers.shop_side_note IS
  'SHO-255: the shop''s side of an open problem (shops_add_problem_side). Read by admins only (shops_admin_queue).';
COMMENT ON COLUMN public.shop_handovers.shop_side_photo_path IS
  'SHO-255: the shop''s optional photo for its side, <seller>/shops/side/<order>/<file> in shop-handover. Admins only.';
COMMENT ON COLUMN public.shop_handovers.shop_side_at IS
  'SHO-255: when the shop last gave its side of the open problem.';
COMMENT ON COLUMN public.shop_handovers.problem_withdrawn_at IS
  'SHO-255: when the buyer took their problem report back (shops_withdraw_problem).';
GRANT SELECT (shop_side_at, problem_withdrawn_at) ON TABLE public.shop_handovers TO authenticated;


-- 2. The shop gives its side.
CREATE OR REPLACE FUNCTION public.shops_add_problem_side(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  -- Only the shop of this order; anyone else is not told it exists.
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF o.status IS DISTINCT FROM 'accepted' OR h.problem_at IS NULL THEN
    RAISE EXCEPTION 'problem_not_open' USING ERRCODE = '55000',
      HINT = 'There is no open problem on this order now.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us your side (up to 1,000 characters).';
  END IF;
  -- As every Shops note (shops_report_not_received): no contact details.
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  -- The photo, when given, is the shop's own uploaded side photo for THIS order (exactly
  -- <seller>/shops/side/<order>/<file>, the shop-handover bucket).
  IF p_photo_path IS NOT NULL AND NOT (array_length(string_to_array(p_photo_path, '/'), 1) = 5
       AND split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'shops'
       AND split_part(p_photo_path, '/', 3) = 'side'
       AND split_part(p_photo_path, '/', 4) = o.id::text
       AND split_part(p_photo_path, '/', 5) <> ''
       AND char_length(p_photo_path) <= 300
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'That photo didn''t finish uploading. Try again.';
  END IF;
  -- One side per problem; sent again before the decision, it replaces the earlier words and photo.
  UPDATE public.shop_handovers
     SET shop_side_note = v_note, shop_side_photo_path = p_photo_path, shop_side_at = now()
   WHERE order_id = o.id;
  RETURN jsonb_build_object('result', 'added', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_add_problem_side(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_add_problem_side(uuid, text, text) TO authenticated, service_role;


-- 3. The buyer takes their report back ("I got it after all").
CREATE OR REPLACE FUNCTION public.shops_withdraw_problem(p_order_id uuid)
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
  -- A double tap: the first one already took it back.
  IF h.problem_at IS NULL AND h.problem_withdrawn_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already', 'order_id', o.id);
  END IF;
  IF o.status IS DISTINCT FROM 'accepted' OR h.problem_at IS NULL THEN
    RAISE EXCEPTION 'problem_not_open' USING ERRCODE = '55000',
      HINT = 'There is no open problem on this order now.';
  END IF;
  -- Only the buyer's own report: the 60-day hold (shop_handover_sweep), a Helpr's answer to the shop's report
  -- (shop_helpr_answer_no_show), a Helpr's "can't finish" (helpr_task_cant_finish, 20261207114242) and a Helpr's "the
  -- shop wasn't there" (shop_delivery_on_task_event pickup_no_show, 20261106194913) are for Louisiana Helpr to decide.
  -- The same test shops_admin_queue's problem_source uses.
  IF h.held_admin_at IS NOT NULL
     OR h.problem_note LIKE 'The Helpr answers the shop''s "didn''t come" report:%'
     OR h.problem_note LIKE 'The Helpr can''t finish the delivery:%'
     OR h.problem_note LIKE 'The Helpr says the shop wasn''t there for the pickup%' THEN
    RAISE EXCEPTION 'problem_not_yours' USING ERRCODE = '55000',
      HINT = 'Louisiana Helpr opened this one, so our team decides it.';
  END IF;
  UPDATE public.shop_handovers
     SET problem_at = NULL, problem_note = NULL, problem_photo_path = NULL,
         shop_side_note = NULL, shop_side_photo_path = NULL, shop_side_at = NULL,
         problem_withdrawn_at = now()
   WHERE order_id = o.id;
  -- A download has no "I got it" (shop_complete_handover: digital_no_pickup); its 72-hour sweep finishes it now that
  -- no problem is open.
  IF o.is_digital THEN
    RETURN jsonb_build_object('result', 'withdrawn', 'order_id', o.id);
  END IF;
  -- The buyer's own "I got it", with all its rules. Any refusal there rolls this whole call back.
  PERFORM public.shops_confirm_pickup(o.id);
  RETURN jsonb_build_object('result', 'withdrawn', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_withdraw_problem(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_withdraw_problem(uuid) TO authenticated, service_role;


-- 4. The shop's side photo folder. RESTATED from 20261112090512_shops_problem_photo.sql (newest CREATE); only the
--    'side' lines are new, marked.
CREATE OR REPLACE FUNCTION public.shop_handover_photo_access(p_name text, p_write boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  v_folder text;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_write IS NULL
     -- Exactly <uid>/shops/<handover|problem|side>/<order>/<file>: no extra or empty segments.
     OR array_length(string_to_array(p_name, '/'), 1) IS DISTINCT FROM 5
     OR split_part(p_name, '/', 2) IS DISTINCT FROM 'shops'
     OR split_part(p_name, '/', 3) NOT IN ('handover', 'problem', 'side')  -- CHANGED (SHO-255): 'side'
     OR split_part(p_name, '/', 4) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR split_part(p_name, '/', 5) = '' THEN
    RETURN false;
  END IF;
  v_order := split_part(p_name, '/', 4)::uuid;
  v_folder := split_part(p_name, '/', 3);
  -- NEW (S018): the buyer's problem photo.
  IF v_folder = 'problem' THEN
    IF p_write THEN
      -- Only the buyer, into their own folder, while shops_report_not_received would take a report.
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.shop_orders o
                       LEFT JOIN public.shop_handovers h ON h.order_id = o.id
                      WHERE o.id = v_order AND o.buyer_id = v_uid
                        AND o.status = 'accepted' AND o.captured_at IS NOT NULL
                        AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL)
                        AND h.problem_at IS NULL);
    END IF;
    -- Read: the uploader and an admin; never the shop.
    RETURN split_part(p_name, '/', 1) = v_uid::text OR public.has_role(v_uid, 'admin');
  END IF;
  -- NEW (SHO-255): the shop's photo for its side of an open problem.
  IF v_folder = 'side' THEN
    IF p_write THEN
      -- Only the shop, into its own folder, while a problem on its own order is open (shops_add_problem_side's rule).
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.shop_orders o
                       JOIN public.shop_handovers h ON h.order_id = o.id
                      WHERE o.id = v_order AND o.seller_id = v_uid
                        AND o.status = 'accepted' AND h.problem_at IS NOT NULL);
    END IF;
    -- Read: the uploader and an admin; never the buyer (as the buyer's problem photo is never the shop's).
    RETURN split_part(p_name, '/', 1) = v_uid::text OR public.has_role(v_uid, 'admin');
  END IF;
  IF p_write THEN
    -- Only the shop, into its own folder, for its own charged order not yet handed over.
    RETURN split_part(p_name, '/', 1) = v_uid::text
       AND EXISTS (SELECT 1 FROM public.shop_orders o
                    WHERE o.id = v_order AND o.seller_id = v_uid AND o.status = 'accepted' AND o.captured_at IS NOT NULL);
  END IF;
  RETURN public.has_role(v_uid, 'admin')
      OR EXISTS (SELECT 1 FROM public.shop_orders o
                  WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_handover_photo_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_handover_photo_access(text, boolean) TO authenticated, service_role;


-- 5. shops_admin_queue RESTATED from 20261208005306_shops_admin_queue_links_refunds_files.sql (newest CREATE); only
--    the shop's side is new, marked.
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
             r.created_at, r.next_attempt_at, o.is_seed,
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
