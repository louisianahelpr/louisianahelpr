-- Deep audit 12-03 (Shops), lane sho-05 fixes.
--   1. shops_my_custom_requests RESTATED from 20261207112408: also returns subtype and kind (SHO-343: the buyer's order
--      form says "Pickup only" for goods, never for a service).
--   2. shops_quote_custom_request RESTATED from 20261206213618: the buyer's notice names the day and time the price
--      ends ("Order it by December 23 at 3:10 PM in Shops > Orders.") instead of "It stands for 7 days" (SHO-348).
--   3. SHO-340: at most one unpaid (awaiting_hold) order per buyer and shop. Every order writer supersedes the earlier
--      unpaid page with UPDATE ... RETURNING stripe_checkout_session_id INTO, which errors when it updates more than
--      one row. The shop row is locked only FOR SHARE, so two near-simultaneous orders (two tabs or devices) could
--      each insert one, and every later order with that shop then failed until the 2-hour sweep. With this index the
--      second concurrent insert fails once (the buyer tries again and it supersedes), and the state the writers
--      can't handle never exists. Any duplicates already there are superseded first, keeping the newest.
--   4. SHO-376: shops_mark_handed_over RESTATED from 20261112081213 (newest): a preorder already marked ready can be
--      marked handed over before its ready-by date. MONEY: the 48-hour buyer window (and so the payout) can start
--      earlier for such a preorder only; nothing else changes.
--   5. SHO-366: shop_items_variant_rollup RESTATED from 20261106165310 (its only definition). When an item gets its
--      first option list, its own price and stock are kept (base_price_cents, base_stock_count); when the lists are
--      cleared they come back, instead of the cheapest combination's price and the summed stock staying on the item.
--      A service, rental or download never carries a stock count, so for those the count comes back empty. Items that
--      had options before this keep today's behaviour (nothing saved to restore).
--   6. SHO-375: shops_public_shop RESTATED from 20261203192627 (newest): each item carries 'preorder' (the same fields
--      shops_item_preorders gives a signed-in member), so a signed-out visitor sees "Preorder · ready by" and the goal.
-- MONEY: none moves otherwise. AUTHZ: same callers, same grants. REPLAY-SAFE: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.shops_my_custom_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.created_at DESC)
      FROM (
        SELECT r.created_at, jsonb_build_object(
                 'id', r.id, 'shop_id', r.shop_id, 'shop_name', s.name,
                 'role', CASE WHEN r.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END,
                 'description', r.description, 'wanted_date', r.wanted_date, 'payment_plan', r.payment_plan,
                 -- A quote past its 7 days reads as expired here; shop_custom_request_sweep stores it and tells the buyer.
                 'status', CASE WHEN r.status = 'quoted' AND r.expires_at <= now() THEN 'expired' ELSE r.status END,
                 'quote_cents', r.quote_cents, 'quote_note', r.quote_note, 'ready_from', r.ready_from,
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at,
                 -- CHANGED (SHO-036 review): 'shop_closed' when the shop's close withdrew it.
                 'closed_reason', r.closed_reason,
                 -- CHANGED (SHO-343): the priced kind, so the order form says "Pickup only" for goods and not a service.
                 'subtype', r.subtype,
                 'kind', (SELECT st.kind FROM public.shop_item_subtypes st WHERE st.slug = r.subtype)) AS j
          FROM public.shop_custom_requests r
          JOIN public.shops s ON s.id = r.shop_id
         WHERE (r.buyer_id = v_uid OR s.owner_id = v_uid)
           AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
         ORDER BY r.created_at DESC
         LIMIT 100) x), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_my_custom_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_custom_requests() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_quote_custom_request(p_request_id uuid, p_quote_cents integer, p_note text,
  p_subtype text, p_statements text[], p_ready_from date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  r public.shop_custom_requests%ROWTYPE;
  s public.shops%ROWTYPE;
  v_kind text;
  v_need text[];
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_leak text;
  v_now timestamptz := now();
  v_today date := public.shop_local_today();
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  SELECT * INTO r FROM public.shop_custom_requests WHERE id = p_request_id FOR UPDATE;
  SELECT * INTO s FROM public.shops WHERE id = r.shop_id;
  IF r.id IS NULL OR s.owner_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.hidden_at IS NOT NULL THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501';
  END IF;
  IF public.are_users_blocked(v_uid, r.buyer_id) THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.custom_orders = 'off' OR s.paused THEN
    RAISE EXCEPTION 'custom_orders_off' USING ERRCODE = '55000',
      HINT = 'Turn custom orders on (and your shop back on) before you send a price.';
  END IF;
  -- CHANGED (SHO-322, 12-03): a price the buyer could never pay (no pickup address or no open day) is not sent.
  IF NOT public.shop_takes_custom(s.id) THEN
    RAISE EXCEPTION 'custom_orders_need_setup' USING ERRCODE = '55000',
      HINT = 'Add your pickup address and the days you fill orders on Edit shop before you send a price.';
  END IF;
  IF r.status <> 'requested' THEN
    RAISE EXCEPTION 'request_not_open' USING ERRCODE = '55000', HINT = 'This request has already been answered or closed.';
  END IF;
  IF p_quote_cents IS NULL OR p_quote_cents NOT BETWEEN 100 AND 500000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
  END IF;
  -- CHANGED (SHO-323): the first day the shop can have it ready. NULL (an app version from before this) keeps tomorrow.
  IF p_ready_from IS NOT NULL AND (p_ready_from < v_today + 1 OR p_ready_from > v_today + 90
       OR NOT EXISTS (SELECT 1 FROM public.shop_hours h
                       WHERE h.shop_id = s.id AND h.weekday = extract(dow FROM p_ready_from)::smallint)) THEN
    RAISE EXCEPTION 'invalid_ready_from' USING ERRCODE = '22023',
      HINT = 'Pick the first day you can have it ready, on one of your open days.';
  END IF;
  SELECT st.kind INTO v_kind FROM public.shop_item_subtypes st WHERE st.slug = p_subtype;
  IF v_kind IS NULL OR v_kind NOT IN ('made', 'home_food', 'farm', 'service') THEN
    RAISE EXCEPTION 'invalid_subtype' USING ERRCODE = '22023', HINT = 'Pick what you are making for this order.';
  END IF;
  -- Lead decision 11-06: the same seller statements as listing this kind, checked as shops_attest_item checks them.
  v_need := public.shop_item_required_statements(v_kind, p_subtype);
  IF v_need IS NULL OR p_statements IS NULL
     OR EXISTS (SELECT 1 FROM unnest(p_statements) x WHERE x IS NULL)
     OR (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_statements) x)
        IS DISTINCT FROM (SELECT array_agg(DISTINCT y ORDER BY y) FROM unnest(v_need) y) THEN
    RAISE EXCEPTION 'attestation_incomplete' USING ERRCODE = '22023',
      HINT = 'Tick every statement for this kind of order.';
  END IF;
  IF v_kind = 'home_food' THEN
    IF NOT EXISTS (SELECT 1 FROM public.shop_cottage_confirmations c
                    WHERE c.owner_id = v_uid AND c.limit_year = public.shop_cottage_year()) THEN
      RAISE EXCEPTION 'cottage_confirmation_required' USING ERRCODE = '22023';
    END IF;
    -- S033 follow-up: the price itself must fit under the limit, not only the sales so far.
    IF public.shop_cottage_would_reach(v_uid, p_quote_cents) THEN
      RAISE EXCEPTION 'cottage_cap_reached' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF char_length(COALESCE(v_note, '')) > 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Keep the note under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(COALESCE(v_note, ''));
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;

  UPDATE public.shop_custom_requests
     SET status = 'quoted', quote_cents = p_quote_cents, quote_note = v_note, subtype = p_subtype,
         ready_from = p_ready_from,
         statements = (SELECT array_agg(DISTINCT y ORDER BY y) FROM unnest(v_need) y), statements_at = v_now,
         quoted_at = v_now, expires_at = v_now + interval '7 days', updated_at = v_now
   WHERE id = r.id;
  PERFORM public.declutter_notify(r.buyer_id, 'info', 'Your custom order has a price',
    -- CHANGED (SHO-348): the day and time the price ends, in Louisiana time, instead of "It stands for 7 days".
    format('%s sent a price of %s for your custom order%s. Order it by %s in Shops > Orders.', s.name,
           to_char(p_quote_cents / 100.0, 'FM$999,990.00'),
           CASE WHEN p_ready_from IS NULL THEN '' ELSE ', ready from ' || to_char(p_ready_from, 'FMMonth FMDD') END,
           to_char((v_now + interval '7 days') AT TIME ZONE 'America/Chicago', 'FMMonth FMDD "at" FMHH12:MI AM')),
    '/shops/orders', v_uid);
  RETURN jsonb_build_object('request_id', r.id, 'status', 'quoted', 'quote_cents', p_quote_cents,
    'subtype', p_subtype, 'ready_from', p_ready_from, 'expires_at', v_now + interval '7 days');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) TO authenticated, service_role;

-- SHO-340: clear any duplicate unpaid pages (the newest stays), then allow only one.
UPDATE public.shop_orders o SET status = 'superseded', close_reason = 'superseded', closed_at = now()
 WHERE o.status = 'awaiting_hold'
   AND EXISTS (SELECT 1 FROM public.shop_orders n
                WHERE n.status = 'awaiting_hold' AND n.buyer_id = o.buyer_id AND n.seller_id = o.seller_id
                  AND (n.created_at, n.id) > (o.created_at, o.id));
CREATE UNIQUE INDEX IF NOT EXISTS shop_orders_one_awaiting_hold_per_pair
  ON public.shop_orders (buyer_id, seller_id) WHERE status = 'awaiting_hold';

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
  -- CHANGED (SHO-376): a preorder already marked ready (allowed from 14 days before ready-by) can be handed over from
  -- that tap: a buyer who collects early otherwise left the shop's money waiting until ready-by + 48 hours. The buyer's
  -- 48-hour window still runs from this tap. Every other order still waits for its ready date.
  IF public.shop_local_today() < o.ready_date
     AND NOT (o.preorder_item_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.shop_handovers x WHERE x.order_id = o.id AND x.ready_at IS NOT NULL)) THEN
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
  ON CONFLICT (order_id) DO UPDATE SET shop_confirmed_at = now()
   WHERE public.shop_handovers.shop_confirmed_at IS NULL AND public.shop_handovers.confirmed_at IS NULL;
  -- S017 (Shops audit 11-12): a service is "done" ("It's done" / "Something's wrong"), a shop delivery "delivered".
  PERFORM public.declutter_notify(o.buyer_id, 'payment',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says the work is done' ELSE 'The shop says you have your order' END,
    CASE
      WHEN public.shop_order_is_service(o.id) THEN
        format('The shop marked your order for %s as done. If it is, tap "It''s done". If something''s wrong, tap "Something''s wrong" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'shop_delivers' THEN
        format('The shop marked your order for %s as delivered. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
      ELSE
        format('The shop marked your order for %s as handed over. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'marked', 'order_id', o.id);
END;
$fn$;

-- SHO-366: the item's own price and stock while it has option lists.
ALTER TABLE public.shop_items ADD COLUMN IF NOT EXISTS base_price_cents integer;
ALTER TABLE public.shop_items ADD COLUMN IF NOT EXISTS base_stock_count integer;
ALTER TABLE public.shop_items ADD COLUMN IF NOT EXISTS options_base_saved boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.shop_items_variant_rollup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_min integer;
  v_unlimited boolean;
  v_sum bigint;
BEGIN
  IF cardinality(NEW.option_names) = 0 THEN
    -- CHANGED (SHO-366): the lists were just cleared: the item's own price (and stock) come back.
    IF cardinality(COALESCE(OLD.option_names, '{}'::text[])) > 0 AND NEW.options_base_saved THEN
      NEW.price_cents := COALESCE(NEW.base_price_cents, NEW.price_cents);
      NEW.stock_count := CASE WHEN NEW.kind IN ('service', 'rental', 'digital') THEN NULL ELSE NEW.base_stock_count END;
      NEW.base_price_cents := NULL;
      NEW.base_stock_count := NULL;
      NEW.options_base_saved := false;
    END IF;
    RETURN NEW;
  END IF;
  -- CHANGED (SHO-366): the first option list: keep the item's own price and stock before the roll-up replaces them.
  IF cardinality(COALESCE(OLD.option_names, '{}'::text[])) = 0 AND NOT NEW.options_base_saved THEN
    NEW.base_price_cents := OLD.price_cents;
    NEW.base_stock_count := OLD.stock_count;
    NEW.options_base_saved := true;
  END IF;
  SELECT min(v.price_cents), bool_or(v.stock_count IS NULL), sum(v.stock_count)
    INTO v_min, v_unlimited, v_sum
    FROM public.shop_item_variants v WHERE v.item_id = NEW.id AND v.active;
  IF v_min IS NOT NULL THEN
    NEW.price_cents := v_min;
    NEW.stock_count := CASE WHEN v_unlimited THEN NULL ELSE least(v_sum, 9999)::integer END;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_items_variant_rollup() FROM PUBLIC, anon, authenticated;

-- SHO-375: the public page's items say when they are preorders.
CREATE OR REPLACE FUNCTION public.shops_public_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_s public.shops%ROWTYPE;
BEGIN
  IF p_shop_id IS NULL OR NOT public.shop_link_visible(p_shop_id) THEN
    -- NEW (S044): a PAUSED shop that is otherwise link-visible (the switch is on, not hidden, not a hidden test
    -- shop, the owner in good standing) answers its name and paused = true, nothing else, so a guest with a
    -- shared link reads "<Shop> is paused for now" instead of "not found". Every other refusal stays NULL.
    IF p_shop_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.feature_switches f
                    WHERE f.key = 'shops' AND f.audience IN ('testers', 'everyone'))
       AND public.shop_state_ok(p_shop_id) THEN
      SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id AND paused;
      IF FOUND THEN
        RETURN jsonb_build_object('id', v_s.id, 'name', v_s.name, 'paused', true);
      END IF;
    END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'group_label', (SELECT c.group_label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    'badges', public.shop_badges(v_s.id),
    -- CHANGED (Shops H9, Q2207): the SHOP's own rating from its buyers' reviews, only at 3 or more reviews
    -- (shop_review_rating returns no average below that), never the owner's person rating.
    'rating', (SELECT rr.rating FROM public.shop_review_rating(v_s.id) rr),
    'review_count', (SELECT CASE WHEN rr.rating IS NULL THEN 0 ELSE rr.review_count END FROM public.shop_review_rating(v_s.id) rr),
    -- NEW (Social pages, 12-03): only while the shop is open (shop_link_visible already refuses a hidden or
    -- paused shop; said again here so a later change to that rule cannot show them).
    -- NEW (SHO-172): whether the shop takes custom orders now (the member page's own rule, shop_takes_custom), so
    -- the link page can say "Takes custom orders: sign up to ask".
    'takes_custom', public.shop_takes_custom(v_s.id),
    -- NEW (SHO-170): the same public buyer reviews a member reads (shops_shop_reviews: buyer side, shop_review_public,
    -- newest 100), as stars, words and date only: no id, no reviewer, no name.
    'reviews', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('stars', x.stars, 'comment', x.comment, 'created_at', x.created_at)
                       ORDER BY x.created_at DESC, x.id)
        FROM (SELECT r.id, r.stars, r.comment, r.created_at FROM public.shop_reviews r
               WHERE r.shop_id = v_s.id AND r.reviewer_side = 'buyer' AND public.shop_review_public(r.id)
               ORDER BY r.created_at DESC, r.id LIMIT 100) x), '[]'::jsonb),
    'links', CASE WHEN NOT v_s.paused AND v_s.hidden_at IS NULL
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'items', CASE WHEN v_s.offers_selling THEN COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', i.id,
                        'kind', i.kind,
                        'subtype', i.subtype,
                        'status', 'live',
                        'title', i.title,
                        'description', i.description,
                        'price_cents', i.price_cents,
                        'lead_time_days', i.lead_time_days,
                        'stock_count', i.stock_count,
                        -- NEW (S2-038): the item has option lists, so price_cents is its lowest option ("From $18").
                        'has_options', cardinality(i.option_names) > 0,
                        'home_kitchen', i.kind = 'home_food',
                        -- NEW (SHO-375, also SHO-171): a signed-out visitor sees that an item is a preorder (ready-by, goal, how many
                        -- ordered, still open), as shops_item_preorders gives a signed-in member.
                        'preorder', CASE WHEN i.preorder_ready_by IS NULL THEN NULL ELSE jsonb_build_object(
                          'item_id', i.id, 'ready_by', i.preorder_ready_by, 'goal', i.preorder_goal::integer,
                          'goal_by', i.preorder_goal_by, 'cap', i.preorder_cap::integer,
                          'ordered', public.shop_preorder_units(i.id, true),
                          'goal_met', i.preorder_goal_met_at IS NOT NULL, 'goal_missed', i.preorder_goal_missed_at IS NOT NULL,
                          'moved', i.preorder_moved_at IS NOT NULL,
                          'open', (i.preorder_goal_missed_at IS NULL AND i.preorder_ready_by > public.shop_local_today()
                                   AND (i.preorder_goal_by IS NULL OR i.preorder_goal_by >= public.shop_local_today())
                                   AND (i.preorder_cap IS NULL OR public.shop_preorder_units(i.id, false) < i.preorder_cap))) END,
                        'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                                     ORDER BY ph.position)
                                              FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
                      ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
                 FROM public.shop_items i
                WHERE i.shop_id = v_s.id AND i.status = 'live'), '[]'::jsonb)
             ELSE '[]'::jsonb END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_public_shop(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shops_public_shop(uuid) TO anon, authenticated, service_role;
