-- Fix queue 12-03, packet Q2-01: Shops items (owner side). Findings SHO-042, SHO-110, SHO-111, SHO-112, SHO-113.
--
-- SHO-042: ordinary FAQ answers were refused as "Website link detected across your questions and answers".
--   shop_faqs_check_joined glued every question and answer together with NO space and ran the whole contact filter
--   on it, so "...in Lafayette." + "Shop hours are 9 to 5." read as the link "lafayette.shop". The no-space joins
--   exist only to catch a phone number or email split across boxes, so now they run only the app-wide
--   contact_leak_reason (phone, email, pay-off-the-app words). The website and social checks still run on each box
--   (shop_faq_clean_and_check, unchanged) and on the spaced joins.
-- SHO-110: a rental's count dropped on every booking and never came back (no return step), so rentals showed
--   "Sold out" for good. At launch a rental is booked like a service: no stock count (rental_no_stock) in
--   shops_check_item_fields, shops_set_item_stock and shops_set_item_variants, and a one-off clean-up drops the
--   counts rentals carry. Bookings are capped by days' notice and the shop's daily order limit.
-- SHO-111: saving an edit wrote back the stock count from when the form opened, undoing accepted orders.
--   shops_update_item, shops_set_item_stock (new p_expected_stock, default -1 = not sent) and shops_set_item_variants
--   (each row's optional expected_stock) compare what the form loaded with what is stored now. When an order moved
--   the stock: a save that leaves the count as loaded keeps the stored count; a save that changes it is refused with
--   stock_changed ("An order changed your stock since you opened this. Reload to see it.").
-- SHO-112: an owner whose item was held never learned why. shops_my_item_review also returns text_flag_reason,
--   photo_flagged and hold_until (the owner's own item only; the AI's own words are not returned). A held live edit
--   also sends a bell notice (shops_update_item calls shops_notify_item_held, defined in 20261206185508).
-- SHO-113: the word check held everyday listings over single words (Bourbon Street print, wine glasses, "I used soy
--   wax", crab apple jelly, turkey-shaped cookies, plant-based, hot glue gun). shop_item_text_flag now strips known
--   safe phrases first, and "used" only counts as a used-goods word, not the verb. Every check still runs for every
--   kind it ran for; "rum cake", "boudin", "used dresser", "only used once" and "it was used for 2 years" still flag.
--
-- Signature changes: shops_update_item and shops_set_item_stock gain p_expected_stock (DROP the old signature, then
-- CREATE); shops_my_item_review's RETURNS TABLE gains three columns (DROP + CREATE). Everything else CREATE OR
-- REPLACE, restated from its newest CREATE (named at each). Replay-safe: DROP ... IF EXISTS before each CREATE; the
-- clean-up UPDATEs are no-ops once run.
-- Proof: src/test/pglite/shopsItemsQ201.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

-- ---------------------------------------------------------------------------
-- 1. SHO-042. Restated from 20261203192627_shops_social_pages.sql (its newest CREATE).

CREATE OR REPLACE FUNCTION public.shop_faqs_check_joined()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_shop uuid;
  v_spaced text;
  v_tight text;
  v_q_spaced text;
  v_q_tight text;
  v_a_spaced text;
  v_a_tight text;
  v_reason text;
BEGIN
  FOR v_shop IN SELECT DISTINCT n.shop_id FROM new_rows n LOOP
    -- Everything in order, and the questions alone and the answers alone (so
    -- no words sit between the pieces), each with a space and with nothing.
    SELECT string_agg(f.question || ' ' || f.answer, ' ' ORDER BY f.position),
           string_agg(f.question || f.answer, '' ORDER BY f.position),
           string_agg(f.question, ' ' ORDER BY f.position),
           string_agg(f.question, '' ORDER BY f.position),
           string_agg(f.answer, ' ' ORDER BY f.position),
           string_agg(f.answer, '' ORDER BY f.position)
      INTO v_spaced, v_tight, v_q_spaced, v_q_tight, v_a_spaced, v_a_tight
      FROM public.shop_faqs f WHERE f.shop_id = v_shop;
    -- SHO-042: the no-space joins exist for a phone number or email split across boxes, so they run only the
    -- app-wide filter (phone, email, pay-off-the-app words). The website and social checks read the spaced joins
    -- (and each box, in shop_faq_clean_and_check), where "Lafayette." + "Shop hours" stays two words.
    v_reason := COALESCE(public.shop_contact_leak_reason(v_spaced), public.contact_leak_reason(public.shop_text_clean(v_tight)),
                         public.shop_contact_leak_reason(v_q_spaced), public.contact_leak_reason(public.shop_text_clean(v_q_tight)),
                         public.shop_contact_leak_reason(v_a_spaced), public.contact_leak_reason(public.shop_text_clean(v_a_tight)));
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'check_violation',
        MESSAGE = v_reason || ' across your questions and answers. Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_faqs_check_joined() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. SHO-110. Restated from 20261203154500_shops_service_has_no_stock.sql.

CREATE OR REPLACE FUNCTION public.shops_check_item_fields(
  p_kind text, p_subtype text, p_title text, p_description text, p_price_cents integer,
  p_lead_time_days integer, p_stock_count integer)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('made', 'home_food', 'farm', 'service', 'rental', 'digital') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  IF p_subtype IS NULL OR NOT EXISTS (SELECT 1 FROM public.shop_item_subtypes s WHERE s.slug = p_subtype AND s.kind = p_kind) THEN
    RAISE EXCEPTION 'invalid_subtype' USING ERRCODE = '22023';
  END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'invalid_title' USING ERRCODE = '22023';
  END IF;
  IF char_length(COALESCE(p_description, '')) > 2000 THEN
    RAISE EXCEPTION 'description_too_long' USING ERRCODE = '22023';
  END IF;
  -- Owner 11-05 (answer 5): up to $5,000 an item, for catering and big orders.
  IF p_price_cents IS NULL OR p_price_cents NOT BETWEEN 100 AND 500000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
  END IF;
  IF p_lead_time_days IS NULL OR p_lead_time_days NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'invalid_lead_time' USING ERRCODE = '22023';
  END IF;
  IF p_stock_count IS NOT NULL AND p_stock_count NOT BETWEEN 0 AND 9999 THEN
    RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (digital): a download never runs out and is ready at once (no stock count, no lead time).
  IF p_kind = 'digital' AND (p_stock_count IS NOT NULL OR p_lead_time_days <> 0) THEN
    RAISE EXCEPTION 'digital_no_stock' USING ERRCODE = '22023', HINT = 'A download has no stock count and no wait.';
  END IF;
  -- SHO-108: a service is booked, never kept ready, so it has no stock count.
  IF p_kind = 'service' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'service_no_stock' USING ERRCODE = '22023', HINT = 'A service has no stock count.';
  END IF;
  -- SHO-110: a rental comes back after each booking, and nothing counts returns yet, so it has no stock count.
  IF p_kind = 'rental' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'rental_no_stock' USING ERRCODE = '22023', HINT = 'A rental has no stock count.';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_check_item_fields(text, text, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_check_item_fields(text, text, text, text, integer, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. SHO-111: the one rule every stock save shares. p_expected = what the form loaded (-1: not sent, the old
--    behaviour). When the stored count still equals it, or no count is sent, the save writes what was typed. When an
--    order moved it: a count left as loaded keeps the stored count; a changed count is refused (stock_changed).
CREATE OR REPLACE FUNCTION public.shops_stock_after_edit(p_stored integer, p_sent integer, p_expected integer)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- No count sent ("made to order", or a service or rental) is the owner's own choice, never an order's.
  IF p_sent IS NULL OR p_expected IS NOT DISTINCT FROM -1 OR p_stored IS NOT DISTINCT FROM p_expected THEN
    RETURN p_sent;
  END IF;
  IF p_sent IS NOT DISTINCT FROM p_expected THEN
    RETURN p_stored;
  END IF;
  RAISE EXCEPTION 'stock_changed' USING ERRCODE = '22023',
    HINT = 'An order changed your stock since you opened this. Reload to see it.';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_stock_after_edit(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_stock_after_edit(integer, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. SHO-110 + SHO-111. Restated from 20261203154500_shops_service_has_no_stock.sql; the old 3-argument signature is
--    dropped so a call with or without p_expected_stock resolves to this one.
DROP FUNCTION IF EXISTS public.shops_set_item_stock(uuid, integer, integer);

CREATE OR REPLACE FUNCTION public.shops_set_item_stock(p_item_id uuid, p_stock_count integer, p_lead_time_days integer,
  p_expected_stock integer DEFAULT -1)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
  v_stock integer := p_stock_count;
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
  IF p_stock_count IS NOT NULL AND p_stock_count NOT BETWEEN 0 AND 9999 THEN
    RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
  END IF;
  -- SHO-108: a service has no stock count.
  IF v_item.kind = 'service' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'service_no_stock' USING ERRCODE = '22023', HINT = 'A service has no stock count.';
  END IF;
  -- SHO-110: a rental has no stock count.
  IF v_item.kind = 'rental' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'rental_no_stock' USING ERRCODE = '22023', HINT = 'A rental has no stock count.';
  END IF;
  IF p_lead_time_days IS NULL OR p_lead_time_days NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'invalid_lead_time' USING ERRCODE = '22023';
  END IF;
  -- SHO-111: the count the form loaded (-1 = not sent). An order moved it since: a count left as loaded keeps the
  -- stored one; a changed count is refused, so it never undoes an accepted order.
  v_stock := public.shops_stock_after_edit(v_item.stock_count, p_stock_count, p_expected_stock);
  UPDATE public.shop_items
     SET stock_count = v_stock, lead_time_days = p_lead_time_days, updated_at = now()
   WHERE id = p_item_id;
  RETURN v_stock;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_item_stock(uuid, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_item_stock(uuid, integer, integer, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. SHO-111. Restated from 20261105173912_shops_items_live_at_once.sql (its newest CREATE); the old 8-argument
--    signature is dropped.
DROP FUNCTION IF EXISTS public.shops_update_item(uuid, text, text, text, text, integer, integer, integer);

CREATE OR REPLACE FUNCTION public.shops_update_item(
  p_item_id uuid,
  p_kind text,
  p_subtype text,
  p_title text,
  p_description text,
  p_price_cents integer,
  p_lead_time_days integer,
  p_stock_count integer,
  p_expected_stock integer DEFAULT -1
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
  v_words_changed boolean;
  v_text_flag text;
  v_status text;
  v_stock integer;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status = 'withdrawn' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  PERFORM public.shops_check_item_fields(p_kind, p_subtype, p_title, p_description, p_price_cents, p_lead_time_days, p_stock_count);
  -- SHO-111: never write back a count an order has moved since the form opened.
  v_stock := public.shops_stock_after_edit(v_item.stock_count, p_stock_count, p_expected_stock);

  v_words_changed := v_item.title IS DISTINCT FROM btrim(p_title)
                  OR v_item.description IS DISTINCT FROM COALESCE(btrim(p_description), '');

  -- Owner 2026-11-05 (answer 2): a live item's price, description and stock
  -- edits stay live. Same kind and type, so the owner's confirmations still
  -- cover it; new words re-run the word check (and the 30-day hold).
  IF v_item.status = 'live'
     AND v_item.kind IS NOT DISTINCT FROM p_kind
     AND v_item.subtype IS NOT DISTINCT FROM p_subtype THEN
    v_status := 'live';
    IF v_words_changed THEN
      v_text_flag := public.shop_item_text_flag(p_kind, btrim(p_title), COALESCE(btrim(p_description), ''));
      IF v_text_flag IS NOT NULL OR EXISTS (
           SELECT 1 FROM public.admin_audit_log l
            WHERE l.action = 'shop_item_rejected'
              AND l.details->>'owner_id' = v_uid::text
              AND l.created_at > now() - interval '30 days') THEN
        v_status := 'pending_review';
      END IF;
      -- The AI verdict judged the old words; an approval covered what the admin saw.
      UPDATE public.shop_item_private
         SET ai_checked_at = NULL, ai_flag_reason = NULL, text_flag_reason = v_text_flag, updated_at = now()
       WHERE item_id = p_item_id;
      UPDATE public.shop_items SET admin_approved_at = NULL WHERE id = p_item_id;
    END IF;
    UPDATE public.shop_items
       SET title = btrim(p_title),
           description = COALESCE(btrim(p_description), ''),
           price_cents = p_price_cents,
           lead_time_days = p_lead_time_days,
           stock_count = v_stock,
           status = v_status,
           submitted_at = CASE WHEN v_status = 'pending_review' THEN now() ELSE submitted_at END,
           live_at = CASE WHEN v_status = 'live' THEN live_at END,
           updated_at = now()
     WHERE id = p_item_id;
    -- SHO-112 (review round 2): a held live edit tells its owner why, in the bell too (shops_notify_item_held,
    -- 20261206185508).
    IF v_status = 'pending_review' THEN
      PERFORM public.shops_notify_item_held(p_item_id);
    END IF;
    RETURN v_status;
  END IF;

  IF v_item.kind IS DISTINCT FROM p_kind
     OR v_item.subtype IS DISTINCT FROM p_subtype
     OR v_words_changed THEN
    UPDATE public.shop_item_private
       SET ai_checked_at = NULL, ai_flag_reason = NULL, text_flag_reason = NULL, updated_at = now()
     WHERE item_id = p_item_id;
    DELETE FROM public.shop_item_attestations WHERE item_id = p_item_id;
    -- lh-authz-rls review should-fix 4: an approval covers the item an admin
    -- saw, so a rewritten item no longer carries it.
    UPDATE public.shop_items SET admin_approved_at = NULL WHERE id = p_item_id;
  END IF;

  UPDATE public.shop_items
     SET kind = p_kind,
         subtype = p_subtype,
         title = btrim(p_title),
         description = COALESCE(btrim(p_description), ''),
         price_cents = p_price_cents,
         lead_time_days = p_lead_time_days,
         stock_count = v_stock,
         status = 'draft',
         live_at = NULL,
         updated_at = now()
   WHERE id = p_item_id;
  RETURN 'draft';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_update_item(uuid, text, text, text, text, integer, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_update_item(uuid, text, text, text, text, integer, integer, integer, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. SHO-110 + SHO-111. Restated from 20261106201659_shops_option_words_hold_like_edits.sql (its newest CREATE).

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

-- ---------------------------------------------------------------------------
-- 7. SHO-112. Restated from 20261103044329_declutter_shops_rentals_reads_not_found_is_404.sql; its RETURNS TABLE
--    gains three columns, so DROP + CREATE.
DROP FUNCTION IF EXISTS public.shops_my_item_review(uuid);

CREATE OR REPLACE FUNCTION public.shops_my_item_review(p_item_id uuid)
RETURNS TABLE(review_note text, ai_checked boolean, ai_flagged boolean, text_flagged boolean, attested boolean,
  text_flag_reason text, photo_flagged boolean, hold_until timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM public.require_feature('shops');
  RETURN QUERY
    SELECT p.review_note, (p.ai_checked_at IS NOT NULL), (p.ai_flag_reason IS NOT NULL), (p.text_flag_reason IS NOT NULL),
           EXISTS (SELECT 1 FROM public.shop_item_attestations a WHERE a.item_id = p.item_id),
           -- SHO-112: why the owner's own item waits. The word check's own sentence; the photo check only as a
           -- yes/no (its words are for our team); and the end of a 30-day check after a rejection, while ahead.
           p.text_flag_reason,
           (p.ai_flag_reason IS NOT NULL),
           (SELECT max(l.created_at) + interval '30 days' FROM public.admin_audit_log l
             WHERE l.action = 'shop_item_rejected'
               AND l.details->>'owner_id' = p.owner_id::text
            HAVING max(l.created_at) + interval '30 days' > now())
      FROM public.shop_item_private p
     WHERE p.item_id = p_item_id
       AND p.owner_id = (SELECT auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_item_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_item_review(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. SHO-113. Restated from 20261108182917_shops_digital_downloads.sql (its newest CREATE).

CREATE OR REPLACE FUNCTION public.shop_item_text_flag(p_kind text, p_title text, p_description text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v text := lower(COALESCE(p_title, '') || ' ' || COALESCE(p_description, ''));
  v_used_thing boolean;
BEGIN
  -- SHO-113: used-goods phrases are read on the text as typed, before any strip below can remove them
  -- ("Only used once", "It was used for 2 years", "This dresser is used"). "is used to make" stays a verb.
  v_used_thing := v ~ '\m(gently|lightly|barely|hardly|slightly) used\M'
    OR v ~ '\mused (once|twice|a few times|\d+ (times|years?|months?))\M'
    OR v ~ '\m(is|was|been) used\M(?! (to|for|as|in|with) (make|making|hold|holding|decorate|decorating|display))';
  -- SHO-113: known safe phrases come out before any match, so a word inside them never holds an item.
  v := regexp_replace(v, '\m\w+[- ]shaped\M', ' ', 'g');
  v := regexp_replace(v, '\m(bourbon street|bourbon vanilla|(bourbon|whiskey|wine|beer|rum)[- ]scented|(wine|beer) (glass|glasses|tumblers?|koozies?|corks?|charms?))\M', ' ', 'g');
  IF p_kind = 'made' THEN
    v := regexp_replace(v, '\mwine bottles?\M', ' ', 'g');
  END IF;
  v := regexp_replace(v, '\m(crab ?apples?|swedish fish|plant[- ]based|plant hangers?|nursery (art|decor|signs?|prints?)|glue guns?|baby shower|gender reveal|scrub caps?|kid[- ]friendly)\M', ' ', 'g');
  v := regexp_replace(v, '\m(kids|children) (and adults |and grown-ups )?(love|like|enjoy)\M', ' ', 'g');
  v := regexp_replace(v, '\m(crawfish|crab|shrimp|fish|turkey|chicken|pig|gator|alligator) (sugar )?(cookies?|cake ?pops?|cupcakes?|candy|candies|chocolates?)\M', ' ', 'g');
  -- "used" the verb ("I used soy wax", "can be used as") is not a used thing. Only a person doing the using is
  -- stripped: "is used", "was used", "only used", "I've used it" stay and are held below.
  v := regexp_replace(v, '\m(i|we|you|they) used\M', ' ', 'g');
  v := regexp_replace(v, '\mused (to|as)\M', ' ', 'g');
  IF v ~ '\m(beer|wine|liquor|whiskey|whisky|vodka|moonshine|alcohol|alcoholic|rum|bourbon|tequila|daiquiri|spirits)\M' THEN
    RETURN 'Mentions alcohol (not allowed in Shops).';
  END IF;
  IF v ~ '\m(cbd|thc|delta[- ]?8|delta[- ]?9|hemp|cannabis|marijuana|kratom)\M' THEN
    RETURN 'Mentions CBD, THC or hemp (not allowed in Shops).';
  END IF;
  IF v ~ '\m(vape|vapes|vaping|e-cig|e-cigarette|nicotine|tobacco|cigars?)\M' THEN
    RETURN 'Mentions vapes or tobacco (not allowed in Shops).';
  END IF;
  IF v ~ '\m(raw milk|unpasteurized)\M' THEN
    RETURN 'Mentions raw or unpasteurized milk (not allowed in Shops).';
  END IF;
  IF v ~ '\m(supplements?|vitamins?|medicine|medicinal|remedy|remedies|cures?|tinctures?)\M' THEN
    RETURN 'Mentions medicines or supplements (not allowed in Shops).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(puppy|puppies|kitten|kittens|chicks|ducklings|live animals?|piglets?)\M' THEN
    RETURN 'Mentions live animals (not allowed in Shops).';
  END IF;
  IF v ~ '\m(gun|guns|firearms?|ammo|ammunition|rifle|pistol|knives)\M' THEN
    RETURN 'Mentions weapons (not allowed in Shops).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND (v_used_thing OR v ~ '\m(used|pre-owned|preowned|secondhand|second-hand|gently worn|thrifted)\M') THEN
    RETURN 'Sounds used. Shops sell new things the maker made; used things go in Declutter.';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(baby|babies|infant|toddler|kids|children''?s|toy|toys|crib|bib|onesie)\M' THEN
    RETURN 'Sounds like a children''s item (not at launch: federal safety testing).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(soap|soaps|lotion|lotions|balm|balms|salve|salves|cosmetics?|skincare|skin care|lip gloss|scrub)\M' THEN
    RETURN 'Sounds like a skin product (soap, lotion and balms are not at launch).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(seedlings?|plants?|succulents?|cut flowers|bouquets?|nursery)\M' THEN
    RETURN 'Sounds like plants or flowers (not at launch: plant dealer permit).';
  END IF;
  IF p_kind = 'home_food' AND v ~ '\m(meat|beef|pork|chicken|turkey|sausage|boudin|andouille|jerky|bacon|ham|crawfish|shrimp|crab|fish|seafood|oysters?|gumbo|jambalaya|tamales?|meat pies?|cracklins?|plate lunch)\M' THEN
    RETURN 'Home-kitchen food cannot contain meat or fish (needs a health permit).';
  END IF;
  IF p_kind = 'home_food' AND v ~ '\m(canned (vegetables|beans|corn|green beans|okra|tomatoes|meat)|home-canned)\M' THEN
    RETURN 'Home-canned vegetables or meat are not allowed (pickles and acidified foods are).';
  END IF;
  IF p_kind = 'rental' AND v ~ '\m(bounce houses?|bouncy castles?|bouncers?|inflatables?|moonwalks?|water slides?)\M' THEN
    RETURN 'Sounds like an inflatable (bounce houses need state inspection paperwork, coming later).';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_item_text_flag(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_item_text_flag(text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 9. SHO-110 clean-up: rentals drop the stock counts they carry (an item with option lists has its count rolled up
--    from its combinations by trg_shop_items_variant_rollup, so the combinations are cleared and the item row left
--    to the roll-up).
UPDATE public.shop_item_variants v
   SET stock_count = NULL, updated_at = now()
  FROM public.shop_items i
 WHERE i.id = v.item_id AND i.kind = 'rental' AND v.stock_count IS NOT NULL;
UPDATE public.shop_items
   SET stock_count = NULL, updated_at = now()
 WHERE kind = 'rental' AND stock_count IS NOT NULL AND cardinality(option_names) = 0;
