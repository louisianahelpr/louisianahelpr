-- Shops audit (deep audit 12-03), admin and custom requests:
--   SHO-454  Hide shop says how many orders and how much money: shops_admin_reported adds open_charged_count,
--            open_charged_cents and waiting_count on a 'shop' row, and shops_admin_set_hidden answers
--            {hidden, refunded, closed} instead of a bare boolean.
--   SHO-336  A custom request can be reported (reported_type 'shop_custom_request'): the shop reports the buyer's
--            words, the buyer reports the shop's price note. No review before it shows (owner rule: admins act on reports).
--   SHO-334  shops_my_custom_requests adds buyer_first_name for the shop's side, under shops_talk_view's name rule.
-- RESTATED FROM THE NEWEST CREATE, checked by name, verbatim but for the lines marked with their id:
--   shops_admin_set_hidden          from 20261206204013
--   shops_admin_reported            from 20261217022409
--   report_message_party_and_copy   from 20261112094500
--   notify_reporter_report_outcome  from 20261112094500
--   reports_reported_type_check     from 20261112094500
--   shops_my_custom_requests        from 20261217021244
-- REPLAY-SAFE: the two return-type changes DROP FUNCTION IF EXISTS first; the rest CREATE OR REPLACE. Grants as before.
-- MONEY: none changed. Which orders a hide refunds or closes, and for how much, is the same code; it only answers
-- with the counts it already kept. The dialog's amount is shop_refund_amounts, the sum the refund itself writes.
-- Proof: src/test/pglite/sho454HideCountsAndRequestReport.pglite.mjs (3x; NEW_MIGRATION=skip red).

DROP FUNCTION IF EXISTS public.shops_admin_set_hidden(uuid, boolean, text);
CREATE OR REPLACE FUNCTION public.shops_admin_set_hidden(p_shop_id uuid, p_hidden boolean, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  v_refunded integer := 0;
  v_closed integer := 0;
  v_fee integer := 0;
  v_was_hidden boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_hidden IS NULL THEN
    RAISE EXCEPTION 'invalid_hidden' USING ERRCODE = '22023';
  END IF;
  IF p_hidden AND (p_reason IS NULL OR char_length(btrim(p_reason)) < 3) THEN
    RAISE EXCEPTION 'hide_reason_required' USING ERRCODE = '22023';
  END IF;
  SELECT owner_id, hidden_at IS NOT NULL INTO v_owner, v_was_hidden FROM public.shops WHERE id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_owner = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops
     SET hidden_at = CASE WHEN p_hidden THEN now() END,
         hidden_by = CASE WHEN p_hidden THEN v_uid END,
         hidden_reason = CASE WHEN p_hidden THEN left(btrim(p_reason), 500) END,
         updated_at = now()
   WHERE id = p_shop_id;
  -- S001 (Shops audit 11-12, High; spec L75 "open orders refunded IN FULL"): hiding a shop ends every open order.
  --   * charged (accepted + captured): refunded in full as 'shop_removed' (the shop pays the card cost, like its own
  --     cancel: shop_refund_fee_policy), closed admin_refunded; the buyer is told (and emailed: "Order refunded").
  --   * waiting for an answer (held) or for its page (awaiting_hold): declined / closed, so no charge is ever made and
  --     the hold goes back (shop_holds_to_release; a late page is cancel_hold in shop_mark_order_held).
  --   * accepted but still being charged, or refunded by hand in Stripe: shop_lock_open_charged_order refuses, so the
  --     whole hide is refused with its words ("try again in a few minutes" / "our team decides it"): an order is never
  --     left open on a hidden shop, and nothing is refunded twice.
  -- Handed-over orders are final and stay as they are. Every hide runs it (a repeat hide finds nothing open, so it is
  -- idempotent, and it also closes an order left open on a shop hidden before this migration); an unhide does not.
  IF p_hidden THEN
    FOR c IN SELECT so.id FROM public.shop_orders so
              WHERE so.shop_id = p_shop_id AND so.status = 'accepted' ORDER BY so.id
    LOOP
      o := public.shop_lock_open_charged_order(c.id, true);
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'admin_refunded', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'shop_removed', left(btrim(p_reason), 500));
      -- The stock it took at accept goes back, as on the shop's own cancel (review note).
      PERFORM public.shop_return_stock(o.id);
      v_refunded := v_refunded + 1;
      v_fee := v_fee + CASE WHEN r.fee_policy = 'full_shop_pays_fee' THEN r.card_fee_cents ELSE 0 END;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
        format('This shop is no longer on Louisiana Helpr, so your order for %s is cancelled and $%s is on its way back to your card. Card refunds usually show up in 5 to 10 business days.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
    END LOOP;
    FOR c IN SELECT so.id, so.buyer_id, so.seller_id, so.status FROM public.shop_orders so
              WHERE so.shop_id = p_shop_id AND so.status IN ('held', 'awaiting_hold') ORDER BY so.id FOR UPDATE
    LOOP
      UPDATE public.shop_orders
         SET status = CASE WHEN c.status = 'held' THEN 'declined' ELSE 'cancelled' END,
             close_reason = CASE WHEN c.status = 'held' THEN 'declined' ELSE 'order_closed' END,
             closed_at = now()
       WHERE id = c.id AND status = c.status;
      v_closed := v_closed + 1;
      IF c.status = 'held' THEN
        PERFORM public.declutter_notify(c.buyer_id, 'info', 'Order cancelled',
          'This shop is no longer on Louisiana Helpr, so your order is cancelled. Nothing was charged and the hold on your card is released.',
          '/shops/orders?order=' || c.id::text, c.seller_id);
      END IF;
    END LOOP;
    IF v_refunded + v_closed > 0 THEN
      PERFORM public.declutter_notify(v_owner, 'warning', 'Open orders closed',
        format('Louisiana Helpr hid your shop, so its open orders were closed: %s refunded to the buyers in full and %s not charged.', v_refunded, v_closed)
          || CASE WHEN v_fee > 0 THEN format(' The $%s card cost comes out of your next payout.', to_char(v_fee / 100.0, 'FM999990.00')) ELSE '' END,
        '/shops/mine', NULL);
    END IF;
  END IF;
  -- SHO-041 (deep audit 12-03): the owner is always told. A hide (of a shop that was showing) says why, with or
  -- without open orders; a Show again says so. /shops/mine shows the hide and its reason too (ShopEditNotices).
  IF p_hidden AND NOT v_was_hidden THEN
    PERFORM public.declutter_notify(v_owner, 'warning', 'Your shop is hidden',
      format('Louisiana Helpr hid your shop. Why: %s. You can still fix its details on My shop. Contact support if you think this is a mistake.',
             rtrim(left(btrim(p_reason), 500), '.')),
      '/shops/mine', NULL);
  ELSIF NOT p_hidden AND v_was_hidden THEN
    PERFORM public.declutter_notify(v_owner, 'info', 'Your shop is showing again',
      'Louisiana Helpr shows your shop again. Buyers can find it and order.',
      '/shops/mine', NULL);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE WHEN p_hidden THEN 'shop_hidden' ELSE 'shop_unhidden' END, 'shop', p_shop_id::text,
          jsonb_build_object('reason', p_reason, 'orders_refunded', v_refunded, 'orders_closed', v_closed));
  -- SHO-454: what the hide did, for the admin's confirmation.
  RETURN jsonb_build_object('hidden', p_hidden, 'refunded', v_refunded, 'closed', v_closed);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_set_hidden(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_set_hidden(uuid, boolean, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.shops_admin_reported(uuid[]);
CREATE OR REPLACE FUNCTION public.shops_admin_reported(p_ids uuid[])
 RETURNS TABLE(reported_id uuid, kind text, shop_id uuid, owner_id uuid, label text, status text, shop_hidden boolean,
               is_seed boolean, instagram_url text, facebook_url text, tiktok_url text,
               open_charged_count integer, open_charged_cents bigint, waiting_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_feature('shops');
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, 'shop'::text, s.id, s.owner_id, s.name,
           CASE WHEN s.hidden_at IS NOT NULL THEN 'hidden' WHEN s.paused THEN 'paused' ELSE 'open' END,
           s.hidden_at IS NOT NULL,
           (COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = s.owner_id AND p.is_seed IS TRUE)
            -- NEW (SHO-470): test_accounts rows and fixture or reserved emails too.
            OR public.is_test_subject(s.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url,
           -- SHO-454: what hiding this shop would refund (shop_refund_amounts, the sum shop_write_refund writes) and cancel.
           ch.n, ch.cents,
           (SELECT count(*)::integer FROM public.shop_orders w WHERE w.shop_id = s.id AND w.status IN ('held', 'awaiting_hold'))
      FROM public.shops s
      CROSS JOIN LATERAL (
        SELECT count(*)::integer AS n, COALESCE(sum(ra.refund_cents), 0)::bigint AS cents
          FROM public.shop_orders so
          CROSS JOIN LATERAL public.shop_refund_amounts(so.id, 'shop_removed') ra
         WHERE so.shop_id = s.id AND so.status = 'accepted') ch
     WHERE s.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    SELECT i.id, 'shop_item'::text, i.shop_id, i.owner_id, i.title, i.status,
           s.hidden_at IS NOT NULL,
           (COALESCE(i.is_seed, false) OR COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = i.owner_id AND p.is_seed IS TRUE)
            -- NEW (SHO-470)
            OR public.is_test_subject(i.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url, 0, 0::bigint, 0
      FROM public.shop_items i
      JOIN public.shops s ON s.id = i.shop_id
     WHERE i.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    -- Q1947: a reported shop-chat message. owner_id is the person who wrote it (the queue's subject); label the shop's
    -- name; status which side wrote it ('buyer' or 'shop').
    SELECT m.id, 'shop_talk_message'::text, s.id, m.sender_id, s.name, m.sender_side,
           s.hidden_at IS NOT NULL,
           (COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id IN (t.buyer_id, s.owner_id) AND p.is_seed IS TRUE)
            -- NEW (SHO-470): both chat parties.
            OR public.is_test_subject(t.buyer_id) OR public.is_test_subject(s.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url, 0, 0::bigint, 0
      FROM public.shop_talk_messages m
      JOIN public.shop_talks t ON t.id = m.talk_id
      JOIN public.shops s ON s.id = t.shop_id
     WHERE m.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    -- SHO-336: a reported custom request. Two rows, one per side's words: status 'buyer' is what the buyer asked for,
    -- 'shop' is the shop's price note; owner_id is who wrote it. The queue takes the side its reporter is not on.
    SELECT cr.id, 'shop_custom_request'::text, s.id, w.writer, s.name, w.side,
           s.hidden_at IS NOT NULL,
           (COALESCE(cr.is_seed, false) OR COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id IN (cr.buyer_id, s.owner_id) AND p.is_seed IS TRUE)
            OR public.is_test_subject(cr.buyer_id) OR public.is_test_subject(s.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url, 0, 0::bigint, 0
      FROM public.shop_custom_requests cr
      JOIN public.shops s ON s.id = cr.shop_id
      CROSS JOIN LATERAL (VALUES ('buyer'::text, cr.buyer_id), ('shop'::text, s.owner_id)) w(side, writer)
     WHERE cr.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
     LIMIT 500;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_reported(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_reported(uuid[]) TO authenticated, service_role;

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_reported_type_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_reported_type_check
  CHECK (reported_type = ANY (ARRAY['job'::text, 'message'::text, 'user'::text, 'support'::text, 'review'::text, 'application'::text, 'declutter_item'::text, 'declutter_wanted'::text, 'declutter_question'::text, 'declutter_answer'::text, 'declutter_review'::text, 'shop'::text, 'shop_item'::text, 'shop_talk_message'::text, 'home_listing'::text, 'home_talk_message'::text, 'shop_review'::text, 'shop_custom_request'::text]));

CREATE OR REPLACE FUNCTION public.report_message_party_and_copy()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  m public.messages%ROWTYPE;
  w public.declutter_wanted%ROWTYPE;
  q public.declutter_questions%ROWTYPE;
  it public.declutter_items%ROWTYPE;
  dr public.declutter_reviews%ROWTYPE;
  dro public.declutter_orders%ROWTYPE;
  sh public.shops%ROWTYPE;
  si public.shop_items%ROWTYPE;
  stm public.shop_talk_messages%ROWTYPE;
  stt public.shop_talks%ROWTYPE;
  v_stm_side text;
  hl public.rental_listings%ROWTYPE;
  htm public.home_talk_messages%ROWTYPE;
  htt public.home_talks%ROWTYPE;
  v_htm_side text;
  shr public.shop_reviews%ROWTYPE;
  sho public.shop_orders%ROWTYPE;
  scr public.shop_custom_requests%ROWTYPE;
BEGIN
  -- SHO-336: a custom request. Only its two sides report it, and only the other side's words: the shop's owner reports
  -- what the buyer asked for, the buyer reports the shop's price note (there is none before a price). Anything else
  -- reads as not found. The copy keeps the shop's name, which side wrote it and the words; never a person's name.
  IF NEW.reported_type = 'shop_custom_request' THEN
    SELECT * INTO scr FROM public.shop_custom_requests WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO sh FROM public.shops WHERE id = scr.shop_id;
    END IF;
    IF scr.id IS NULL OR sh.id IS NULL
       OR (NOT public.is_server_context()
           AND NEW.reporter_id IS DISTINCT FROM scr.buyer_id AND NEW.reporter_id IS DISTINCT FROM sh.owner_id)
       OR (NEW.reporter_id IS NOT DISTINCT FROM scr.buyer_id AND NULLIF(btrim(COALESCE(scr.quote_note, '')), '') IS NULL) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    NEW.reported_content := left(concat_ws(E'\n', 'Shop: ' || sh.name,
      CASE WHEN NEW.reporter_id IS NOT DISTINCT FROM scr.buyer_id THEN 'The shop''s price note: ' || scr.quote_note
           ELSE 'The buyer''s request: ' || scr.description END), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (Q1948, 20261112094500): a Shops review. A member reports only a review they could be shown: public by
  -- shop_review_public (not removed; handed over 14+ days ago or both sides reviewed; a test review hidden under the
  -- seed switch): a BUYER's review on a shop they can see (shop_visible_to; members are shown only buyer reviews), or
  -- the review written ABOUT them (the shop's review of a buyer reaches only that buyer, via Download My Data). Never your own words.
  -- Anything else reads as not found. The copy keeps the stars and the words; never a name.
  IF NEW.reported_type = 'shop_review' THEN
    SELECT * INTO shr FROM public.shop_reviews WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO sho FROM public.shop_orders WHERE id = shr.order_id;
    END IF;
    IF shr.id IS NULL OR sho.id IS NULL
       OR (NOT public.is_server_context()
           AND NOT (public.shop_review_public(shr.id)
                    AND (shr.reviewee_id IS NOT DISTINCT FROM NEW.reporter_id
                         OR (shr.reviewer_side = 'buyer' AND public.shop_visible_to(shr.shop_id, NEW.reporter_id))))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() AND NEW.reporter_id IS NOT DISTINCT FROM shr.reviewer_id THEN
      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
    END IF;
    NEW.reported_content := left(concat_ws(': ', shr.stars || CASE WHEN shr.stars = 1 THEN ' star' ELSE ' stars' END,
                                           NULLIF(btrim(COALESCE(shr.comment, '')), '')), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (Homes messages, A-H1 / Q2209, 20261106191100): a message in a Homes thread (home_talk_messages). Only a
  -- side of that thread reports it (the member, or the listing's owner, by home_talk_side), and only the other side's
  -- message, never your own. Anything else reads as not found. The 'rentals' switch must be on for the reporter (the
  -- thread is behind it). The copy keeps the listing's headline, which side wrote it and the words; never a name.
  IF NEW.reported_type = 'home_talk_message' THEN
    SELECT * INTO htm FROM public.home_talk_messages WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO htt FROM public.home_talks WHERE id = htm.talk_id;
      SELECT * INTO hl FROM public.rental_listings WHERE id = htt.listing_id;
    END IF;
    IF htm.id IS NULL OR htt.id IS NULL OR hl.id IS NULL THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() THEN
      v_htm_side := public.home_talk_side(htt.id, NEW.reporter_id);
      IF v_htm_side IS NULL OR NOT public.feature_enabled_for('rentals') THEN
        RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
      END IF;
      IF v_htm_side = htm.sender_side THEN
        RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
      END IF;
    END IF;
    NEW.reported_content := left(concat_ws(E'\n',
      CASE WHEN hl.kind = 'sale' THEN 'Home for sale: ' ELSE 'Home for rent: ' END || hl.headline,
      CASE WHEN htm.sender_side = 'owner' THEN 'From the owner: ' ELSE 'From the member: ' END || htm.body), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (Homes report, audit 11-05 A-H2, Q2187, 20261106165850): a Homes listing (rental_listings, for rent or for
  -- sale). A member reports only a listing they could be shown: the 'rentals' switch is on for them and the listing
  -- passes rentals_listing_visible (live, not expired, on an approved property, a sale listing's owner still
  -- ID-verified, the owner not banned). Anything else reads as not found (this runs as the definer, and the copy is
  -- readable by its reporter). Never your own: the lister can't report their own listing.
  IF NEW.reported_type = 'home_listing' THEN
    SELECT * INTO hl FROM public.rental_listings WHERE id = NEW.reported_id;
    IF hl.id IS NULL
       OR (NOT public.is_server_context()
           AND (NOT public.feature_enabled_for('rentals') OR NOT public.rentals_listing_visible(hl.id))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() AND NEW.reporter_id IS NOT DISTINCT FROM hl.owner_id THEN
      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
    END IF;
    NEW.reported_content := left(concat_ws(E'\n',
      CASE WHEN hl.kind = 'sale' THEN 'Home for sale: ' ELSE 'Home for rent: ' END || hl.headline,
      NULLIF(btrim(COALESCE(hl.description, '')), '')), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (Q1947, Shops messages, 20261105225245): a message in a shop chat (shop_talk_messages). Only a side of
  -- that chat reports it (the member, or the shop's owner, by shop_talk_side), and only the other side's message, never
  -- your own. Anything else reads as not found. The copy keeps the shop's name, who wrote it and the words.
  IF NEW.reported_type = 'shop_talk_message' THEN
    SELECT * INTO stm FROM public.shop_talk_messages WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO stt FROM public.shop_talks WHERE id = stm.talk_id;
      SELECT * INTO sh FROM public.shops WHERE id = stt.shop_id;
    END IF;
    IF stm.id IS NULL OR stt.id IS NULL OR sh.id IS NULL THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() THEN
      v_stm_side := public.shop_talk_side(stt.id, NEW.reporter_id);
      IF v_stm_side IS NULL THEN
        RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
      END IF;
      IF v_stm_side = stm.sender_side THEN
        RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
      END IF;
    END IF;
    NEW.reported_content := left(concat_ws(E'\n', 'Shop: ' || sh.name,
      CASE WHEN stm.sender_side = 'shop' THEN 'From the shop: ' ELSE 'From the shopper: ' END || stm.body), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (Shops H2, audit 11-05): a shop or a shop item. A member reports only one they could be shown: the shop
  -- passes shop_state_ok (not hidden by an admin, the owner in good standing, a test shop hidden from members under
  -- the seed switch), and an item is also live. Anything else reads as not found (this runs as the definer, and the
  -- copy is readable by its reporter). Never your own: the shop's owner can't report their own shop or item.
  IF NEW.reported_type IN ('shop', 'shop_item') THEN
    IF NEW.reported_type = 'shop_item' THEN
      SELECT * INTO si FROM public.shop_items WHERE id = NEW.reported_id;
      IF FOUND THEN
        SELECT * INTO sh FROM public.shops WHERE id = si.shop_id;
      END IF;
    ELSE
      SELECT * INTO sh FROM public.shops WHERE id = NEW.reported_id;
    END IF;
    IF sh.id IS NULL OR (NEW.reported_type = 'shop_item' AND si.id IS NULL)
       OR (NOT public.is_server_context()
           AND (NOT public.shop_state_ok(sh.id)
                OR (NEW.reported_type = 'shop_item' AND si.status IS DISTINCT FROM 'live'))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() AND NEW.reporter_id IS NOT DISTINCT FROM sh.owner_id THEN
      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
    END IF;
    NEW.reported_content := left(CASE WHEN NEW.reported_type = 'shop_item'
      THEN concat_ws(E'\n', 'Item: ' || si.title, 'Price: $' || to_char(si.price_cents / 100.0, 'FM999990.00'),
                     NULLIF(btrim(COALESCE(si.description, '')), ''), 'Shop: ' || sh.name)
      ELSE concat_ws(E'\n', 'Shop: ' || sh.name, NULLIF(btrim(COALESCE(sh.about, '')), '')) END, 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (A3-75): a Declutter review. A member reports only a review they could be shown, by declutter_visible_reviews'
  -- rule (20261021023530, restated in this file): not removed, and the order was handed over 14+ days ago or both sides
  -- have reviewed (the blind rule: until then even its subject can't read it); a test account's review stays hidden
  -- from others under the seed switch. Anything else reads as not found (this runs as the definer, and the copy is
  -- readable by its reporter). Never your own words: the reviewer can't report their own review.
  IF NEW.reported_type = 'declutter_review' THEN
    SELECT * INTO dr FROM public.declutter_reviews WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO dro FROM public.declutter_orders WHERE id = dr.order_id;
    END IF;
    IF dr.id IS NULL OR dro.id IS NULL
       OR (NOT public.is_server_context()
           AND (dr.removed_at IS NOT NULL
                OR NOT (dr.reviewer_id IS NOT DISTINCT FROM NEW.reporter_id
                        OR dro.handed_over_at <= now() - interval '14 days'
                        OR (SELECT count(*) FROM public.declutter_reviews r2 WHERE r2.order_id = dr.order_id) = 2)
                OR NOT (dr.reviewee_id IS NOT DISTINCT FROM NEW.reporter_id OR dr.is_seed IS NOT TRUE
                        OR NOT (SELECT public.seed_hidden_from_caller())))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context() AND NEW.reporter_id IS NOT DISTINCT FROM dr.reviewer_id THEN
      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
    END IF;
    NEW.reported_content := left(concat_ws(': ', dr.stars || CASE WHEN dr.stars = 1 THEN ' star' ELSE ' stars' END,
                                           NULLIF(btrim(COALESCE(dr.comment, '')), '')), 4000);
    RETURN NEW;
  END IF;
  -- CHANGED (B48): a Declutter question or its answer. A member reports only one they could be shown (not removed, on
  -- an item they can read: the seller's own, a live or reserved one, or one they bought), restated from the questions
  -- row policy and the items read policy (20261030080020), since this runs as the definer. Anything else reads as not
  -- found: the copy is readable by its reporter and would otherwise read out a removed question. An answer report
  -- needs an answer. Never your own words: the asker can't report the question, the seller can't report the answer.
  IF NEW.reported_type IN ('declutter_question', 'declutter_answer') THEN
    SELECT * INTO q FROM public.declutter_questions WHERE id = NEW.reported_id;
    IF FOUND THEN
      SELECT * INTO it FROM public.declutter_items WHERE id = q.item_id;
    END IF;
    IF q.id IS NULL OR it.id IS NULL
       OR (NOT public.is_server_context()
           AND (q.removed_at IS NOT NULL
                OR NOT (it.seller_id = NEW.reporter_id
                        OR (it.status IN ('live', 'reserved') AND NOT it.seller_hidden
                            AND (NOT it.is_seed OR NOT (SELECT public.seed_hidden_in_discovery())))
                        OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                                    WHERE c.item_id = it.id AND c.buyer_id = NEW.reporter_id AND c.status = 'paid')))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NEW.reported_type = 'declutter_answer' AND q.answer IS NULL THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    IF NOT public.is_server_context()
       AND ((NEW.reported_type = 'declutter_question' AND NEW.reporter_id IS NOT DISTINCT FROM q.asker_id)
            OR (NEW.reported_type = 'declutter_answer' AND NEW.reporter_id IS NOT DISTINCT FROM it.seller_id)) THEN
      RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
    END IF;
    NEW.reported_content := left(concat_ws(E'\n', 'Question: ' || q.question, 'Answer: ' || q.answer), 4000);
    RETURN NEW;
  END IF;
  IF NEW.reported_type = 'declutter_wanted' THEN
    SELECT * INTO w FROM public.declutter_wanted WHERE id = NEW.reported_id;
    IF NOT FOUND
       OR (NOT public.is_server_context()
           AND (NOT w.public OR w.removed_at IS NOT NULL OR w.user_id = NEW.reporter_id
                OR (w.is_seed IS TRUE AND (SELECT public.seed_hidden_from_caller())))) THEN
      RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
    END IF;
    NEW.reported_content := left(w.what, 4000);
    RETURN NEW;
  END IF;
  IF NEW.reported_type IS DISTINCT FROM 'message' THEN
    NEW.reported_content := NULL;
    RETURN NEW;
  END IF;
  SELECT * INTO m FROM public.messages WHERE id = NEW.reported_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- L6: only someone in the conversation reports its message.
  IF NOT public.is_server_context()
     AND NEW.reporter_id IS DISTINCT FROM m.sender_id
     AND NEW.reporter_id IS DISTINCT FROM m.receiver_id THEN
    RAISE EXCEPTION 'report_not_allowed' USING ERRCODE = '42501';
  END IF;
  NEW.reported_content := left(concat_ws(E'\n',
    NULLIF(m.content, ''),
    CASE WHEN m.attachment_url IS NOT NULL THEN 'Attachment: ' || m.attachment_url END), 4000);
  RETURN NEW;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.report_message_party_and_copy() TO service_role;

CREATE OR REPLACE FUNCTION public.notify_reporter_report_outcome()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_noun text;
  v_case text;
BEGIN
  BEGIN
    IF NEW.reporter_id IS NULL OR NEW.reported_type = 'support' THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = NEW.reporter_id)
       OR public.is_test_subject(NEW.reporter_id)
       OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.reporter_id AND p.is_seed IS TRUE) THEN
      RETURN NULL;
    END IF;
    -- Dismissed because the member or job is gone: no one reviewed it.
    IF NEW.status = 'dismissed' AND NEW.reported_id IS NOT NULL AND (
         -- The profile, not auth.users: account deletion removes the profile first and that delete is what
         -- dismisses the report, while the auth row may still exist inside the same transaction.
         (NEW.reported_type = 'user'
           AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.reported_id))
         OR (NEW.reported_type = 'job' AND NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = NEW.reported_id))
       ) THEN
      RETURN NULL;
    END IF;

    v_noun := CASE NEW.reported_type
      WHEN 'job' THEN 'a job'
      WHEN 'user' THEN 'a member'
      WHEN 'message' THEN 'a message'
      WHEN 'review' THEN 'a review'
      WHEN 'application' THEN 'an application'
      WHEN 'declutter_item' THEN 'a listing'
      WHEN 'declutter_wanted' THEN 'a Wanted post'
      WHEN 'declutter_question' THEN 'a question'
      WHEN 'declutter_answer' THEN 'an answer'
      WHEN 'declutter_review' THEN 'a review'
      WHEN 'shop' THEN 'a shop'
      WHEN 'shop_item' THEN 'a shop item'
      WHEN 'shop_talk_message' THEN 'a message'
      WHEN 'home_listing' THEN 'a home listing'
      WHEN 'home_talk_message' THEN 'a message'
      WHEN 'shop_review' THEN 'a review'
      WHEN 'shop_custom_request' THEN 'a custom request'
      ELSE 'a post'
    END;
    v_case := 'HLP-' || upper(left(replace(NEW.id::text, '-', ''), 8));

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      NEW.reporter_id,
      'We looked into your report',
      'Thanks for your report about ' || v_noun || ' (case ' || v_case || '). '
        || CASE WHEN NEW.status = 'resolved'
             THEN 'We looked into it and took action.'
             ELSE 'We looked into it and didn''t find a rule broken. If it keeps happening, report it again or contact support.'
           END,
      'system_alert',
      CASE WHEN NEW.status = 'resolved' THEN NULL ELSE '/support?topic=message' END
    );
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'report outcome notice could not be sent',
            jsonb_build_object('source', 'notify_reporter_report_outcome'),
            jsonb_build_object('report_id', NEW.id::text, 'error', SQLERRM));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_reporter_report_outcome() FROM PUBLIC, anon, authenticated;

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
                 -- SHO-334: the buyer's first name for the shop's side, by shops_talk_view's rule (none across a block or a ban).
                 'buyer_first_name', CASE WHEN r.buyer_id = v_uid OR public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL
                   ELSE NULLIF(split_part((SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p WHERE p.user_id = r.buyer_id), ' ', 1), '') END,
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
