-- SHO-521: a daily look for shops nearing the federal INFORM Consumers Act line.
--
-- The law (15 U.S.C. 45f): once a seller has 200 or more sales of new goods AND
-- $5,000 or more in gross revenue in a continuous 12 months, the marketplace has
-- 10 days to collect and verify bank, tax ID and contact details. That flow is
-- not built (docs/OPEN.md Q2896), so admins are told early: at 150 sales OR
-- $4,000 in the last 12 months ('near'), and again when both legal numbers are
-- reached ('over'). Each stage rings once per shop per 12 months.
--
-- A sale is an order whose card was captured; refunds are not subtracted (the
-- law counts gross revenue). The amount is the goods only, before the buyer's
-- fee and tax. Seed orders and test members never count.
--
-- Additive and replay-safe: one new table, one new function, one cron job.

CREATE TABLE IF NOT EXISTS public.shop_inform_alerts (
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('near', 'over')),
  sales integer NOT NULL,
  gross_cents bigint NOT NULL,
  alerted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, stage)
);
ALTER TABLE public.shop_inform_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_inform_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shop_inform_alerts TO service_role;
-- Every table carries the same write gate.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
COMMENT ON TABLE public.shop_inform_alerts IS
  'Which shops admins were already told are near or over the federal INFORM Act line. Written only by shops_inform_near_line_sweep().';

CREATE OR REPLACE FUNCTION public.shops_inform_near_line_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_stage text;
  v_result text;
  v_told integer := 0;
BEGIN
  FOR r IN
    SELECT s.id, s.owner_id, s.name, count(*)::integer AS sales, sum(o.items_cents)::bigint AS gross_cents
      FROM public.shop_orders o
      JOIN public.shops s ON s.id = o.shop_id
     WHERE o.captured_at > now() - interval '12 months'
       AND NOT o.is_seed
       AND NOT COALESCE(s.is_seed, false)
       AND NOT public.is_test_subject(s.owner_id)
       AND (o.buyer_id IS NULL OR NOT public.is_test_subject(o.buyer_id))
     GROUP BY s.id, s.owner_id, s.name
    HAVING count(*) >= 150 OR sum(o.items_cents) >= 400000
  LOOP
    v_stage := CASE WHEN r.sales >= 200 AND r.gross_cents >= 500000 THEN 'over' ELSE 'near' END;
    -- Told at this stage, or a later one, within the last 12 months: nothing new to say.
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM public.shop_inform_alerts a
       WHERE a.shop_id = r.id AND a.stage IN (v_stage, 'over') AND a.alerted_at > now() - interval '12 months');
    v_result := public.admin_activity_notice(r.owner_id, NULL, 'shop_inform_' || v_stage,
      CASE v_stage WHEN 'over' THEN 'Shop is over the federal seller line' ELSE 'Shop is near the federal seller line' END,
      format('%s has %s sales and $%s in the last 12 months. ', r.name, r.sales, to_char(r.gross_cents / 100.0, 'FM999,999,990.00'))
      || CASE v_stage
           WHEN 'over' THEN 'The law gives us 10 days to check its bank, tax ID and contact details.'
           ELSE 'At 200 sales and $5,000 the law gives us 10 days to check its bank, tax ID and contact details.' END,
      '/admin?view=shops');
    -- Only a notice that was really sent is written down, so anything else is tried again tomorrow.
    IF v_result IN ('sent', 'collapsed') THEN
      INSERT INTO public.shop_inform_alerts (shop_id, stage, sales, gross_cents)
      VALUES (r.id, v_stage, r.sales, r.gross_cents)
      ON CONFLICT (shop_id, stage) DO UPDATE
        SET sales = EXCLUDED.sales, gross_cents = EXCLUDED.gross_cents, alerted_at = now();
      v_told := v_told + 1;
    END IF;
  END LOOP;
  RETURN v_told;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_inform_near_line_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_inform_near_line_sweep() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('shops-inform-near-line', interval '26 hours',
            'Shops INFORM Act watch (SHO-521): daily at 14:20 UTC, tells admins once when a shop nears or passes the federal seller line.',
            'exempt',
            'While no shop is near 150 sales or $4,000 in 12 months, a run that tells nobody is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'shops-inform-near-line') THEN
      PERFORM cron.unschedule('shops-inform-near-line');
    END IF;
    PERFORM cron.schedule('shops-inform-near-line', '20 14 * * *',
      $c$SELECT public.cron_record_work('shops-inform-near-line', to_jsonb(public.shops_inform_near_line_sweep()));$c$);
  END IF;
END
$do$;
