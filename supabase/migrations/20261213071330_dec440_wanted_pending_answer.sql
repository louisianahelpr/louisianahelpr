-- Declutter deep audit 12-03, DEC-440: a quick-list answer to a Wanted post was lost when the new listing went to review.
--
-- answerAfterListing returned 'checking' for a listing held for review, and the toast told the seller to come back and
-- answer from Wanted near you once it was live. Nothing followed up: the post was never answered unless they remembered.
--
-- 1. declutter_wanted_pending_answers: the answer the seller confirmed at Post (post, listing, price), one per listing.
--    Private: written and read only by the SECURITY DEFINER functions below.
-- 2. declutter_wanted_queue_answer(wanted, item, cents): the seller's Send on the confirm, while the listing waits for
--    review. Only the seller's own listing, only while it is in review, at most the listing's price. The post is
--    checked again when it is sent (declutter_wanted_reply), so nothing here says whether a post exists.
-- 3. declutter_wanted_send_pending_answers(): the cron. Once the listing is live it sends the answer through
--    declutter_wanted_reply, acting as the seller for that one call (the declutter_manager_act pattern), so every rule
--    of a hand-sent answer applies unchanged. The seller is told it was sent, or why it was not. A listing that will
--    never go live (taken down, rejected, sold, ...) or a held answer older than 14 days is dropped and said.
--    Runs in the cron, not in the publish or the admin approval.
--
-- Replay-safe: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE, the cron job unscheduled before it is scheduled.
-- PGlite proof: src/test/pglite/dec440WantedPendingAnswer.pglite.mjs (applied 3x).

CREATE TABLE IF NOT EXISTS public.declutter_wanted_pending_answers (
  item_id uuid PRIMARY KEY REFERENCES public.declutter_items(id) ON DELETE CASCADE,
  -- No foreign key on purpose: an unknown post is accepted like a closed or private one (no oracle), and a post
  -- deleted meanwhile is said at send time (wanted_not_found) instead of vanishing by cascade.
  wanted_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents >= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.declutter_wanted_pending_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.declutter_wanted_pending_answers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.declutter_wanted_pending_answers TO service_role;
-- Q807: every new public table carries the unconfirmed-email write gate.
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.declutter_wanted_queue_answer(p_wanted_id uuid, p_item_id uuid, p_amount_cents integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  i record;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  SELECT it.id, it.seller_id, it.status, it.current_price_cents INTO i
    FROM public.declutter_items it WHERE it.id = p_item_id AND it.seller_id = v_uid FOR UPDATE;
  IF i.id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Only a listing held for review waits here; a live one answers now (declutter_wanted_reply).
  IF i.status <> 'pending_review' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing we are still checking can wait to answer.';
  END IF;
  IF p_wanted_id IS NULL OR p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents > i.current_price_cents THEN
    RAISE EXCEPTION 'invalid_reply_amount' USING ERRCODE = '22023',
      HINT = 'Your price is at most their Wanted price and at most your listing''s price.';
  END IF;
  INSERT INTO public.declutter_wanted_pending_answers (item_id, wanted_id, seller_id, amount_cents)
  VALUES (i.id, p_wanted_id, v_uid, p_amount_cents)
  ON CONFLICT (item_id) DO UPDATE SET wanted_id = EXCLUDED.wanted_id, amount_cents = EXCLUDED.amount_cents, created_at = now();
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_queue_answer(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_queue_answer(uuid, uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_wanted_send_pending_answers()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_prev_sub text;
  v_prev_claims text;
  v_err text;
  v_why text;
  v_sent integer := 0;
  v_not integer := 0;
BEGIN
  -- While Declutter or Wanted posts are switched off, held answers wait (they are never dropped for it).
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter_wanted' AND s.audience IN ('testers', 'everyone'))
     OR NOT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter' AND s.audience IN ('testers', 'everyone')) THEN
    RETURN jsonb_build_object('sent', 0, 'not_sent', 0, 'switch', 'off');
  END IF;
  FOR r IN SELECT pa.*, it.status AS item_status, it.title
             FROM public.declutter_wanted_pending_answers pa
             JOIN public.declutter_items it ON it.id = pa.item_id
            WHERE it.status <> 'pending_review' OR pa.created_at <= now() - interval '14 days'
            ORDER BY pa.created_at, pa.item_id LIMIT 200
            FOR UPDATE OF pa SKIP LOCKED LOOP
    v_err := NULL;
    DELETE FROM public.declutter_wanted_pending_answers WHERE item_id = r.item_id;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    IF r.item_status <> 'live' THEN
      v_err := CASE WHEN r.item_status = 'pending_review' THEN 'still_in_review' ELSE 'item_not_available' END;
    ELSE
      v_prev_sub := current_setting('request.jwt.claim.sub', true);
      v_prev_claims := current_setting('request.jwt.claims', true);
      PERFORM set_config('request.jwt.claim.sub', r.seller_id::text, true);
      PERFORM set_config('request.jwt.claims',
        jsonb_set(COALESCE(NULLIF(v_prev_claims, '')::jsonb, '{}'::jsonb), '{sub}', to_jsonb(r.seller_id::text))::text, true);
      BEGIN
        IF (SELECT auth.uid()) IS DISTINCT FROM r.seller_id THEN
          RAISE EXCEPTION 'act_as_seller_failed';
        END IF;
        PERFORM public.declutter_wanted_reply(r.wanted_id, r.item_id, r.amount_cents);
      EXCEPTION WHEN OTHERS THEN
        v_err := SQLERRM;
      END;
      PERFORM set_config('request.jwt.claim.sub', COALESCE(v_prev_sub, ''), true);
      PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    END IF;
    IF v_err IS NULL THEN
      v_sent := v_sent + 1;
      PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'Your Wanted answer was sent',
        'Your listing "' || r.title || '" is live, so we sent your offer of ' || public.declutter_money_words(r.amount_cents)
          || ' to the Wanted post. They have 48 hours to accept.',
        '/declutter?tab=selling');
    ELSE
      v_not := v_not + 1;
      v_why := CASE v_err
        WHEN 'wanted_not_found' THEN 'the Wanted post is closed now'
        WHEN 'wanted_busy' THEN 'the post already has enough answers today'
        WHEN 'already_replied' THEN 'you already answered that post'
        WHEN 'reply_rate_limited' THEN 'you have answered 10 Wanted posts today'
        WHEN 'listing_too_far' THEN 'your listing is farther away than the buyer will travel'
        WHEN 'listing_has_open_offer' THEN 'your listing has an open offer'
        WHEN 'invalid_reply_amount' THEN 'the offer is now over your listing''s price or their Wanted price'
        WHEN 'account_restricted' THEN 'your account can''t send offers right now'
        WHEN 'item_not_found' THEN 'your listing is not for sale now'
        WHEN 'still_in_review' THEN 'your listing is still being checked'
        WHEN 'item_not_available' THEN 'your listing is not for sale now'
        ELSE 'something went wrong on our side' END;
      IF v_why = 'something went wrong on our side' THEN
        PERFORM public.log_cron_defect('declutter_wanted_send_pending_answers', r.item_id::text, v_err);
      END IF;
      PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'Your Wanted answer was not sent',
        'We did not send your offer on "' || r.title || '" because ' || v_why || '. You can answer other posts from Wanted near you.',
        '/declutter?tab=wanted');
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', v_sent, 'not_sent', v_not);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_send_pending_answers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_send_pending_answers() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('declutter-wanted-pending-answers', interval '3 hours',
            'Declutter Wanted held answers (DEC-440): hourly at :08, sends a quick-listed answer once its listing is live, and tells the seller.',
            'exempt',
            'While no quick-listed answer is waiting on a listing in review, a run that sends nothing is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'declutter-wanted-pending-answers') THEN
      PERFORM cron.unschedule('declutter-wanted-pending-answers');
    END IF;
    PERFORM cron.schedule('declutter-wanted-pending-answers', '8 * * * *',
      $c$SELECT public.cron_record_work('declutter-wanted-pending-answers', to_jsonb(public.declutter_wanted_send_pending_answers()));$c$);
  END IF;
END
$do$;
