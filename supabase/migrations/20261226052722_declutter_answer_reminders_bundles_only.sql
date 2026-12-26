-- MSG-07 (audit 12-25): one open Declutter offer got two reminders at the 12-hour mark, in two wordings.
--
-- BROKEN: declutter_answer_reminders (cron, :27 each hour) sent "About 12 hours left" and sweep_needs_you_reminders
-- (every 10 minutes) sent "Answer the offer" for the same offer, to the same side. Each keeps its own sent record and
-- the titles differ, so nothing caught it: two bells, two pushes, two emails.
-- FIX: declutter_answer_reminders RESTATED from 20261211200100 (its newest definition, identical on prod) without its
-- cash-offer half. "Answer the offer" at 12 hours and "Offer closes soon" at 2 hours still go to whoever's turn it is.
-- The bundle-request half is unchanged: nothing else reminds the seller about one.
--
-- MONEY: none. AUTHZ: grants restated as live (cron only). REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/auditMessages1225.pglite.mjs. Guard: src/test/auditMessages1225.test.ts.

CREATE OR REPLACE FUNCTION public.declutter_answer_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_n integer := 0;
  v_first text;
  v_more integer;
BEGIN
  -- A bundle request: only the seller can answer it.
  FOR r IN
    UPDATE public.declutter_bundle_requests b SET reminded_at = now()
     WHERE b.status = 'open' AND NOT b.is_seed
       AND b.respond_by > now() AND b.respond_by <= now() + interval '12 hours'
       AND (b.reminded_at IS NULL OR b.reminded_at < b.respond_by - interval '12 hours')
    RETURNING b.id, b.buyer_id, b.seller_id
  LOOP
    BEGIN
      SELECT (array_agg(btrim(i.title) ORDER BY i.title))[1], count(*)::integer - 1 INTO v_first, v_more
        FROM public.declutter_bundle_request_items bi JOIN public.declutter_items i ON i.id = bi.item_id
       WHERE bi.request_id = r.id;
      PERFORM public.declutter_notify(r.seller_id, 'new_offers', 'About 12 hours left',
        format('About 12 hours left to answer the bundle request for "%s"%s. If you don''t answer, it closes.',
               COALESCE(NULLIF(v_first, ''), 'your items'),
               CASE WHEN v_more > 0 THEN format(' and %s more', v_more) ELSE '' END),
        '/declutter?tab=selling', r.buyer_id);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.declutter_bundle_requests SET reminded_at = NULL WHERE id = r.id;
      PERFORM public.log_cron_defect('declutter_answer_reminders', 'bundle:' || r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_answer_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_answer_reminders() TO service_role;
