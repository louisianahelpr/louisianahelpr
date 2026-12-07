-- Fix queue 12-03, packet Q2-07: two Shops preorder findings.
--
-- SHO-357 (options on a preorder): shops_set_item_preorder refuses an item with options, but nothing stopped adding
-- options to an item already sold as a preorder. The buyer's sheet then asked for an option that requestPreorder never
-- sends, so shops_request_preorder raised variant_required and every preorder of the item failed.
--   1. shops_set_item_variants RESTATED VERBATIM from 20261206180247; the ONLY change: it refuses option lists on a
--      preorder item (options_on_preorder, HINT "Turn off the preorder to add options."). Taking options off is allowed.
--   2. Trigger trg_shop_items_preorder_no_options backs it on every path that writes option_names or preorder_ready_by.
--      It fires only on those columns, so an item that already breaks the rule can still be fixed from either side.
--
-- SHO-356 (a preorder item could never be bought again): the preorder fields were cleared only by the shop's Turn off,
-- while shop_order_lines_preorder_guard refused every ordinary order of an item whose preorder_ready_by IS NOT NULL.
-- Once ready-by passed (or the goal was missed) the item was stuck: no preorder, no ordinary order.
--   3. shop_order_lines_preorder_guard RESTATED from 20261108184654: it guards only a RUNNING preorder: goal not missed
--      and ready-by today or later, or a preorder order of the item still open (awaiting_hold, held, accepted).
--   4. shop_preorder_sweep RESTATED VERBATIM from 20261109224952 plus one block at its end: an ended preorder with no
--      open preorder order is cleared (an ordinary item again) and its shop told once. Its result gains 'ended'.
--   5. shop_preorder_units RESTATED from 20261108184654: it counts only the current campaign's orders (created on or
--      after preorder_set_on), so "start a new preorder" never opens already full or with its goal already met.
-- Refunds, the late clock and the cancel reasons read open preorder orders only, and a campaign is cleared only when
-- none is open, so nothing that moves money changes. MONEY: the preorder guard (lh-money-escrow). AUTHZ: unchanged.
-- REPLAY-SAFE: CREATE OR REPLACE, the triggers dropped and recreated by name, grants restated.
-- PGlite proof: src/test/pglite/fixQueueQ207Preorders.pglite.mjs.

-- 1. SHO-357.
CREATE OR REPLACE FUNCTION public.shops_set_item_variants(p_item_id uuid, p_option_names text[], p_variants jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
  v_names text[] := ARRAY[]::text[];
  v_name text;
  v_n integer;
  v_row jsonb;
  v_values text[];
  v_value text;
  v_price integer;
  v_stock integer;
  v_active boolean;
  v_keep uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_pos integer := 0;
  v_leak text;
  k integer;
  v_flag text;
  v_old_words text;
  v_words_changed boolean;
  v_status text;
  v_stored integer;
  v_had boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status NOT IN ('draft', 'pending_review', 'live') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  -- CHANGED (SHO-357): a preorder has one price and its checkout sends no option (shops_request_preorder), so options
  -- on a preorder item made every preorder fail with variant_required. Clearing the options is always allowed.
  IF v_item.preorder_ready_by IS NOT NULL AND cardinality(COALESCE(p_option_names, ARRAY[]::text[])) > 0 THEN
    RAISE EXCEPTION 'options_on_preorder' USING ERRCODE = '22023', HINT = 'Turn off the preorder to add options.';
  END IF;

  -- The lists: 0 to 3 names, 1 to 30 characters, no two alike.
  IF cardinality(COALESCE(p_option_names, ARRAY[]::text[])) > 3 THEN
    RAISE EXCEPTION 'too_many_option_lists' USING ERRCODE = '22023', HINT = 'An item has at most 3 option lists.';
  END IF;
  FOREACH v_name IN ARRAY COALESCE(p_option_names, ARRAY[]::text[]) LOOP
    v_name := btrim(COALESCE(v_name, ''));
    IF char_length(v_name) NOT BETWEEN 1 AND 30 THEN
      RAISE EXCEPTION 'invalid_option_name' USING ERRCODE = '22023', HINT = 'Name each option list in 1 to 30 characters.';
    END IF;
    IF lower(v_name) IN (SELECT lower(x) FROM unnest(v_names) x) THEN
      RAISE EXCEPTION 'invalid_option_name' USING ERRCODE = '22023', HINT = 'Give each option list its own name.';
    END IF;
    v_leak := public.contact_leak_reason(v_name);
    IF v_leak IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation',
        MESSAGE = v_leak || ' in an option. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
    END IF;
    v_names := v_names || v_name;
  END LOOP;
  v_n := cardinality(v_names);
  IF p_variants IS NULL OR jsonb_typeof(p_variants) <> 'array' THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
  END IF;
  IF v_n = 0 AND jsonb_array_length(p_variants) > 0 THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Add an option list first.';
  END IF;
  IF v_n > 0 AND jsonb_array_length(p_variants) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'too_many_variants' USING ERRCODE = '22023', HINT = 'An item has 1 to 100 combinations.';
  END IF;

  -- The words a buyer reads before this save (review follow-up 2: only new words re-run the check).
  v_old_words := public.shop_item_option_words(v_item.id);

  -- The item row is locked (shops_lock_own_item): write the names first, so
  -- the rollup sees them.
  UPDATE public.shop_items SET option_names = v_names, updated_at = now() WHERE id = v_item.id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_variants) LOOP
    IF jsonb_typeof(v_row) <> 'object' OR jsonb_typeof(v_row -> 'values') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_row -> 'values') <> v_n THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Each combination has one value for each option list.';
    END IF;
    v_values := ARRAY[]::text[];
    FOR v_value IN SELECT jsonb_array_elements_text(v_row -> 'values') LOOP
      v_value := btrim(COALESCE(v_value, ''));
      IF char_length(v_value) NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'invalid_option_value' USING ERRCODE = '22023', HINT = 'Keep each option from 1 to 30 characters.';
      END IF;
      v_leak := public.contact_leak_reason(v_value);
      IF v_leak IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'check_violation',
          MESSAGE = v_leak || ' in an option. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
      END IF;
      v_values := v_values || v_value;
    END LOOP;
    BEGIN
      v_price := (v_row ->> 'price_cents')::integer;
      v_stock := (v_row ->> 'stock_count')::integer;
      v_active := COALESCE((v_row ->> 'active')::boolean, true);
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
    END;
    IF v_price IS NULL OR v_price NOT BETWEEN 100 AND 500000 THEN
      RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
    END IF;
    IF v_stock IS NOT NULL AND v_stock NOT BETWEEN 0 AND 9999 THEN
      RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
    END IF;
    -- SHO-110: a rental has no stock count, per combination too.
    IF v_item.kind = 'rental' AND v_stock IS NOT NULL THEN
      RAISE EXCEPTION 'rental_no_stock' USING ERRCODE = '22023', HINT = 'A rental has no stock count.';
    END IF;
    -- SHO-111: a saved combination's row may carry the count the form loaded (expected_stock, null allowed).
    IF v_row ? 'expected_stock' THEN
      SELECT v.stock_count, true INTO v_stored, v_had
        FROM public.shop_item_variants v WHERE v.item_id = v_item.id AND v.option_values = v_values;
      IF COALESCE(v_had, false) THEN
        BEGIN
          v_stock := public.shops_stock_after_edit(v_stored, v_stock, (v_row ->> 'expected_stock')::integer);
        EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
          RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
        END;
      END IF;
      v_had := false;
    END IF;
    INSERT INTO public.shop_item_variants (item_id, option_values, price_cents, stock_count, active, position)
    VALUES (v_item.id, v_values, v_price, v_stock, v_active, v_pos)
    ON CONFLICT (item_id, option_values) DO UPDATE
      SET price_cents = EXCLUDED.price_cents, stock_count = EXCLUDED.stock_count,
          active = EXCLUDED.active, position = EXCLUDED.position, updated_at = now()
    RETURNING id INTO v_id;
    IF v_id = ANY (v_keep) THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Each combination once.';
    END IF;
    v_keep := v_keep || v_id;
    v_pos := v_pos + 1;
  END LOOP;

  -- Each list holds at most 10 values.
  FOR k IN 1 .. v_n LOOP
    IF (SELECT count(DISTINCT v.option_values[k]) FROM public.shop_item_variants v
         WHERE v.id = ANY (v_keep)) > 10 THEN
      RAISE EXCEPTION 'too_many_option_values' USING ERRCODE = '22023', HINT = 'Each option list has at most 10 choices.';
    END IF;
  END LOOP;
  IF v_n > 0 AND NOT EXISTS (SELECT 1 FROM public.shop_item_variants v WHERE v.id = ANY (v_keep) AND v.active) THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Offer at least one combination.';
  END IF;

  -- The rest: kept switched off while an order line names it, else removed.
  UPDATE public.shop_item_variants v SET active = false, updated_at = now()
   WHERE v.item_id = v_item.id AND NOT (v.id = ANY (v_keep)) AND v.active
     AND EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.variant_id = v.id);
  DELETE FROM public.shop_item_variants v
   WHERE v.item_id = v_item.id AND NOT (v.id = ANY (v_keep))
     AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.variant_id = v.id);

  -- Q-variant-words (owner rule: content goes live at once; only a failed automatic check goes to an admin): the option
  -- lists and choices are words a buyer reads, so they pass the same word check as the title and description, with
  -- the same rule as a live title edit (shops_update_item, 20261105173912). Review follow-ups (11-06):
  --   1. New option words that hold a live item move submitted_at to now and clear live_at; the AI verdict (it judged
  --      the old words) and any admin approval are cleared, as shops_update_item does.
  --   2. Only NEW words re-run the check: a price, stock or on/off change that leaves the words a buyer reads the
  --      same never re-holds an item an admin approved.
  -- A live item with new words also waits after a rejection in the last 30 days, as a live title edit does.
  -- A draft is checked when it is listed (shops_publish_item reads the options too).
  v_words_changed := v_old_words IS DISTINCT FROM public.shop_item_option_words(v_item.id);
  v_status := v_item.status;
  IF v_words_changed THEN
    v_flag := public.shop_item_text_flag(v_item.kind, v_item.title,
                COALESCE(v_item.description, '') || ' ' || public.shop_item_option_words(v_item.id));
    IF v_item.status = 'live' AND (v_flag IS NOT NULL OR EXISTS (
         SELECT 1 FROM public.admin_audit_log l
          WHERE l.action = 'shop_item_rejected'
            AND l.details->>'owner_id' = v_uid::text
            AND l.created_at > now() - interval '30 days')) THEN
      v_status := 'pending_review';
    END IF;
    -- An item already waiting for an admin keeps the reasons it was held for (lead nit, 11-06): the admin still
    -- sees why; a new word flag is added on top, never a cleared one.
    UPDATE public.shop_item_private
       SET ai_checked_at = CASE WHEN v_item.status = 'pending_review' THEN ai_checked_at END,
           ai_flag_reason = CASE WHEN v_item.status = 'pending_review' THEN ai_flag_reason END,
           text_flag_reason = CASE WHEN v_item.status = 'draft' THEN text_flag_reason
                                   WHEN v_item.status = 'pending_review' THEN COALESCE(v_flag, text_flag_reason)
                                   ELSE v_flag END,
           updated_at = now()
     WHERE item_id = v_item.id;
    UPDATE public.shop_items
       SET admin_approved_at = NULL,
           status = v_status,
           submitted_at = CASE WHEN v_status = 'pending_review' AND v_item.status = 'live' THEN now() ELSE submitted_at END,
           live_at = CASE WHEN v_status = 'live' THEN live_at END
     WHERE id = v_item.id;
  END IF;

  UPDATE public.shop_items SET updated_at = now() WHERE id = v_item.id;
  RETURN jsonb_build_object('item_id', v_item.id, 'option_names', to_jsonb(v_names), 'variant_count', cardinality(v_keep),
    'held_for_review', v_item.status = 'live' AND v_status = 'pending_review');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_item_variants(uuid, text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_item_variants(uuid, text[], jsonb) TO authenticated, service_role;

-- 2. SHO-357: every path.
CREATE OR REPLACE FUNCTION public.shop_items_preorder_no_options()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.preorder_ready_by IS NOT NULL AND cardinality(COALESCE(NEW.option_names, ARRAY[]::text[])) > 0 THEN
    RAISE EXCEPTION 'options_on_preorder' USING ERRCODE = '22023', HINT = 'Turn off the preorder to add options.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_items_preorder_no_options() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_items_preorder_no_options ON public.shop_items;
CREATE TRIGGER trg_shop_items_preorder_no_options
  BEFORE INSERT OR UPDATE OF option_names, preorder_ready_by ON public.shop_items
  FOR EACH ROW EXECUTE FUNCTION public.shop_items_preorder_no_options();

-- 3. SHO-356: only a running preorder is ordered on its own.
CREATE OR REPLACE FUNCTION public.shop_order_lines_preorder_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.item_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.shop_items i WHERE i.id = NEW.item_id AND i.preorder_ready_by IS NOT NULL
                  -- CHANGED (SHO-356): RUNNING, not just set. An ended preorder item is an ordinary item.
                  AND ((i.preorder_goal_missed_at IS NULL AND i.preorder_ready_by >= public.shop_local_today())
                    OR EXISTS (SELECT 1 FROM public.shop_orders p WHERE p.preorder_item_id = i.id
                                AND p.status IN ('awaiting_hold', 'held', 'accepted'))))
     AND NOT EXISTS (SELECT 1 FROM public.shop_orders o WHERE o.id = NEW.order_id AND o.preorder_item_id = NEW.item_id) THEN
    RAISE EXCEPTION 'preorder_use_preorder_checkout' USING ERRCODE = '55000',
      HINT = 'This item is a preorder. Order it on its own as a preorder.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_lines_preorder_guard() FROM PUBLIC, anon, authenticated;
-- Its trigger (20261108184654) stays as it is.

-- 4. SHO-356: the clock puts an ended preorder item back on sale as an ordinary item.
CREATE OR REPLACE FUNCTION public.shop_preorder_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  it record;
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  v_now_local date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_met integer := 0;
  v_missed integer := 0;
  v_missed_refunds integer := 0;
  v_warned integer := 0;
  v_late_refunds integer := 0;
  v_ended integer := 0;
BEGIN
  -- Goal met (paid units only).
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND public.shop_preorder_units(i.id, true) >= i.preorder_goal
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_goal_met_at = now()
       WHERE id = it.id AND preorder_goal_met_at IS NULL AND preorder_goal_missed_at IS NULL;
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'payment', 'Preorder goal reached',
        format('"%s" reached its goal of %s. Make it by %s.', it.title, it.preorder_goal, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      FOR c IN
        SELECT so.id, so.buyer_id FROM public.shop_orders so
         WHERE so.preorder_item_id = it.id AND so.status = 'accepted' AND so.captured_at IS NOT NULL
      LOOP
        PERFORM public.declutter_notify(c.buyer_id, 'info', 'Your preorder is happening',
          format('"%s" reached its goal, so the shop is making it. It is ready by %s.', it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
          '/shops/orders', it.owner_id);
      END LOOP;
      v_met := v_met + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal met: ' || SQLERRM);
    END;
  END LOOP;

  -- Goal missed: the goal date has ended (Louisiana time) and the goal is not met.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_goal_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND i.preorder_goal_by < v_now_local
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- One last count under the item lock: a goal reached on its last day is met, not missed.
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      IF public.shop_preorder_units(it.id, true) >= it.preorder_goal THEN
        UPDATE public.shop_items SET preorder_goal_met_at = now() WHERE id = it.id AND preorder_goal_met_at IS NULL;
        CONTINUE;
      END IF;
      UPDATE public.shop_items SET preorder_goal_missed_at = now() WHERE id = it.id AND preorder_goal_missed_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder goal not reached',
        format('"%s" did not reach %s by %s, so every buyer is refunded in full. You do not need to make it.',
               it.title, it.preorder_goal, to_char(it.preorder_goal_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_missed := v_missed + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal missed: ' || SQLERRM);
    END;
  END LOOP;
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
     WHERE i.preorder_goal_missed_at IS NOT NULL AND so.status = 'accepted' AND so.captured_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = so.id AND h.problem_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_goal_missed', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_goal_missed', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('The preorder did not reach its goal, so all $%s is on its way back to your card. Card refunds usually show up in 5 to 10 business days.',
               to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders', o.seller_id);
      v_missed_refunds := v_missed_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'goal missed refund: ' || SQLERRM);
    END;
  END LOOP;

  -- Late warning: ready-by + 4 days has started, an open paid preorder is not marked ready.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL AND i.preorder_late_warned_at IS NULL
       AND ((i.preorder_ready_by + 4)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND EXISTS (SELECT 1 FROM public.shop_orders so
                    LEFT JOIN public.shop_handovers h ON h.order_id = so.id
                    WHERE so.preorder_item_id = i.id AND so.status = 'accepted' AND h.ready_at IS NULL)
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_late_warned_at = now() WHERE id = it.id AND preorder_late_warned_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder is late',
        format('"%s" was due by %s. Mark each order ready by %s, or those buyers are refunded automatically and the card cost on each refund comes out of your next payout.',
               it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD'), to_char(it.preorder_ready_by + 7, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_warned := v_warned + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'late warning: ' || SQLERRM);
    END;
  END LOOP;

  -- Late: 7 days after ready-by has ended, a paid preorder the shop never marked ready is refunded in full.
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
      LEFT JOIN public.shop_handovers h ON h.order_id = so.id
     WHERE so.status = 'accepted' AND so.captured_at IS NOT NULL AND h.ready_at IS NULL AND h.problem_at IS NULL
       AND ((so.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
        CONTINUE;  -- marked ready since the scan
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_shop_late', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_shop_late', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('The shop did not have your preorder ready within 7 days of %s, so all $%s is on its way back to your card.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'warning', 'Preorder refunded',
        format('The preorder due by %s was not marked ready within 7 days, so the buyer was refunded in full. $%s the card company kept comes out of your next payout.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.card_fee_cents / 100.0, 'FM999990.00')),
        '/shops/dashboard', o.buyer_id);
      v_late_refunds := v_late_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'late refund: ' || SQLERRM);
    END;
  END LOOP;

  -- CHANGED (SHO-356): an ended preorder (its goal was missed, or its ready-by day is over) with no preorder order still
  -- open goes back to being an ordinary item, and its shop is told once (clearing the fields is the stamp). Last, so an
  -- order this run refunded no longer counts as open. The rule is shop_order_lines_preorder_guard's.
  FOR it IN
    SELECT i.id, i.title, i.owner_id FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL
       AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
       AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                        AND so.status IN ('awaiting_hold', 'held', 'accepted'))
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- Re-checked under the item lock (shops_set_item_preorder and shops_push_preorder_date take it too).
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      UPDATE public.shop_items i
         SET preorder_ready_by = NULL, preorder_set_on = NULL, preorder_goal = NULL, preorder_goal_by = NULL,
             preorder_cap = NULL, preorder_moved_at = NULL, preorder_goal_met_at = NULL, preorder_goal_missed_at = NULL,
             preorder_late_warned_at = NULL, updated_at = now()
       WHERE i.id = it.id AND i.preorder_ready_by IS NOT NULL
         AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
         AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                          AND so.status IN ('awaiting_hold', 'held', 'accepted'));
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'info', 'Preorder ended',
        left(format('Your preorder for "%s" ended. It''s a normal item again. Start a new preorder any time.', it.title), 1000),
        '/shops/mine', NULL);
      v_ended := v_ended + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'preorder ended: ' || SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('goal_met', v_met, 'goal_missed', v_missed, 'goal_missed_refunds', v_missed_refunds,
                            'late_warned', v_warned, 'late_refunds', v_late_refunds, 'ended', v_ended);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_preorder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_preorder_sweep() TO service_role;

-- 5. SHO-356: a new campaign counts its own orders.
CREATE OR REPLACE FUNCTION public.shop_preorder_units(p_item_id uuid, p_paid_only boolean)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(sum(l.quantity), 0)::integer
    FROM public.shop_orders o JOIN public.shop_order_lines l ON l.order_id = o.id
   WHERE o.preorder_item_id = p_item_id
     -- CHANGED (SHO-356): only this campaign's orders (made on or after the Louisiana day it was set), so a new preorder
     -- of the same item never starts with an old campaign's units toward its goal or its limit.
     AND o.created_at >= COALESCE((SELECT i.preorder_set_on::timestamp AT TIME ZONE 'America/Chicago'
                                     FROM public.shop_items i WHERE i.id = p_item_id), '-infinity'::timestamptz)
     AND CASE WHEN p_paid_only THEN o.status IN ('accepted', 'handed_over') AND o.captured_at IS NOT NULL
              ELSE o.status IN ('held', 'accepted', 'handed_over') END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_preorder_units(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_preorder_units(uuid, boolean) TO service_role;
