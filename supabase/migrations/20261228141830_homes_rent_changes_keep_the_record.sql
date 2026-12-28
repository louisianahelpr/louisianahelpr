-- HOM-05, HOM-06 (homes audit 12-27): the shared rent record.
--
-- WHAT WAS WRONG
--   HOM-05  Changing only the late fee in the middle of a month asked for a new "first due date", and today was taken:
--           the tenant then owed a second rent for the same month.
--   HOM-06  One tap forgave a month's rent for good, and the tenant was never told.
--
-- FIX
--   1. rentals_set_rent_plan: once a rent has come due, a changed schedule starts on the next due date or later
--      (rent_starts_too_early). Any rent the old schedule already owed is written first, so a change never loses it.
--      "Next" is counted from the last rent really charged (rentals_rent_earliest_start): a start typed 300 days out by
--      mistake charged nothing, so it can be moved back. The day is kept on the plan (earliest_start_on) while a new
--      schedule waits for its first rent, because by then the schedule that made the last charge is gone.
--   2. rentals_waive_rent_charge tells the tenant, and rentals_unwaive_rent_charge puts the charge back within 30 days
--      (the same time a landlord has to correct a payment). A rent put back never gets a late fee: the tenant was told
--      it was forgiven. The ledger says which charges can still be put back.
--
-- MONEY: a record only, no money moves in the app. AUTHZ: landlord of that tenancy only, behind the hidden switch.
-- REPLAY-SAFE: applied 3x. Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-05, HOM-06).
-- Guard: src/test/homesAudit1227/money.test.tsx.

ALTER TABLE public.rental_rent_plans ADD COLUMN IF NOT EXISTS earliest_start_on date;

-- The first day a changed schedule may start: the day the next rent falls due, counted from the last rent charged.
-- Null while no rent was ever charged. Called only by the two functions below.
CREATE OR REPLACE FUNCTION public.rentals_rent_earliest_start(p_tenancy_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
           WHEN c.last_due IS NULL THEN NULL
           -- This schedule made the last charge: its own next day.
           WHEN c.last_due >= p.first_due_on THEN public.rentals_rent_next_due(p.first_due_on, p.frequency, c.last_due + 1)
           -- It has charged nothing yet: the day kept when it replaced the one that did.
           ELSE COALESCE(p.earliest_start_on, public.rentals_rent_next_due(c.last_due, p.frequency, c.last_due + 1))
         END
    FROM public.rental_rent_plans p
    CROSS JOIN LATERAL (SELECT max(r.due_on) AS last_due FROM public.rental_rent_charges r
                         WHERE r.tenancy_id = p.tenancy_id AND r.kind = 'rent') c
   WHERE p.tenancy_id = p_tenancy_id;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_rent_earliest_start(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_rent_earliest_start(uuid) TO service_role;

-- rentals_set_rent_plan, restated from 20261019073106. CHANGED only where marked.
CREATE OR REPLACE FUNCTION public.rentals_set_rent_plan(p_tenancy_id uuid, p_fields jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_amount integer;
  v_freq text;
  v_first date;
  v_grace integer;
  v_fee integer;
  v_methods text[];
  v_lease date;
  v_today date := public.shop_local_today();
  v_old public.rental_rent_plans%ROWTYPE;
  v_next date;
  v_earliest date;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = p_tenancy_id FOR UPDATE;
  IF NOT FOUND OR v_t.landlord_id IS DISTINCT FROM v_uid OR v_t.status <> 'active' THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_fields) k
                 WHERE k NOT IN ('amount_cents', 'frequency', 'first_due_on', 'grace_days', 'late_fee_cents', 'pay_methods',
                                 'lease_ends_on')) THEN
    RAISE EXCEPTION 'bad_rent_plan' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_amount := (p_fields ->> 'amount_cents')::integer;
    v_freq := p_fields ->> 'frequency';
    v_first := (p_fields ->> 'first_due_on')::date;
    v_grace := COALESCE((p_fields ->> 'grace_days')::integer, 0);
    v_fee := COALESCE((p_fields ->> 'late_fee_cents')::integer, 0);
    v_methods := COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_fields -> 'pay_methods')), '{}'::text[]);
    -- Omitted = keep the stored date; an explicit null clears it (lead review round 2 #7).
    v_lease := CASE WHEN p_fields ? 'lease_ends_on' THEN (p_fields ->> 'lease_ends_on')::date ELSE v_t.lease_ends_on END;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'bad_rent_plan' USING ERRCODE = '22023';
  END;
  IF v_amount IS NULL OR v_amount NOT BETWEEN 100 AND 10000000
     OR v_freq IS NULL OR v_freq NOT IN ('weekly', 'biweekly', 'monthly')
     OR v_first IS NULL
     -- The first due date is today or later (no back-dated charges), and within a year.
     OR v_first < v_today OR v_first > v_today + 366
     OR (v_freq = 'monthly' AND extract(day FROM v_first) > 28)
     OR v_grace NOT BETWEEN 0 AND 30
     OR v_fee NOT BETWEEN 0 AND 10000000
     OR NOT (v_methods <@ ARRAY['zelle', 'venmo', 'cashapp', 'cash', 'check', 'money_order']::text[])
     OR cardinality(v_methods) = 0
     -- A NEW lease end date is at least 30 days out (an unchanged one may be closer): the landlord cannot
     -- set it to today and end the tenancy to read the tenant's forwarding address (lead review #4).
     OR (v_lease IS DISTINCT FROM v_t.lease_ends_on AND v_lease IS NOT NULL AND (v_lease < v_today + 30 OR v_lease > v_today + 3660)) THEN
    RAISE EXCEPTION 'bad_rent_plan' USING ERRCODE = '22023';
  END IF;
  -- CHANGED 20261228141830 (HOM-05): a changed schedule never charges the same rent twice. What the old one already
  -- owed is written first, then the new one starts on the next due date or later.
  SELECT * INTO v_old FROM public.rental_rent_plans WHERE tenancy_id = p_tenancy_id FOR UPDATE;
  IF FOUND THEN
    v_next := v_old.first_due_on;
    WHILE v_next <= v_today LOOP
      INSERT INTO public.rental_rent_charges (tenancy_id, kind, due_on, amount_cents, late_fee_cents, grace_days)
      VALUES (p_tenancy_id, 'rent', v_next, v_old.amount_cents, v_old.late_fee_cents, v_old.grace_days)
      ON CONFLICT (tenancy_id, due_on) WHERE kind = 'rent' DO NOTHING;
      v_next := public.rentals_rent_next_due(v_old.first_due_on, v_old.frequency, v_next + 1);
    END LOOP;
    v_earliest := public.rentals_rent_earliest_start(p_tenancy_id);
    IF v_first < v_earliest THEN
      RAISE EXCEPTION 'rent_starts_too_early' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_lease IS DISTINCT FROM v_t.lease_ends_on THEN
    UPDATE public.rental_tenancies SET lease_ends_on = v_lease WHERE id = p_tenancy_id;
  END IF;
  INSERT INTO public.rental_rent_plans (tenancy_id, amount_cents, frequency, first_due_on, grace_days, late_fee_cents, pay_methods, earliest_start_on)
  VALUES (p_tenancy_id, v_amount, v_freq, v_first, v_grace, v_fee, v_methods, v_earliest)
  ON CONFLICT (tenancy_id) DO UPDATE SET
    amount_cents = EXCLUDED.amount_cents, frequency = EXCLUDED.frequency, first_due_on = EXCLUDED.first_due_on,
    grace_days = EXCLUDED.grace_days, late_fee_cents = EXCLUDED.late_fee_cents, pay_methods = EXCLUDED.pay_methods,
    earliest_start_on = EXCLUDED.earliest_start_on,
    -- reminded_for stays: an edit on a reminder day never sends that day's reminder twice (lead review #9).
    updated_at = now();
  PERFORM public.rentals_notify(v_t.tenant_id, 'Rent schedule set',
    'Your landlord set your rent schedule. See it under Homes -> Renting.', '/rentals', false);
END;
$function$;
REVOKE ALL ON FUNCTION public.rentals_set_rent_plan(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_set_rent_plan(uuid, jsonb) TO authenticated, service_role;

DO $migrate$
DECLARE
  r        record;
  v_def    text;
  v_new    text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (30, 'public.rentals_waive_rent_charge(uuid)',
$p$    UPDATE public.rental_rent_charges SET waived_at = now() WHERE id = p_charge_id;
$p$,
$q$    UPDATE public.rental_rent_charges SET waived_at = now() WHERE id = p_charge_id;
    -- CHANGED 20261228141830 (HOM-06): the tenant hears it.
    PERFORM public.rentals_notify((SELECT t.tenant_id FROM public.rental_tenancies t WHERE t.id = v_c.tenancy_id),
      CASE WHEN v_c.kind = 'rent' THEN 'Rent forgiven' ELSE 'Late fee forgiven' END,
      'Your landlord forgave the ' || CASE WHEN v_c.kind = 'rent' THEN 'rent' ELSE 'late fee' END || ' of '
        || to_char(v_c.amount_cents / 100.0, 'FM$999,999,990.00') || ' due ' || to_char(v_c.due_on, 'FMMon FMDD') || '. You don''t owe it.',
      '/rentals?tab=rent&home=' || v_c.tenancy_id::text, false);
$q$),
      (40, 'public.rentals_rent_ledger(uuid)',
$p$'waived', c.waived_at IS NOT NULL)$p$,
$q$'waived', c.waived_at IS NOT NULL,
                          'restorable', COALESCE(c.waived_at > now() - interval '30 days', false))$q$),
      (50, 'public.rentals_rent_ledger(uuid)',
$p$      'next_due_on', CASE WHEN$p$,
$q$      'earliest_start_on', CASE WHEN v_t.status = 'active' THEN public.rentals_rent_earliest_start(p_tenancy_id) END,
      'next_due_on', CASE WHEN$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes rent %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes rent %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;

-- The landlord puts back a rent or a late fee they forgave, within 30 days. The tenant is told.
CREATE OR REPLACE FUNCTION public.rentals_unwaive_rent_charge(p_charge_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_c public.rental_rent_charges%ROWTYPE;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_c FROM public.rental_rent_charges WHERE id = p_charge_id FOR UPDATE;
  IF NOT FOUND OR public.rentals_rent_side(v_c.tenancy_id, v_uid) IS DISTINCT FROM 'landlord' THEN
    RAISE EXCEPTION 'charge_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_c.waived_at IS NULL THEN
    RETURN;
  END IF;
  IF v_c.waived_at <= now() - interval '30 days' THEN
    RAISE EXCEPTION 'charge_not_restorable' USING ERRCODE = '22023';
  END IF;
  -- on_time_at is final in rentals_rent_sweep: a rent the tenant was told is forgiven never earns a late fee.
  UPDATE public.rental_rent_charges
     SET waived_at = NULL, on_time_at = CASE WHEN kind = 'rent' THEN COALESCE(on_time_at, now()) ELSE on_time_at END
   WHERE id = p_charge_id;
  PERFORM public.rentals_notify((SELECT t.tenant_id FROM public.rental_tenancies t WHERE t.id = v_c.tenancy_id),
    CASE WHEN v_c.kind = 'rent' THEN 'Rent put back' ELSE 'Late fee put back' END,
    'Your landlord put back the ' || CASE WHEN v_c.kind = 'rent' THEN 'rent' ELSE 'late fee' END || ' of '
      || to_char(v_c.amount_cents / 100.0, 'FM$999,999,990.00') || ' due ' || to_char(v_c.due_on, 'FMMon FMDD') || '. No late fee is added for it.',
    '/rentals?tab=rent&home=' || v_c.tenancy_id::text, true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_unwaive_rent_charge(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_unwaive_rent_charge(uuid) TO authenticated, service_role;
