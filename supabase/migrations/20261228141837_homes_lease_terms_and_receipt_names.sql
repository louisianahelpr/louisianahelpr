-- HOM-09, HOM-42 (homes audit 12-27).
--
-- WHAT WAS WRONG
--   HOM-09  A lease could be signed and sent with an end date a year before its start, rent due on day 45 and 2 days'
--           notice. The server looked only for blanks, and a signed lease is final.
--   HOM-42  A rent receipt named neither the tenant, the landlord, the street nor the rent it paid.
--
-- FIX
--   1. rentals_lease_bad_terms names every answer that cannot be true, and rentals_lease_send refuses the lease
--      (lease_terms_impossible) while there is one. The screen checks the same rules first (leaseTermProblems in
--      src/lib/rentals/leaseTerms.ts; src/test/homesAudit1227/leaseTerms.test.ts holds the two lists equal). No clause
--      of the lease changes.
--   2. rentals_rent_ledger adds the names of the two people (first name and last initial) and the street address, which
--      both already know, for the receipt. It answers tenancy_not_found unless the tenancy is live or has ended:
--      someone who only opened an invite, or was told no, never reads the street here.
--
-- MONEY: a record only. AUTHZ: the ledger answers only the tenancy's two sides, and only once the landlord said yes.
-- REPLAY-SAFE: applied 3x. Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-02, HOM-09, HOM-42).

-- A typed amount in cents, or null when it is not one ("$1,250.00" is 125000).
CREATE OR REPLACE FUNCTION public.rentals_lease_cents(p_typed text)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT CASE WHEN regexp_replace(COALESCE(p_typed, ''), '[$,\s]', '', 'g') ~ '^[0-9]{1,7}(\.[0-9]{1,2})?$'
              THEN round(regexp_replace(p_typed, '[$,\s]', '', 'g')::numeric * 100)::bigint END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_cents(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_cents(text) TO service_role;

-- A typed day (YYYY-MM-DD), or null when there is no such day.
CREATE OR REPLACE FUNCTION public.rentals_lease_day(p_typed text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $fn$
BEGIN
  IF p_typed IS NULL OR p_typed !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RETURN NULL;
  END IF;
  RETURN make_date(left(p_typed, 4)::int, substr(p_typed, 6, 2)::int, right(p_typed, 2)::int);
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_day(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_day(text) TO service_role;

-- The answers that can't be true, by their key. Only filled blanks are judged: an empty one is rentals_lease_missing's.
CREATE OR REPLACE FUNCTION public.rentals_lease_bad_terms(p_fields jsonb)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH f AS (
    SELECT public.rentals_lease_day(p_fields ->> 'start_date') AS starts,
           public.rentals_lease_day(p_fields ->> 'end_date') AS ends,
           public.rentals_lease_day(p_fields ->> 'early_move_in_date') AS early,
           public.rentals_lease_cents(p_fields ->> 'rent_amount') AS rent,
           CASE WHEN p_fields ->> 'rent_due_day' ~ '^[0-9]{1,3}$' THEN (p_fields ->> 'rent_due_day')::int END AS due_day,
           CASE WHEN p_fields ->> 'late_after_day' ~ '^[0-9]{1,3}$' THEN (p_fields ->> 'late_after_day')::int END AS late_day,
           CASE WHEN p_fields ->> 'monthly_notice_days' ~ '^[0-9]{1,4}$' THEN (p_fields ->> 'monthly_notice_days')::int END AS notice
  )
  SELECT COALESCE(array_agg(b.key ORDER BY b.key), '{}'::text[])
    FROM f
    CROSS JOIN LATERAL (VALUES
      -- lease terms BEGIN
      ('start_date', COALESCE(p_fields ->> 'start_date', '') <> '' AND f.starts IS NULL),
      ('end_date', p_fields ->> 'term_kind' = 'fixed' AND COALESCE(p_fields ->> 'end_date', '') <> ''
                   AND (f.ends IS NULL OR f.ends <= f.starts)),
      ('early_move_in_date', p_fields ->> 'early_move_in' = 'true' AND COALESCE(p_fields ->> 'early_move_in_date', '') <> ''
                             AND (f.early IS NULL OR f.early > f.starts)),
      ('monthly_notice_days', COALESCE(p_fields ->> 'monthly_notice_days', '') <> '' AND (f.notice IS NULL OR f.notice < 10 OR f.notice > 365)),
      ('rent_amount', COALESCE(p_fields ->> 'rent_amount', '') <> '' AND (f.rent IS NULL OR f.rent <= 0)),
      ('rent_due_day', COALESCE(p_fields ->> 'rent_due_day', '') <> '' AND (f.due_day IS NULL OR f.due_day NOT BETWEEN 1 AND 28)),
      ('late_after_day', COALESCE(p_fields ->> 'late_after_day', '') <> ''
                         AND (f.late_day IS NULL OR f.late_day NOT BETWEEN 1 AND 31 OR f.late_day < f.due_day)),
      ('first_rent_amount', COALESCE(p_fields ->> 'first_rent_amount', '') <> '' AND public.rentals_lease_cents(p_fields ->> 'first_rent_amount') IS NULL),
      ('deposit_amount', COALESCE(p_fields ->> 'deposit_amount', '') <> '' AND public.rentals_lease_cents(p_fields ->> 'deposit_amount') IS NULL),
      ('late_fee', COALESCE(p_fields ->> 'late_fee', '') <> '' AND public.rentals_lease_cents(p_fields ->> 'late_fee') IS NULL)
      -- lease terms END
    ) AS b(key, bad)
   WHERE b.bad;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_bad_terms(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_bad_terms(jsonb) TO service_role;

-- rentals_lease_send, restated from its newest definition. CHANGED only where marked.
CREATE OR REPLACE FUNCTION public.rentals_lease_send(p_lease_id uuid, p_template_version text, p_fields jsonb, p_body_sha256 text, p_signed_name text, p_consent boolean, p_initials text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_l public.rental_leases%ROWTYPE;
  v_name text;
  v_t public.rental_tenancies%ROWTYPE;
  v_home text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_l := public.rentals_lease_for_action(p_lease_id, 'landlord', 'draft');
  IF p_template_version IS DISTINCT FROM v_l.template_version OR p_fields IS NULL OR p_fields IS DISTINCT FROM v_l.fields THEN
    RAISE EXCEPTION 'lease_changed' USING ERRCODE = '22023';
  END IF;
  IF p_body_sha256 IS NULL OR p_body_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'bad_lease_fields' USING ERRCODE = '22023';
  END IF;
  IF cardinality(public.rentals_lease_missing(v_l.template_version, v_l.fields)) > 0 THEN
    RAISE EXCEPTION 'lease_incomplete' USING ERRCODE = '22023';
  END IF;
  -- CHANGED 20261228141837 (HOM-09): terms that can't be true are never signed.
  IF cardinality(public.rentals_lease_bad_terms(v_l.fields)) > 0 THEN
    RAISE EXCEPTION 'lease_terms_impossible' USING ERRCODE = '22023', DETAIL = array_to_string(public.rentals_lease_bad_terms(v_l.fields), ', ');
  END IF;
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'lease_consent_required' USING ERRCODE = '22023';
  END IF;
  IF (SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), '{}'::text[]) FROM unnest(COALESCE(p_initials, '{}'::text[])) k)
       IS DISTINCT FROM public.rentals_lease_initial_keys(v_l.fields) THEN
    RAISE EXCEPTION 'lease_initials_required' USING ERRCODE = '22023';
  END IF;
  v_name := public.rentals_lease_signature(p_signed_name);
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  SELECT left(p.label || COALESCE(', ' || NULLIF(u.label, ''), '') || ' (' || p.street_address || ', ' || p.city || ' ' || p.zip_code || ')', 400)
    INTO v_home
    FROM public.rental_properties p LEFT JOIN public.rental_units u ON u.id = v_t.unit_id
   WHERE p.id = v_t.property_id;
  UPDATE public.rental_leases
     SET status = 'sent', body_sha256 = p_body_sha256, blanks_sha256 = public.rentals_lease_blanks_sha256(v_l.template_version, v_l.fields),
         landlord_signed_name = v_name, landlord_signed_at = now(),
         landlord_consent_at = now(), landlord_initials = public.rentals_lease_initial_keys(v_l.fields),
         landlord_id = v_t.landlord_id, tenant_id = v_t.tenant_id, home_label = v_home,
         sent_at = clock_timestamp(), change_request = NULL, updated_at = now()
   WHERE id = v_l.id;
  PERFORM public.rentals_notify(v_t.tenant_id, 'Lease ready to sign',
    'Your landlord signed your lease and sent it to you. Read it and sign it under Homes.', '/rentals', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.rentals_lease_send(uuid, text, jsonb, text, text, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease_send(uuid, text, jsonb, text, text, boolean, text[]) TO authenticated, service_role;

DO $migrate$
DECLARE
  r        record;
  v_def    text;
  v_new    text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- The record now names a street and two people, so someone who only opened an invite (joining), or was told no
      -- (revoked), reads none of it: the same answer rentals_deposit and rentals_lease give.
      (10, 'public.rentals_rent_ledger(uuid)',
$p$  IF v_side IS NULL THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
$p$,
$q$  -- CHANGED 20261228141837 (HOM-42): only a tenancy that is live or has ended has a record to read.
  IF v_side IS NULL OR v_t.status NOT IN ('active', 'ended') THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
$q$),
      (20, 'public.rentals_rent_ledger(uuid)',
$p$    'home', (SELECT jsonb_build_object('label', rp.label, 'unit_label', u.label, 'city', rp.city, 'zip_code', rp.zip_code)
$p$,
$q$    -- CHANGED 20261228141837 (HOM-42): the street, and the two names below, for the receipt both sides download.
    'tenant_name', (SELECT public.member_display_name(pr.full_name, 'The tenant') FROM public.profiles pr WHERE pr.user_id = v_t.tenant_id),
    'landlord_name', (SELECT public.member_display_name(pr.full_name, 'The landlord') FROM public.profiles pr WHERE pr.user_id = v_t.landlord_id),
    'home', (SELECT jsonb_build_object('label', rp.label, 'unit_label', u.label, 'street_address', rp.street_address, 'city', rp.city, 'zip_code', rp.zip_code)
$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes lease %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes lease %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
