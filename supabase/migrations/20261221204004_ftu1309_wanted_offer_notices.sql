-- FTU-1309: what a seller sends on a Wanted post is an offer everywhere (the app, the buyer's notice, and now
-- the two notices about an offer held while the listing was checked). Restated from 20261213071330 with only
-- the notice words changed; the cron job, the grants and what it does stay the same.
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
      PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'Your Wanted offer was sent',
        'Your listing "' || r.title || '" is live, so we sent your offer of ' || public.declutter_money_words(r.amount_cents)
          || ' to the Wanted post. They have 48 hours to accept.',
        '/declutter?tab=selling');
    ELSE
      v_not := v_not + 1;
      v_why := CASE v_err
        WHEN 'wanted_not_found' THEN 'the Wanted post is closed now'
        WHEN 'wanted_busy' THEN 'the post already has enough offers today'
        WHEN 'already_replied' THEN 'you already sent an offer on that post'
        WHEN 'reply_rate_limited' THEN 'you have sent offers on 10 Wanted posts today'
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
      PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'Your Wanted offer was not sent',
        'We did not send your offer on "' || r.title || '" because ' || v_why || '. You can send offers on other posts in Wanted near you.',
        '/declutter?tab=wanted');
    END IF;
  END LOOP;
  RETURN jsonb_build_object('sent', v_sent, 'not_sent', v_not);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_send_pending_answers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_send_pending_answers() TO service_role;
