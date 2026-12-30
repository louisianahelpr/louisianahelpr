-- HOM-13 (homes audit 12-27; owner yes 2026-12-30): the deposit deadline counts from the day the LEASE ended.
--
-- WHAT WAS WRONG
--   The "Return by" day was one month after someone tapped End tenancy. A lease that ended Nov 30 and was tapped Dec 20
--   showed Jan 20, three weeks later than the law. Nothing asked when the lease ended.
--
-- THE LAW, read at legis.la.gov on 2026-12-30
--   R.S. 9:3251(A), as amended by Acts 2026, No. 63: a deposit "shall be returned to the tenant or lessee of residential
--   or dwelling premises within one month after the lease shall terminate".
--   R.S. 9:3252(A): a willful failure gives the tenant the part wrongfully kept and three hundred dollars or twice that
--   part, whichever is greater.
--
-- FIX
--   1. rental_tenancies.lease_ended_on, the day the person ending the tenancy says the lease ended. rentals_end_tenancy
--      asks for it on a live tenancy (required, not to come, not before the two were connected) and tells the other
--      person the day, so a wrong one is noticed.
--   2. rentals_deposit_due is the one place the deadline is counted: a month after that day. A tenancy that ended before
--      this, or whose tenant deleted their account, has no such day and keeps the day it was ended.
--   3. rentals_deposit and the daily reminder both read it.
--   What stays open after the end (30 days to record a deposit, 90 days for the rent record) still counts from the tap.
--
-- RESTATED FROM THE NEWEST DEFINITION, read with pg_get_functiondef after every migration (each equal to production by
-- md5 on 2026-12-30): rentals_end_tenancy, rentals_deposit, rentals_deposit_sweep. Changes are marked.
-- MONEY: none moves; a record and its reminders. AUTHZ: unchanged (the tenancy's own landlord or tenant).
-- REPLAY-SAFE: applied 3x. Proof: src/test/pglite/homesLaw1230.pglite.mjs (SKIP=lease_end red).

ALTER TABLE public.rental_tenancies ADD COLUMN IF NOT EXISTS lease_ended_on date;
COMMENT ON COLUMN public.rental_tenancies.lease_ended_on IS
  'The day the lease ended, as the person who ended the tenancy gave it (20261230171101). The deposit deadline (R.S. 9:3251) counts from it. NULL: ended before this was asked, or by an account deletion.';

-- The day a deposit is due back: one month after the lease ended.
CREATE OR REPLACE FUNCTION public.rentals_deposit_due(p_lease_ended_on date, p_ended_at timestamptz)
RETURNS date
LANGUAGE sql
STABLE
SET search_path TO ''
AS $fn$
  SELECT (COALESCE(p_lease_ended_on, (p_ended_at AT TIME ZONE 'America/Chicago')::date) + interval '1 month')::date;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit_due(date, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_deposit_due(date, timestamptz) TO service_role;

-- One function, not two: the old one-argument door would keep ending a tenancy without the day.
DROP FUNCTION IF EXISTS public.rentals_end_tenancy(uuid);
CREATE OR REPLACE FUNCTION public.rentals_end_tenancy(p_tenancy_id uuid, p_lease_ended_on date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_t public.rental_tenancies%ROWTYPE;
  v_label text;
  v_today date := public.shop_local_today();
  v_ended text;
  v_due text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- CHANGED 20261230171101 (HOM-13): the row is read and held first, so the day is judged against this very tenancy.
  SELECT * INTO v_t FROM public.rental_tenancies
   WHERE id = p_tenancy_id AND status IN ('invited', 'joining', 'active') AND (landlord_id = v_uid OR tenant_id = v_uid)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A live tenancy ends with the day the LEASE ended: never a guess from the day of the tap, never a day to come, never
  -- before the two were connected. An unused invite or a request to join has no lease, so it needs no day.
  IF v_t.status = 'active' THEN
    IF p_lease_ended_on IS NULL THEN
      RAISE EXCEPTION 'lease_end_day_required' USING ERRCODE = '22023';
    END IF;
    IF p_lease_ended_on > v_today
       OR p_lease_ended_on < (COALESCE(v_t.accepted_at, v_t.created_at) AT TIME ZONE 'America/Chicago')::date THEN
      RAISE EXCEPTION 'bad_lease_end_day' USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE public.rental_tenancies
     SET status = CASE WHEN status IN ('invited', 'joining') THEN 'revoked' ELSE 'ended' END, ended_at = now(),
         lease_ended_on = CASE WHEN status = 'active' THEN p_lease_ended_on END
   WHERE id = p_tenancy_id AND status IN ('invited', 'joining', 'active')
     AND (landlord_id = v_uid OR tenant_id = v_uid)
  RETURNING * INTO v_t;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (Q2068): an active tenancy that just ended tells the other party, in the app. Never the caller, never
  -- the invitee of an unused invite (revoked), never a deleted account (tenant_id / landlord_id null).
  IF v_t.status = 'ended' THEN
    SELECT p.label INTO v_label FROM public.rental_properties p WHERE p.id = v_t.property_id;
    v_label := COALESCE(NULLIF(btrim(v_label), ''), 'your rental');
    v_ended := to_char(v_t.lease_ended_on, 'FMMon FMDD, YYYY');
    v_due := to_char(public.rentals_deposit_due(v_t.lease_ended_on, v_t.ended_at), 'FMMon FMDD, YYYY');
    IF v_uid = v_t.landlord_id AND v_t.tenant_id IS NOT NULL THEN
      PERFORM public.rentals_notify(v_t.tenant_id, 'Tenancy ended',
        'Your landlord ended your tenancy at ' || v_label || '. They say the lease ended ' || v_ended || '. If that day is wrong, message them under Homes. Your rent, deposit and lease records stay there.',
        '/rentals?tab=rent&home=' || v_t.id::text, false);
    ELSIF v_uid = v_t.tenant_id AND v_t.landlord_id IS NOT NULL THEN
      PERFORM public.rentals_notify(v_t.landlord_id, 'Tenancy ended',
        'Your tenant ended their tenancy at ' || v_label || '. They say the lease ended ' || v_ended || '. If you hold a deposit, return it or send an itemized statement by ' || v_due || ' (La. R.S. 9:3251).',
        '/rentals?tab=own&home=' || v_t.id::text, false);
    END IF;
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_end_tenancy(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_end_tenancy(uuid, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_deposit(p_tenancy_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_side text;
  v_d public.rental_deposits%ROWTYPE;
  v_due date;
  v_visible boolean;
BEGIN
  PERFORM public.require_feature('rentals');
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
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
REVOKE ALL ON FUNCTION public.rentals_deposit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_deposit(uuid) TO authenticated, service_role;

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
  RETURN jsonb_build_object('reminders', v_n, 'address_notices', v_notices);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_deposit_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_deposit_sweep() TO service_role;
