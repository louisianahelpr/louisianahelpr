-- HOM-32 (homes audit 12-27; owner yes 2026-12-30): when a landlord deletes their account, the tenant keeps the rent and
-- deposit records for 3 years, and the deletion waits while a deposit is not settled.
--
-- WHAT WAS WRONG
--   Deleting the landlord's account deleted the property, the tenancy and, with it, every rent charge, payment and the
--   deposit. The tenant's whole record vanished without a word, and a deposit nobody had returned went with it.
--
-- THE LAW, read at legis.la.gov on 2026-12-30
--   Louisiana Civil Code art. 3494(2): "An action for arrearages of rent and annuities" has a liberative prescription of
--   three years. The record is what a tenant shows if a claim for old rent comes. Three years from the day the account
--   goes covers every rent that was due before it. (R.S. 9:3251, 9:3252: the deposit itself.)
--
-- FIX
--   1. rental_kept_records: the tenant's own copy, exactly what their screen showed (rentals_rent_ledger and
--      rentals_deposit), with the landlord's first name and last initial, until kept_until. It is the tenant's: it goes with
--      their account. Nobody else reads it.
--   2. rentals_keep_records(landlord) writes the copies. The account deletion calls it before it removes anything. Two
--      triggers write one too, should a deletion ever skip that step, and tell the tenant when the tenancy goes.
--   3. rentals_rent_ledger, rentals_deposit and rentals_my_ended_deposits answer from the copy once the tenancy is gone.
--   4. rentals_deposit_to_settle(landlord): the tenancy whose recorded deposit has no statement yet. The account deletion
--      asks it and waits (accountPurge.ts). While Homes is closed for that person it answers nothing: they could not
--      settle it, so waiting would never end.
--   5. rentals_deposit_sweep (daily) deletes a copy once its three years are over.
--   6. Download My Data gives the tenant their copies.
--
-- RESTATED: rentals_rent_ledger and rentals_deposit keep their gates; their bodies move, unchanged, to *_of(tenancy, person)
-- (server-only) so the copy is made by the same words that draw the screen. rentals_my_ended_deposits gains kept_until.
-- MONEY: none moves. AUTHZ: a copy answers only its tenant; everything new is server-only.
-- REPLAY-SAFE: applied 3x. Proof: src/test/pglite/homesLaw1230.pglite.mjs (SKIP=keeps_the_record red).

CREATE TABLE IF NOT EXISTS public.rental_kept_records (
  -- The tenancy it came from. No foreign key: the tenancy is gone.
  tenancy_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rent jsonb NOT NULL CHECK (jsonb_typeof(rent) = 'object'),
  deposit jsonb NOT NULL CHECK (jsonb_typeof(deposit) = 'object'),
  kept_at timestamptz NOT NULL DEFAULT now(),
  kept_until date NOT NULL
);
CREATE INDEX IF NOT EXISTS rental_kept_records_tenant_idx ON public.rental_kept_records (tenant_id);
ALTER TABLE public.rental_kept_records ENABLE ROW LEVEL SECURITY;
-- Q807: the table refuses a write from a session whose email is not confirmed.
SELECT public.attach_unconfirmed_email_gate();
REVOKE ALL ON TABLE public.rental_kept_records FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_kept_records TO service_role;
COMMENT ON TABLE public.rental_kept_records IS
  'A tenant''s own copy of the rent and deposit record of a home whose landlord deleted their account (20261230171103), for 3 years (La. C.C. art. 3494). Read through rentals_rent_ledger / rentals_deposit; written by rentals_keep_records and two triggers.';

-- 1. The two records for one person of the tenancy: the screens' own bodies, moved here as they were.
CREATE OR REPLACE FUNCTION public.rentals_rent_ledger_of(p_tenancy_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := p_uid;
  v_side text;
  v_plan public.rental_rent_plans%ROWTYPE;
  v_owed bigint;
  v_paid bigint;
  v_t public.rental_tenancies%ROWTYPE;
  v_today date := public.shop_local_today();
BEGIN
  -- An ended tenancy's record stays readable by both sides.
  SELECT * INTO v_t FROM public.rental_tenancies t WHERE t.id = p_tenancy_id;
  v_side := CASE WHEN v_t.landlord_id = v_uid THEN 'landlord' WHEN v_t.tenant_id = v_uid THEN 'tenant' END;
  -- CHANGED 20261228141837 (HOM-42): only a tenancy that is live or has ended has a record to read.
  IF v_side IS NULL OR v_t.status NOT IN ('active', 'ended') THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_plan FROM public.rental_rent_plans WHERE tenancy_id = p_tenancy_id;
  SELECT COALESCE(sum(amount_cents), 0) INTO v_owed FROM public.rental_rent_charges
   WHERE tenancy_id = p_tenancy_id AND waived_at IS NULL AND due_on <= v_today;
  SELECT COALESCE(sum(amount_cents), 0) INTO v_paid FROM public.rental_rent_payments
   WHERE tenancy_id = p_tenancy_id AND status = 'confirmed';
  RETURN jsonb_build_object(
    'side', v_side,
    'tenancy_status', v_t.status,
    'lease_ends_on', v_t.lease_ends_on,
    -- Writes stay open while the tenancy is live and for 90 days after it ended (then read-only).
    'open', v_t.status = 'active' OR (v_t.status = 'ended' AND v_t.ended_at > now() - interval '90 days'),
    'open_until', CASE WHEN v_t.status = 'ended' THEN ((v_t.ended_at + interval '90 days') AT TIME ZONE 'America/Chicago')::date END,
    -- Which home (for the receipts, R5): the property label, unit, city and ZIP; never the other side's id.
    -- CHANGED 20261228141837 (HOM-42): the street, and the two names below, for the receipt both sides download.
    'tenant_name', (SELECT public.member_display_name(pr.full_name, 'The tenant') FROM public.profiles pr WHERE pr.user_id = v_t.tenant_id),
    'landlord_name', (SELECT public.member_display_name(pr.full_name, 'The landlord') FROM public.profiles pr WHERE pr.user_id = v_t.landlord_id),
    'home', (SELECT jsonb_build_object('label', rp.label, 'unit_label', u.label, 'street_address', rp.street_address, 'city', rp.city, 'zip_code', rp.zip_code)
               FROM public.rental_tenancies t
               JOIN public.rental_properties rp ON rp.id = t.property_id
               JOIN public.rental_units u ON u.id = t.unit_id
              WHERE t.id = p_tenancy_id),
    'plan', CASE WHEN v_plan.tenancy_id IS NULL THEN NULL ELSE jsonb_build_object(
      'amount_cents', v_plan.amount_cents, 'frequency', v_plan.frequency, 'first_due_on', v_plan.first_due_on,
      'grace_days', v_plan.grace_days, 'late_fee_cents', v_plan.late_fee_cents, 'pay_methods', to_jsonb(v_plan.pay_methods),
      'earliest_start_on', CASE WHEN v_t.status = 'active' THEN public.rentals_rent_earliest_start(p_tenancy_id) END,
      'next_due_on', CASE WHEN v_t.status = 'active' THEN public.rentals_rent_next_due(v_plan.first_due_on, v_plan.frequency,
                       GREATEST(v_today + 1, (SELECT COALESCE(max(due_on) + 1, v_today) FROM public.rental_rent_charges
                                                   WHERE tenancy_id = p_tenancy_id AND kind = 'rent'))) END) END,
    'balance_cents', v_owed - v_paid,
    'charges', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'due_on', c.due_on,
                          'amount_cents', c.amount_cents, 'waived', c.waived_at IS NOT NULL,
                          'restorable', COALESCE(c.waived_at > now() - interval '30 days', false)) ORDER BY c.due_on, c.kind)
                          FROM public.rental_rent_charges c WHERE c.tenancy_id = p_tenancy_id), '[]'::jsonb),
    'payments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'amount_cents', p.amount_cents, 'paid_on', p.paid_on,
                          'method', p.pay_method, 'reported_by', p.reported_by, 'status', p.status, 'decline_reason', p.decline_reason,
                          'decided_at', p.decided_at, 'corrections', p.corrections,
                          'correctable_until', CASE WHEN p.status = 'confirmed' AND p.decided_at > now() - interval '30 days'
                                                    THEN p.decided_at + interval '30 days' END,
                          'disputes', p.tenant_disputes)
                          ORDER BY p.paid_on, p.created_at)
                          FROM public.rental_rent_payments p WHERE p.tenancy_id = p_tenancy_id), '[]'::jsonb));
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_rent_ledger_of(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_rent_ledger_of(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_deposit_of(p_tenancy_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := p_uid;
  v_t public.rental_tenancies%ROWTYPE;
  v_side text;
  v_d public.rental_deposits%ROWTYPE;
  v_due date;
  v_visible boolean;
BEGIN
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = p_tenancy_id;
  v_side := CASE WHEN v_t.landlord_id = v_uid THEN 'landlord' WHEN v_t.tenant_id = v_uid THEN 'tenant' END;
  IF v_side IS NULL OR v_t.status NOT IN ('active', 'ended') THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_d FROM public.rental_deposits WHERE tenancy_id = p_tenancy_id;
  v_visible := v_t.status = 'ended'
               AND (v_t.ended_by = 'tenant' OR (v_t.lease_ends_on IS NOT NULL AND v_t.lease_ends_on <= public.shop_local_today()));
  v_due := CASE WHEN v_t.status = 'ended' AND v_t.ended_at IS NOT NULL
                THEN public.rentals_deposit_due(v_t.lease_ended_on, v_t.ended_at) END;
  RETURN jsonb_build_object(
    'side', v_side,
    'tenancy_status', v_t.status,
    'ended_by', v_t.ended_by,
    'lease_ends_on', v_t.lease_ends_on,
    -- CHANGED 20261230171101 (HOM-13): the day the lease ended, which the return clock counts from.
    'lease_ended_on', CASE WHEN v_t.status = 'ended' THEN COALESCE(v_t.lease_ended_on, (v_t.ended_at AT TIME ZONE 'America/Chicago')::date) END,
    -- The landlord may still record it: live, or ended in the last 30 days, and not settled.
    'can_record', v_side = 'landlord' AND v_d.settled_at IS NULL
                  AND (v_t.status = 'active' OR v_t.ended_at > now() - interval '30 days'),
    'forwarding_address', CASE WHEN v_side = 'tenant' OR v_visible THEN v_d.forwarding_address END,
    'has_forwarding_address', v_d.forwarding_address IS NOT NULL,
    'address_visible_to_landlord', v_visible AND v_d.forwarding_address IS NOT NULL,
    'deposit', CASE WHEN v_d.amount_cents IS NULL THEN NULL ELSE jsonb_build_object(
      'amount_cents', v_d.amount_cents,
      'received_on', v_d.received_on,
      'return_by', v_due,
      'returned_cents', v_d.returned_cents,
      'deductions', v_d.deductions,
      'returned_on', v_d.returned_on,
      'settled_at', v_d.settled_at) END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit_of(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_deposit_of(uuid, uuid) TO service_role;

-- 2. A tenant's kept copy of one part ('rent' or 'deposit'), once the tenancy is gone; else NULL.
CREATE OR REPLACE FUNCTION public.rentals_kept_record(p_tenancy_id uuid, p_uid uuid, p_part text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE p_part WHEN 'rent' THEN k.rent WHEN 'deposit' THEN k.deposit END || jsonb_build_object('kept_until', k.kept_until)
    FROM public.rental_kept_records k
   WHERE k.tenancy_id = p_tenancy_id AND k.tenant_id = p_uid AND k.kept_until >= public.shop_local_today()
     AND NOT EXISTS (SELECT 1 FROM public.rental_tenancies t WHERE t.id = k.tenancy_id);
$fn$;
REVOKE ALL ON FUNCTION public.rentals_kept_record(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_kept_record(uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_rent_ledger(p_tenancy_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_kept jsonb;
BEGIN
  PERFORM public.require_feature('rentals');
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_kept := public.rentals_kept_record(p_tenancy_id, v_uid, 'rent');
  RETURN COALESCE(v_kept, public.rentals_rent_ledger_of(p_tenancy_id, v_uid));
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_rent_ledger(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_rent_ledger(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_deposit(p_tenancy_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_kept jsonb;
BEGIN
  PERFORM public.require_feature('rentals');
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_kept := public.rentals_kept_record(p_tenancy_id, v_uid, 'deposit');
  RETURN COALESCE(v_kept, public.rentals_deposit_of(p_tenancy_id, v_uid));
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_deposit(uuid) TO authenticated, service_role;

-- One more column needs a new function (a TABLE result can't be widened in place).
DROP FUNCTION IF EXISTS public.rentals_my_ended_deposits();
CREATE OR REPLACE FUNCTION public.rentals_my_ended_deposits()
 RETURNS TABLE(tenancy_id uuid, side text, label text, unit_label text, settled boolean, kept_until date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT x.* FROM (
  SELECT t.id, CASE WHEN t.landlord_id = v_uid THEN 'landlord' ELSE 'tenant' END, rp.label, u.label, d.settled_at IS NOT NULL, NULL::date
    FROM public.rental_tenancies t
    LEFT JOIN public.rental_deposits d ON d.tenancy_id = t.id
    JOIN public.rental_properties rp ON rp.id = t.property_id
    JOIN public.rental_units u ON u.id = t.unit_id
   WHERE t.status = 'ended'
     AND (t.landlord_id = v_uid OR t.tenant_id = v_uid)
     AND ((d.amount_cents IS NOT NULL AND (d.settled_at IS NULL OR d.settled_at > now() - interval '90 days'))
          OR t.ended_at > now() - interval '90 days')
   ORDER BY t.ended_at DESC) x
  UNION ALL
  -- ADDED 20261230171103 (HOM-32): the records kept for a tenant whose landlord's account is gone.
  SELECT x.* FROM (
  SELECT k.tenancy_id, 'tenant'::text, COALESCE(k.rent #>> '{home,label}', 'Your home'), COALESCE(k.rent #>> '{home,unit_label}', ''),
         (k.deposit #>> '{deposit,settled_at}') IS NOT NULL, k.kept_until
    FROM public.rental_kept_records k
   WHERE k.tenant_id = v_uid AND k.kept_until >= public.shop_local_today()
     AND NOT EXISTS (SELECT 1 FROM public.rental_tenancies t WHERE t.id = k.tenancy_id)
   ORDER BY k.kept_at DESC) x;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_my_ended_deposits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_my_ended_deposits() TO authenticated, service_role;

-- 3. One tenancy's copy; answers how many it kept, 0 or 1. Only a tenancy that was live or ended, whose tenant still has an account, and that has a rent or
--    deposit record. A second run (a deletion tried again) refreshes the copy but keeps the landlord's name: by then the
--    account may already have lost it.
CREATE OR REPLACE FUNCTION public.rentals_keep_record(p_tenancy_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_t public.rental_tenancies%ROWTYPE;
  v_rent jsonb;
  v_deposit jsonb;
BEGIN
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = p_tenancy_id;
  IF NOT FOUND OR v_t.tenant_id IS NULL OR v_t.status NOT IN ('active', 'ended') THEN
    RETURN 0;
  END IF;
  v_rent := public.rentals_rent_ledger_of(v_t.id, v_t.tenant_id);
  v_deposit := public.rentals_deposit_of(v_t.id, v_t.tenant_id);
  IF v_rent -> 'plan' = 'null'::jsonb AND jsonb_array_length(v_rent -> 'charges') = 0 AND jsonb_array_length(v_rent -> 'payments') = 0
     AND v_deposit -> 'deposit' = 'null'::jsonb THEN
    RETURN 0;
  END IF;
  -- The account goes, so the tenancy is over and nothing in it can change any more.
  v_rent := v_rent || jsonb_build_object('tenancy_status', 'ended', 'open', false, 'open_until', NULL);
  IF v_rent -> 'plan' <> 'null'::jsonb THEN
    v_rent := jsonb_set(v_rent, '{plan}', (v_rent -> 'plan') || jsonb_build_object('next_due_on', NULL, 'earliest_start_on', NULL));
  END IF;
  v_deposit := v_deposit || jsonb_build_object('tenancy_status', 'ended', 'can_record', false);
  INSERT INTO public.rental_kept_records AS k (tenancy_id, tenant_id, rent, deposit, kept_until)
  VALUES (v_t.id, v_t.tenant_id, v_rent, v_deposit, (public.shop_local_today() + interval '3 years')::date)
  ON CONFLICT (tenancy_id) DO UPDATE
    SET rent = EXCLUDED.rent || jsonb_build_object('landlord_name', k.rent -> 'landlord_name', 'home', COALESCE(NULLIF(EXCLUDED.rent -> 'home', 'null'::jsonb), k.rent -> 'home')),
        deposit = EXCLUDED.deposit, kept_until = EXCLUDED.kept_until;
  RETURN 1;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_keep_record(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_keep_record(uuid) TO service_role;

-- 4. Every tenant's copy, before a landlord's account is removed (accountPurge.ts). Answers how many were kept (0 for no landlord).
CREATE OR REPLACE FUNCTION public.rentals_keep_records(p_landlord_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v record;
  v_n integer := 0;
BEGIN
  FOR v IN SELECT id FROM public.rental_tenancies WHERE landlord_id = p_landlord_id AND status IN ('active', 'ended') ORDER BY id LOOP
    v_n := v_n + public.rentals_keep_record(v.id);
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_keep_records(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_keep_records(uuid) TO service_role;

-- 5. The tenancy whose recorded deposit still has no statement, for a landlord who can send one; else NULL.
CREATE OR REPLACE FUNCTION public.rentals_deposit_to_settle(p_landlord_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT t.id
    FROM public.rental_tenancies t JOIN public.rental_deposits d ON d.tenancy_id = t.id
   WHERE t.landlord_id = p_landlord_id AND t.status IN ('active', 'ended')
     AND d.amount_cents IS NOT NULL AND d.settled_at IS NULL
     AND public.feature_enabled_for_user('rentals', p_landlord_id)
   ORDER BY t.ended_at NULLS LAST, t.id
   LIMIT 1;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit_to_settle(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_deposit_to_settle(uuid) TO service_role;

-- 6. The net under the deletion: the copy is made when the property goes (its name and street are still there), or when a
--    tenancy goes by itself. The tenant is told once, when the tenancy goes. A home with people is never removed any other
--    way (rentals_place_in_use), so this is always the landlord's account.
CREATE OR REPLACE FUNCTION public.rentals_keep_before_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v record;
  v_home text;
  v_until date;
BEGIN
  IF TG_TABLE_NAME = 'rental_properties' THEN
    FOR v IN SELECT id FROM public.rental_tenancies WHERE property_id = OLD.id AND status IN ('active', 'ended') LOOP
      PERFORM public.rentals_keep_record(v.id);
    END LOOP;
    RETURN OLD;
  END IF;
  IF OLD.tenant_id IS NULL OR OLD.status NOT IN ('active', 'ended') THEN
    RETURN OLD;
  END IF;
  -- With its property already gone the copy above is the good one: a new one would have no street.
  IF NOT EXISTS (SELECT 1 FROM public.rental_kept_records k WHERE k.tenancy_id = OLD.id) THEN
    PERFORM public.rentals_keep_record(OLD.id);
  END IF;
  SELECT k.rent #>> '{home,label}', k.kept_until INTO v_home, v_until FROM public.rental_kept_records k WHERE k.tenancy_id = OLD.id;
  IF v_until IS NOT NULL THEN
    PERFORM public.rentals_notify(OLD.tenant_id, 'Your landlord''s account is closed',
      'Your rent and deposit records for ' || COALESCE(v_home, 'your rental') || ' stay under Homes until ' || to_char(v_until, 'FMMon FMDD, YYYY') || '. You can also get a copy with Download my data.',
      '/rentals?tab=rent&home=' || OLD.id::text, true);
  ELSIF OLD.status = 'active' THEN
    PERFORM public.rentals_notify(OLD.tenant_id, 'Your landlord''s account is closed',
      'Your rental is no longer connected in the app. No rent or deposit was recorded for it here.', '/rentals?tab=rent&home=' || OLD.id::text, true);
  END IF;
  RETURN OLD;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_keep_before_delete() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS rental_properties_keep_records ON public.rental_properties;
CREATE TRIGGER rental_properties_keep_records BEFORE DELETE ON public.rental_properties
  FOR EACH ROW EXECUTE FUNCTION public.rentals_keep_before_delete();
DROP TRIGGER IF EXISTS rental_tenancies_keep_record ON public.rental_tenancies;
CREATE TRIGGER rental_tenancies_keep_record BEFORE DELETE ON public.rental_tenancies
  FOR EACH ROW EXECUTE FUNCTION public.rentals_keep_before_delete();

-- 7. The daily sweep, restated from 20261230171101 with the one line that ends a copy's three years.
CREATE OR REPLACE FUNCTION public.rentals_deposit_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v record;
  v_due date;
  v_today date := public.shop_local_today();
  v_stage smallint;
  v_n integer := 0;
  v_notices integer := 0;
BEGIN
  FOR v IN
    SELECT d.tenancy_id, d.amount_cents, d.reminded_stage, t.landlord_id, t.ended_at, t.lease_ended_on
      FROM public.rental_deposits d
      JOIN public.rental_tenancies t ON t.id = d.tenancy_id
     WHERE d.settled_at IS NULL AND d.amount_cents IS NOT NULL
       AND t.status = 'ended' AND t.ended_at IS NOT NULL AND d.reminded_stage < 3
       AND public.feature_enabled_for_user('rentals', t.landlord_id)
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr
                        WHERE pr.user_id = t.landlord_id
                          AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                          AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
     FOR UPDATE OF d
  LOOP
    -- CHANGED 20261230171101 (HOM-13): counted from the day the lease ended.
    v_due := public.rentals_deposit_due(v.lease_ended_on, v.ended_at);
    v_stage := CASE WHEN v_today > v_due THEN 3 WHEN v_today >= v_due - 7 THEN 2 ELSE 1 END;
    IF v_stage > v.reminded_stage THEN
      UPDATE public.rental_deposits SET reminded_stage = v_stage, updated_at = now() WHERE tenancy_id = v.tenancy_id;
      PERFORM public.rentals_notify(v.landlord_id,
        CASE v_stage WHEN 3 THEN 'Deposit return is overdue' WHEN 2 THEN 'Deposit return due soon' ELSE 'Return the deposit' END,
        CASE v_stage
          WHEN 3 THEN 'The deposit (' || to_char(v.amount_cents / 100.0, 'FM$999,999,990.00') || ') was due back by ' || to_char(v_due, 'FMMon FMDD') || '. Louisiana law can make a landlord pay more for a late return. Record it under Homes.'
          WHEN 2 THEN 'Return the deposit, with an itemized list of anything you keep, by ' || to_char(v_due, 'FMMon FMDD') || '.'
          ELSE 'The lease ended. Louisiana gives you one month, until ' || to_char(v_due, 'FMMon FMDD') || ', to return the deposit with an itemized list of anything you keep.' END,
        '/rentals?tab=own&home=' || v.tenancy_id::text, v_stage >= 2);
      v_n := v_n + 1;
    END IF;
  END LOOP;
  -- The tenant's notice: the landlord can now see the forwarding address (once).
  FOR v IN
    SELECT d.tenancy_id, t.tenant_id
      FROM public.rental_deposits d
      JOIN public.rental_tenancies t ON t.id = d.tenancy_id
     WHERE d.forwarding_address IS NOT NULL AND d.address_shared_noticed_at IS NULL
       AND t.status = 'ended' AND t.tenant_id IS NOT NULL
       AND (t.ended_by = 'tenant' OR (t.lease_ends_on IS NOT NULL AND t.lease_ends_on <= v_today))
     FOR UPDATE OF d
  LOOP
    UPDATE public.rental_deposits SET address_shared_noticed_at = now(), updated_at = now() WHERE tenancy_id = v.tenancy_id;
    PERFORM public.rentals_notify(v.tenant_id, 'Forwarding address shared',
      'Your landlord can now see the forwarding address you gave, to send your deposit and any itemized statement. You can change it under Homes.',
      '/rentals?tab=rent&home=' || v.tenancy_id::text, false);
    v_notices := v_notices + 1;
  END LOOP;
  -- ADDED 20261230171103 (HOM-32): a record kept for a former tenant goes when its three years are over.
  DELETE FROM public.rental_kept_records WHERE kept_until < v_today;
  RETURN jsonb_build_object('reminders', v_n, 'address_notices', v_notices);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_deposit_sweep() TO service_role;

-- 8. Download My Data.
DO $migrate$
DECLARE
  r     record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'public.export_my_data(uuid)',
$p$  v_out := v_out || v_t; v_t := jsonb_build_object('rental_leases',$p$,
$q$  -- ADDED 20261230171103 (HOM-32): the member's own copy of a home whose landlord's account is gone.
  v_out := v_out || v_t; v_t := jsonb_build_object('rental_kept_records', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.kept_at), '[]'::jsonb) FROM public.rental_kept_records t
    WHERE t.tenant_id = v_uid));
  v_out := v_out || v_t; v_t := jsonb_build_object('rental_leases',$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes kept records %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes kept records %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
