-- Fix queue 12-03, packet Q5-08, DEC-103 (Declutter: no reminder before a cash offer or bundle ask runs out).
--
-- What was wrong: a trade offer gets one "about 12 hours left" notice (declutter_swap_sweep, reminded_at), but a cash
-- offer (48 hours, seller's turn or buyer's turn) and a bundle request simply expired with no warning, so a new seller
-- who was away lost the sale.
--
-- What this does: adds reminded_at to declutter_offers and declutter_bundle_requests, and a new hourly sweep,
-- declutter_answer_reminders(), that tells whoever's turn it is ONCE when the answer window has 12 hours or less left.
-- A counteroffer pushes respond_by out again, so the claim is "reminded_at is older than this window's start"
-- (reminded_at < respond_by - 12 hours) and a counter earns its own reminder. The buyer's amount is said with the fee
-- included (declutter_buyer_total_cents, the same total checkout charges); the seller's amount is the item price they
-- would get. Seed rows are skipped. A failed send clears that row's claim so the next hourly run retries it.
-- A NEW function and a NEW cron job on purpose: declutter_deadline_sweep and declutter_bundle_sweep are not restated,
-- so their newest definitions (and everything that quotes them) stay as they are.
-- The function takes no argument and returns an integer, so it is not a null-argument validator.
-- Proof: src/test/pglite/declutterAnswerRemindersClock.pglite.mjs (fixed clock; RED with NEW_MIGRATION=skip).

ALTER TABLE public.declutter_offers ADD COLUMN IF NOT EXISTS reminded_at timestamptz;
ALTER TABLE public.declutter_bundle_requests ADD COLUMN IF NOT EXISTS reminded_at timestamptz;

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
  -- A cash offer: the side whose turn it is (awaiting) is reminded once per answer window.
  FOR r IN
    UPDATE public.declutter_offers o SET reminded_at = now()
     WHERE o.status = 'open' AND NOT o.is_seed
       AND o.respond_by > now() AND o.respond_by <= now() + interval '12 hours'
       AND (o.reminded_at IS NULL OR o.reminded_at < o.respond_by - interval '12 hours')
    RETURNING o.id, o.buyer_id, o.seller_id, o.awaiting, o.item_id, o.amount_cents,
      (SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id) AS title
  LOOP
    BEGIN
      IF r.awaiting = 'seller' THEN
        PERFORM public.declutter_notify(r.seller_id, 'new_offers', 'About 12 hours left',
          CASE WHEN r.title IS NULL
            THEN format('About 12 hours left to answer the $%s offer. If you don''t answer, it closes.',
                        to_char(r.amount_cents / 100.0, 'FM999990.00'))
            ELSE format('About 12 hours left to answer the $%s offer on "%s". If you don''t answer, it closes.',
                        to_char(r.amount_cents / 100.0, 'FM999990.00'), r.title) END,
          '/declutter?tab=selling', r.buyer_id);
      ELSE
        -- The buyer's side says the one price they pay: the offer with the fee included.
        PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'About 12 hours left',
          CASE WHEN r.title IS NULL
            THEN format('About 12 hours left to answer the $%s offer. That price includes the fee. If you don''t answer, it closes.',
                        to_char(public.declutter_buyer_total_cents(r.amount_cents) / 100.0, 'FM999990.00'))
            ELSE format('About 12 hours left to answer the $%s offer on "%s". That price includes the fee. If you don''t answer, it closes.',
                        to_char(public.declutter_buyer_total_cents(r.amount_cents) / 100.0, 'FM999990.00'), r.title) END,
          '/declutter/item/' || r.item_id::text, r.seller_id);
      END IF;
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.declutter_offers SET reminded_at = NULL WHERE id = r.id;
      PERFORM public.log_cron_defect('declutter_answer_reminders', 'offer:' || r.id::text, SQLERRM);
    END;
  END LOOP;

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

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('declutter-answer-reminders', interval '3 hours',
            'Declutter answer reminders: hourly at :27, tells whoever''s turn it is once when a cash offer or bundle ask has 12 hours or less left.',
            'exempt',
            'While no offer or bundle ask is inside its last 12 hours, a run that reminds nobody is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('declutter-answer-reminders', '27 * * * *',  -- :27, not :23 (09:23 already started 10 jobs: cronStartsSpreadAcrossMinutes, 2026-12-12)
      $c$SELECT public.cron_record_work('declutter-answer-reminders', to_jsonb(public.declutter_answer_reminders()));$c$);
  END IF;
END
$do$;
