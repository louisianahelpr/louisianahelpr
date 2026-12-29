-- A Shops order marked ready at 4:59 for a shop that closes at 5:00 counted as ready in time: the buyer had one minute to
-- come, and from midnight the shop could report a no-show (a strike, and the money). One minute later the same tap gave
-- them the shop's whole next open day (20261228132711, SMA-01).
--
-- The rule now: ready in time means the buyer had at least two hours before the shop closed on the ready day, or the whole
-- day it was open (marked ready before it opened, however short the day). Anything later counts as ready late, so the
-- shop's next full open day comes first. Everything else in 20261228132711 is unchanged, and so is every moment already
-- kept on an order (no_show_from).
--
-- The buyer's "Your order is ready" names that day whenever it is a later one, read from the same kept moment.
-- No amount, fee or strike rule changes. REPLAY-SAFE: CREATE OR REPLACE, and a rewrite that finds its own text.
-- Proof: src/test/pglite/shopsAudit1227.pglite.mjs (SMA-01, on fixed dates).

CREATE OR REPLACE FUNCTION public.shop_no_show_from(p_order_id uuid, p_ready_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
           WHEN p_ready_at IS NULL THEN NULL
           -- CHANGED 20261229035727: two hours to come, or the whole open day; it was any moment before closing.
           WHEN t.told_at <= greatest(t.closes_at - interval '2 hours', t.opens_at) THEN t.day_over
           ELSE ((COALESCE(
                  (SELECT min(d.day) FROM (
                     SELECT (t.told_at AT TIME ZONE 'America/Chicago')::date + n AS day FROM generate_series(1, 7) n) d
                    WHERE EXISTS (SELECT 1 FROM public.shop_hours sh
                                   WHERE sh.shop_id = t.shop_id AND sh.weekday = extract(dow FROM d.day)::int)),
                  (t.told_at AT TIME ZONE 'America/Chicago')::date + 1) + 1)::timestamp AT TIME ZONE 'America/Chicago')
         END
    FROM (SELECT o.shop_id,
                 ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS day_over,
                 -- After this nobody can come that day (the same moment as shop_day_closes_at, 20261228134634).
                 COALESCE((SELECT (o.ready_date + max(sh.closes_local)) AT TIME ZONE 'America/Chicago' FROM public.shop_hours sh
                            WHERE sh.shop_id = o.shop_id AND sh.weekday = extract(dow FROM o.ready_date)::int),
                          (o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS closes_at,
                 COALESCE((SELECT (o.ready_date + min(sh.opens_local)) AT TIME ZONE 'America/Chicago' FROM public.shop_hours sh
                            WHERE sh.shop_id = o.shop_id AND sh.weekday = extract(dow FROM o.ready_date)::int),
                          o.ready_date::timestamp AT TIME ZONE 'America/Chicago') AS opens_at,
                 -- The buyer of a Helpr delivery nobody took only learns that day that they must come themselves.
                 CASE WHEN o.helpr_unfilled_at >= (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')
                      THEN greatest(p_ready_at, o.helpr_unfilled_at,
                                    ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))
                      ELSE p_ready_at END AS told_at
            FROM public.shop_orders o WHERE o.id = p_order_id) t
$fn$;
REVOKE ALL ON FUNCTION public.shop_no_show_from(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_no_show_from(uuid, timestamptz) TO service_role;

DO $migrate$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_new text;
  v_any boolean;
  v_done boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'shops_mark_ready',
           $p$  IF o\.handover_mode = 'in_person' AND now\(\) >= public\.shop_day_closes_at\(o\.shop_id, o\.ready_date\)$p$,
           $q$  -- CHANGED 20261229035727: whenever that moment is later than the end of the ready day, as shop_no_show_from decided it.
  IF o.handover_mode = 'in_person'
     AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id
                    AND h.no_show_from > ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = r.fn
         AND p.prokind = 'f'
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay): the new text is there, so nothing is written twice.
      IF position(r.rep in v_def) > 0 THEN
        v_done := true;
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;

    IF NOT v_any THEN
      RAISE WARNING 'ready near closing %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'ready near closing %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
