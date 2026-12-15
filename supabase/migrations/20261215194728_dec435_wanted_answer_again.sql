-- Declutter deep audit 12-03, DEC-435 (owner pick Q25a, 12-15: "yes, a seller can answer the same Wanted again with
-- another item after a no or a timeout").
--
-- What was broken: declutter_wanted_browse set replied = EXISTS of ANY offer by the caller on the post, whatever its
-- status, so the card showed a grey "Answered" forever with no outcome. declutter_wanted_reply refused every second
-- answer ('already_replied'), even after the poster said no or the 48 hours ran out, and the unique index
-- declutter_offers_one_reply_per_wanted (wanted_id, seller_id) WHERE wanted_id IS NOT NULL would refuse the INSERT
-- anyway.
--
-- The fix:
--   1. The unique index is replaced by declutter_offers_one_live_reply_per_wanted: one OPEN or ACCEPTED answer per
--      seller per post. A declined, expired, withdrawn or voided answer no longer blocks a new one. The new index is
--      created before the old one is dropped, so there is never a moment without a guard.
--   2. declutter_wanted_reply (verbatim from 20261211000500_q4_96_wanted_offers_switch_and_strike_reasons.sql, one
--      CHANGED line): 'already_replied' only while an answer from this seller on this post is open or accepted. Every
--      other limit is unchanged (10 answers a day per seller, 5 a day per post, the listing has no open offer).
--   3. declutter_wanted_browse (from 20261030225143_declutter_wanted_report_block_photo_check.sql): replied means an
--      open or accepted answer (the card shows no "I have this" then), and a NEW column reply_status: the status of the
--      caller's latest answer on that post (open, accepted, declined, expired, withdrawn, voided), or NULL for none.
--      Only the caller's own offers are read, so it tells them nothing about anyone else. A new column changes the
--      return type, so the function is dropped and made again here, grants restated.
--   4. declutter_wanted_for_answer (from 20261206172031_declutter_wanted_for_answer_exact_miles.sql): the same columns
--      as browse, so it is dropped and made again with the same replied meaning and the reply_status column.
--
-- MONEY: none. No amount, fee, refund or payout path changes; an answer is still an offer the poster accepts or not.
-- AUTHZ: grants restated as before (authenticated + service_role, never PUBLIC or anon).
-- REPLAY-SAFE: CREATE UNIQUE INDEX IF NOT EXISTS, DROP INDEX IF EXISTS, DROP FUNCTION IF EXISTS then CREATE,
-- CREATE OR REPLACE; REVOKE/GRANT idempotent.
-- Proof: src/test/pglite/dec435WantedAnswerAgain.pglite.mjs (3x replay; NEW_MIGRATION=skip red).
-- Guard: src/test/dec435WantedAnswerAgain.test.tsx.

-- 1. One live answer per seller per post (was: one answer ever).
CREATE UNIQUE INDEX IF NOT EXISTS declutter_offers_one_live_reply_per_wanted
  ON public.declutter_offers (wanted_id, seller_id)
  WHERE wanted_id IS NOT NULL AND status IN ('open', 'accepted');
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.declutter_offers_one_reply_per_wanted
-- ACK-REASON: replaced one line up by declutter_offers_one_live_reply_per_wanted, which still allows one open or accepted answer per seller per post (owner pick Q25a, DEC-435).
-- ACK-DATA-LOSS: none; an index only, no rows are touched.
DROP INDEX IF EXISTS public.declutter_offers_one_reply_per_wanted;

-- 2. declutter_wanted_reply: from 20261211000500_q4_96_wanted_offers_switch_and_strike_reasons.sql
CREATE OR REPLACE FUNCTION public.declutter_wanted_reply(p_wanted_id uuid, p_item_id uuid, p_amount_cents integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  w public.declutter_wanted;
  i record;
  v_id uuid;
  v_message text;
  -- CHANGED (DEC-421): the poster's Wanted answers in the last 24 hours, this one included.
  v_answers integer;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF public.declutter_seller_out(v_uid) THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Item first, then the post (the offer paths lock item -> offer; nothing else locks a post then an item).
  SELECT it.id, it.seller_id, it.status, it.sale_mode, it.current_price_cents, it.title, it.is_seed,
         it.area_lat, it.area_lng INTO i
    FROM public.declutter_items it WHERE it.id = p_item_id AND it.seller_id = v_uid FOR UPDATE;
  IF i.id IS NULL OR i.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO w FROM public.declutter_wanted WHERE id = p_wanted_id FOR UPDATE;
  -- One answer for every post you may not reply to: no oracle for private, blocked or hidden posts.
  IF w.id IS NULL OR NOT w.public OR w.status <> 'open' OR w.expires_at <= now() OR w.user_id = v_uid
     OR public.are_users_blocked(v_uid, w.user_id)
     OR public.declutter_member_out(w.user_id)
     OR public.member_under_18(w.user_id)
     OR public.declutter_seller_hidden(w.user_id)
     OR (w.is_seed IS TRUE AND (SELECT public.seed_hidden_from_caller())) THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF i.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing that is for sale now can answer.';
  END IF;
  IF i.is_seed IS TRUE AND public.seed_hidden_for(w.user_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- W6: inside the post's distance, measured listing to post (as the match alerts do). IS NOT TRUE: a NULL distance
  -- refuses, never skips the RAISE.
  IF (public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles) IS NOT TRUE THEN
    RAISE EXCEPTION 'listing_too_far' USING ERRCODE = '22023',
      HINT = 'This listing is farther away than the buyer will travel.';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents > least(w.max_price_cents, i.current_price_cents) THEN
    RAISE EXCEPTION 'invalid_reply_amount' USING ERRCODE = '22023',
      HINT = 'Your price is at most their Wanted price and at most your listing''s price.';
  END IF;
  -- CHANGED (DEC-435, owner pick Q25a): only an answer still waiting or accepted blocks another; after a no, a
  -- timeout, a withdrawal or a void the seller may answer again (declutter_offers_one_live_reply_per_wanted).
  IF EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid AND o.status IN ('open', 'accepted')) THEN
    RAISE EXCEPTION 'already_replied' USING ERRCODE = '23505', HINT = 'You already answered this Wanted post.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('declutter_wanted_reply:' || v_uid::text));
  IF (SELECT count(*) FROM public.declutter_offers o
       WHERE o.seller_id = v_uid AND o.wanted_id IS NOT NULL AND o.created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'reply_rate_limited' USING ERRCODE = '54000', HINT = 'You can answer 10 Wanted posts a day.';
  END IF;
  -- Only a listing with no open offer can answer: the answer then depends on the seller's own listing only, never on
  -- WHO the poster is (an "already open between you two" refusal named the poster: review #2).
  IF EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = i.id AND o.status = 'open') THEN
    RAISE EXCEPTION 'listing_has_open_offer' USING ERRCODE = '55000', HINT = 'This listing has an open offer. Answer with another listing, or after it closes.';
  END IF;
  -- At most 5 answers a day per POST (lead ruling on review N1, 10-21): a per-poster refusal would tell a seller that
  -- two posts share one poster. With at most 10 open posts a poster, that still bounds every later notice the offer
  -- paths send (expiry, voided, closed); the per-poster bound is the silent alert cap below.
  PERFORM pg_advisory_xact_lock(hashtext('declutter_wanted_post_answers:' || w.id::text));
  IF (SELECT count(*) FROM public.declutter_offers o
       WHERE o.wanted_id = w.id AND o.created_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'wanted_busy' USING ERRCODE = '54000', HINT = 'This post has enough answers for today. Try tomorrow.';
  END IF;
  -- The Wanted post is the poster's opening ask; the answer is the seller's counter to it (counter_count 1, a
  -- 'counter' event), so the existing offer wording ("You did not answer the counteroffer within 48 hours",
  -- "The buyer did not answer your counteroffer") is true for it.
  INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, wanted_id)
  VALUES (i.id, w.user_id, v_uid, p_amount_cents, 'buyer', now() + interval '48 hours', 1, w.id)
  RETURNING id INTO v_id;
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (v_id, 'seller', 'counter', p_amount_cents);
  -- At most 5 "match" alerts a day per poster (this one included), silently: later answers still arrive as offers,
  -- and nothing the seller sees depends on it.
  -- CHANGED (DEC-421): past 5, one notice still says more came in (below), so no offer goes unseen.
  SELECT count(*) INTO v_answers FROM public.declutter_offers o
   WHERE o.buyer_id = w.user_id AND o.wanted_id IS NOT NULL AND o.created_at > now() - interval '24 hours';
  IF v_answers <= 5 THEN
    -- CHANGED (FTU-1310): this is an offer with a 48-hour answer, so it says so, names the seller and shows the price
    -- the buyer would pay (item + declutter_buyer_fee_cents, as the counteroffer to a buyer does since FTU-0767).
    -- "Match" stays for the automatic FYI alert ("A match for what you want"), which needs no answer.
    v_message := format('%s offers "%s" for $%s with the fee. Open Buying to accept, decline or send a different price within 48 hours.',
             public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = v_uid), 'A seller near you'),
             i.title, to_char((p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)) / 100.0, 'FM999990.00'));
    -- Q2489: the poster is the buyer on this offer, so the notice opens Buying.
    -- CHANGED (FTU-1310): and opens this offer (declutter_notice_ref -> &offer=<id>, Q2660), like a counteroffer.
    PERFORM public.declutter_notice_ref(v_id);
    -- CHANGED (DEC-421): a real offer with 48 hours to answer, so it goes under the Offers switch like every other
    -- offer, not "Wanted matches" (saved-search alerts). trg_email_declutter_notice emails declutter_offers under
    -- email_declutter_offers, so the separate declutter_wanted_email call is gone (it would send a second email).
    PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'Offer on your Wanted post', v_message, '/declutter?tab=buying', v_uid);
  ELSIF v_answers = 6 THEN
    -- CHANGED (DEC-421): the 6th answer in 24 hours sends one notice for all the later ones instead of none.
    PERFORM public.declutter_notify(w.user_id, 'declutter_offers', 'More offers on your Wanted posts',
      'More sellers answered your Wanted posts today. See every offer in Buying. Each one has 48 hours to answer.',
      '/declutter?tab=buying', v_uid);
  END IF;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_reply(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_reply(uuid, uuid, integer) TO authenticated, service_role;

-- 3. declutter_wanted_browse: from 20261030225143_declutter_wanted_report_block_photo_check.sql, plus reply_status.
DROP FUNCTION IF EXISTS public.declutter_wanted_browse(numeric, numeric);
CREATE FUNCTION public.declutter_wanted_browse(p_lat numeric, p_lng numeric)
 RETURNS TABLE(id uuid, what text, category text, max_price_cents integer, poster_name text, miles integer, expires_at timestamp with time zone, replied boolean, photo_path text, photo_paths text[], reply_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lat numeric := round(p_lat, 2);
  v_lng numeric := round(p_lng, 2);
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- The same member gates as posting and replying (row 53: under 18 never reads adults' posts) (review #4).
  PERFORM public.declutter_assert_member(true);
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'wanted_area_unknown' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT w.id, w.what, w.category, w.max_price_cents, public.member_display_name(pr.full_name),
           public.declutter_wanted_snap_miles(v_lat, v_lng, w.area_lat, w.area_lng),
           w.expires_at,
           -- CHANGED (DEC-435): only an answer still waiting or accepted counts; after a no or a timeout the seller
           -- may answer again (owner pick Q25a).
           EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid AND o.status IN ('open', 'accepted')),
           cleared.paths[1],
           cleared.paths,
           -- CHANGED (DEC-435): the caller's own latest answer on this post, so the card says how it went.
           (SELECT o.status FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid
             ORDER BY o.created_at DESC, o.id DESC LIMIT 1)
      FROM public.declutter_wanted w
      LEFT JOIN public.profiles pr ON pr.user_id = w.user_id
      CROSS JOIN LATERAL (
        SELECT COALESCE(array_agg(p.path ORDER BY p.ord), ARRAY[]::text[]) AS paths
          FROM unnest(w.photo_paths) WITH ORDINALITY AS p(path, ord)
         WHERE p.path = ANY (w.photos_cleared)) cleared
     WHERE w.public
       AND w.status = 'open'
       AND w.expires_at > now()
       AND w.user_id <> v_uid
       AND pr.anonymized_at IS NULL
       AND NOT public.are_users_blocked(v_uid, w.user_id)
       AND NOT public.declutter_member_out(w.user_id)
       AND NOT public.member_under_18(w.user_id)
       AND NOT public.declutter_seller_hidden(w.user_id)
       AND (w.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
       AND public.declutter_wanted_snap_miles(v_lat, v_lng, w.area_lat, w.area_lng) <= w.radius_miles
     ORDER BY 6, w.created_at DESC
     LIMIT 50;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_browse(numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_browse(numeric, numeric) TO authenticated, service_role;

-- 4. declutter_wanted_for_answer: from 20261206172031_declutter_wanted_for_answer_exact_miles.sql, browse's columns.
DROP FUNCTION IF EXISTS public.declutter_wanted_for_answer(uuid, uuid);
CREATE FUNCTION public.declutter_wanted_for_answer(p_wanted_id uuid, p_item_id uuid)
 RETURNS TABLE(id uuid, what text, category text, max_price_cents integer, poster_name text, miles integer, expires_at timestamp with time zone, replied boolean, photo_path text, photo_paths text[], reply_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_wanted_id IS NULL OR p_item_id IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.id, w.what, w.category, w.max_price_cents, public.member_display_name(pr.full_name),
           LEAST(public.declutter_wanted_snap_miles(round(i.area_lat, 2), round(i.area_lng, 2), w.area_lat, w.area_lng), w.radius_miles::integer),
           w.expires_at,
           -- CHANGED (DEC-435): as browse, only an answer still waiting or accepted counts.
           EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid AND o.status IN ('open', 'accepted')),
           cleared.paths[1],
           cleared.paths,
           -- CHANGED (DEC-435): the caller's own latest answer on this post.
           (SELECT o.status FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid
             ORDER BY o.created_at DESC, o.id DESC LIMIT 1)
      FROM public.declutter_wanted w
      JOIN public.declutter_items i ON i.id = p_item_id AND i.seller_id = v_uid
      LEFT JOIN public.profiles pr ON pr.user_id = w.user_id
      CROSS JOIN LATERAL (
        SELECT COALESCE(array_agg(p.path ORDER BY p.ord), ARRAY[]::text[]) AS paths
          FROM unnest(w.photo_paths) WITH ORDINALITY AS p(path, ord)
         WHERE p.path = ANY (w.photos_cleared)) cleared
     WHERE w.id = p_wanted_id
       AND w.public
       AND w.status = 'open'
       AND w.expires_at > now()
       AND w.user_id <> v_uid
       AND pr.anonymized_at IS NULL
       AND NOT public.are_users_blocked(v_uid, w.user_id)
       AND NOT public.declutter_member_out(w.user_id)
       AND NOT public.member_under_18(w.user_id)
       AND NOT public.declutter_seller_hidden(w.user_id)
       AND (w.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
       AND NOT (i.is_seed IS TRUE AND public.seed_hidden_for(w.user_id))
       -- The match's and the reply's own measure: exact miles, listing to post. NULL refuses.
       AND (public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles) IS TRUE;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_for_answer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_for_answer(uuid, uuid) TO authenticated, service_role;
