-- HOM-10 (homes audit 12-27; owner yes 2026-12-30, and answer 32 "every adult signs"): every adult a lease names signs it
-- in their own account, and the lease counts as signed only then.
--
-- WHAT WAS WRONG
--   The form asks for "Every adult tenant, separated by commas", but a lease held one tenant signature. With two names on it
--   it said "Signed by both" after one of them signed, and the text named both as Tenant.
--
-- THE LAW, read at legis.la.gov on 2026-12-30
--   Louisiana Civil Code art. 1947: "When, in the absence of a legal requirement, the parties have contemplated a certain
--   form, it is presumed that they do not intend to be bound until the contract is executed in that form."
--   La. R.S. 9:2609(A)(1): an electronic signature "is attributable to a person if it was the act of the person". So each
--   adult signs in their own account, once, for one name on the lease. (The app doesn't check that the name typed is theirs.)
--
-- FIX
--   1. rental_lease_signers: one line for each person asked to sign, made when the landlord sends the lease.
--   2. rentals_lease_adults reads the adults out of the tenant_names answer ("Sam Renter, Alex Roommate", "Sam Renter and
--      Alex Roommate"; "Jr." belongs to the name before it). The app reads them the same way (leaseAdults in
--      src/lib/rentals/leaseAdults.ts; src/test/homesAudit1227/everyAdultSigns.test.ts runs both).
--   3. rentals_lease_send: two adults or more, and each must have joined this home already (lease_adults_not_joined), and
--      nobody may have joined whom the lease leaves out (lease_adults_missing). Each is told and gets a line. One name: as
--      before, this tenancy's tenant signs, whatever way they type their name.
--   4. rentals_lease_sign: each signs once (lease_you_signed), with a name on the lease that nobody has signed for yet
--      (lease_name_not_on_lease). The last one makes it signed; until then it is 'sent' and the landlord is told who signed.
--   5. Taken back, sent back for changes, or a tenant leaving: every signature goes, and the others are told. When the one
--      who leaves is the tenant whose card it was written on, the landlord keeps it as a draft with one who stays.
--   5b. Two trigger functions that are live now without SECURITY DEFINER, rentals_lease_drop_orphan and
--      rentals_lease_tenancy_ended, stop an account deletion on Postgres 17: the last person on a signed lease, and any
--      tenant whose tenancy is still active. Both are definers here.
--   6. A signed lease belongs to each person who signed it, whatever happens to the other accounts, and Download My Data has it.
--
-- OLD ROWS: production had no lease on 2026-12-30 (read-only count). A lease already sent gets its tenant's line below, so it
-- can still be signed when it names one adult; one that names more can't become signed by one person and is taken back and
-- sent again. A lease signed before this stays as it is (a signed lease is final) and shows the one name that signed it.
--
-- RESTATED FROM THE NEWEST DEFINITION, read with pg_get_functiondef after every migration (each equal to production by md5 on
-- 2026-12-30): rentals_lease, rentals_my_leases, rentals_lease_signed_json, rentals_lease_for_action, rentals_lease_send,
-- rentals_lease_sign, rentals_lease_withdraw, rentals_lease_request_changes, rentals_lease_bad_terms, and the three lease
-- triggers' functions. Changes are marked.
-- MONEY: none. AUTHZ: a tenant acts only on a lease they were sent, while they live there; the new helpers are server-only.
-- REPLAY-SAFE: applied 3x. Proof: src/test/pglite/homesLaw1230.pglite.mjs (SKIP=every_adult red).

CREATE TABLE IF NOT EXISTS public.rental_lease_signers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id uuid NOT NULL REFERENCES public.rental_leases(id) ON DELETE CASCADE,
  -- SET NULL: a signature outlives the account that made it.
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Their own place in the home (a housemate has one of their own).
  tenancy_id uuid REFERENCES public.rental_tenancies(id) ON DELETE SET NULL,
  -- The name as the lease has it, and as they typed it.
  signed_as text CHECK (signed_as IS NULL OR char_length(signed_as) BETWEEN 1 AND 400),
  signed_name text CHECK (signed_name IS NULL OR char_length(signed_name) BETWEEN 2 AND 120),
  signed_at timestamptz,
  consent_at timestamptz,
  initials text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rental_lease_signers_whole CHECK ((signed_at IS NULL) = (signed_name IS NULL) AND (signed_at IS NULL) = (consent_at IS NULL) AND (signed_at IS NULL) = (signed_as IS NULL)),
  CONSTRAINT rental_lease_signers_once UNIQUE (lease_id, user_id),
  CONSTRAINT rental_lease_signers_one_name UNIQUE (lease_id, signed_as)
);
CREATE INDEX IF NOT EXISTS rental_lease_signers_user_idx ON public.rental_lease_signers (user_id);
CREATE INDEX IF NOT EXISTS rental_lease_signers_tenancy_idx ON public.rental_lease_signers (tenancy_id);
ALTER TABLE public.rental_lease_signers ENABLE ROW LEVEL SECURITY;
-- Q807: the table refuses a write from a session whose email is not confirmed.
SELECT public.attach_unconfirmed_email_gate();
REVOKE ALL ON TABLE public.rental_lease_signers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rental_lease_signers TO service_role;
COMMENT ON TABLE public.rental_lease_signers IS
  'Homes lease: one line per tenant asked to sign, with their own signature (20261230171104). Read through rentals_lease / rentals_my_leases; written by the lease RPCs.';

-- A lease sent before this: its tenant's line.
INSERT INTO public.rental_lease_signers (lease_id, user_id, tenancy_id)
SELECT l.id, l.tenant_id, l.tenancy_id FROM public.rental_leases l
 WHERE l.status = 'sent' AND l.tenant_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = l.id)
ON CONFLICT DO NOTHING;

-- 1. The adults a lease names. Split at a comma, a semicolon, an ampersand, a slash, a new line, "and" or "y"; "Jr.", "Sr.",
--    "II", "III", "IV" and "Esq." stay with the name before them.
CREATE OR REPLACE FUNCTION public.rentals_lease_adults(p_names text)
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $fn$
DECLARE
  v_part text;
  v_out text[] := '{}';
BEGIN
  FOR v_part IN
    SELECT btrim(regexp_replace(x.part, '\s+', ' ', 'g'))
      FROM regexp_split_to_table(COALESCE(p_names, ''), '[,;&/\n]|\s(?:and|y)\s', 'i') WITH ORDINALITY x(part, n) ORDER BY x.n
  LOOP
    CONTINUE WHEN v_part !~ '[A-Za-z0-9]';
    IF v_part ~* '^(jr|sr|ii|iii|iv|esq)\.?$' AND cardinality(v_out) > 0 THEN
      v_out[cardinality(v_out)] := v_out[cardinality(v_out)] || ' ' || v_part;
    ELSE
      v_out := v_out || v_part;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_adults(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_adults(text) TO service_role;

-- Two ways of typing one name are the same name: capitals, spaces, periods and commas don't count.
CREATE OR REPLACE FUNCTION public.rentals_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT lower(regexp_replace(COALESCE(p_name, ''), '[^A-Za-z0-9]', '', 'g'));
$fn$;
REVOKE ALL ON FUNCTION public.rentals_name_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_name_key(text) TO service_role;

-- How many people have joined a unit as tenants.
CREATE OR REPLACE FUNCTION public.rentals_adults_here(p_unit_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT count(DISTINCT t.tenant_id)::integer FROM public.rental_tenancies t WHERE t.unit_id = p_unit_id AND t.status = 'active' AND t.tenant_id IS NOT NULL;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_adults_here(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_adults_here(uuid) TO service_role;

-- 2. A signature on a signed lease never changes; it only loses its account or its tenancy. It goes with its lease.
CREATE OR REPLACE FUNCTION public.rentals_lease_signature_is_final()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.rental_leases l WHERE l.id = OLD.lease_id AND l.status = 'signed') THEN
    IF TG_OP = 'DELETE'
       OR (to_jsonb(NEW) - 'user_id' - 'tenancy_id') IS DISTINCT FROM (to_jsonb(OLD) - 'user_id' - 'tenancy_id')
       OR (NEW.user_id IS DISTINCT FROM OLD.user_id AND NEW.user_id IS NOT NULL)
       OR (NEW.tenancy_id IS DISTINCT FROM OLD.tenancy_id AND NEW.tenancy_id IS NOT NULL) THEN
      RAISE EXCEPTION 'lease_signed_is_final' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_signature_is_final() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS rental_lease_signers_final ON public.rental_lease_signers;
CREATE TRIGGER rental_lease_signers_final BEFORE UPDATE OR DELETE ON public.rental_lease_signers
  FOR EACH ROW EXECUTE FUNCTION public.rentals_lease_signature_is_final();

CREATE OR REPLACE FUNCTION public.rentals_lease_signed_is_final()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF OLD.status = 'signed' THEN
    IF TG_OP = 'DELETE' THEN
      -- CHANGED 20261230171104 (HOM-10): nor while another tenant who signed it still has an account.
      IF OLD.landlord_id IS NULL AND OLD.tenant_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = OLD.id AND s.user_id IS NOT NULL) THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'lease_signed_is_final' USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - 'tenancy_id' - 'landlord_id' - 'tenant_id' - 'updated_at')
         IS DISTINCT FROM (to_jsonb(OLD) - 'tenancy_id' - 'landlord_id' - 'tenant_id' - 'updated_at')
       OR (NEW.tenancy_id IS DISTINCT FROM OLD.tenancy_id AND NEW.tenancy_id IS NOT NULL)
       OR (NEW.landlord_id IS DISTINCT FROM OLD.landlord_id AND NEW.landlord_id IS NOT NULL)
       OR (NEW.tenant_id IS DISTINCT FROM OLD.tenant_id AND NEW.tenant_id IS NOT NULL) THEN
      RAISE EXCEPTION 'lease_signed_is_final' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_signed_is_final() FROM PUBLIC, anon, authenticated;

-- The last person who signed a lease closes their account: the lease belongs to no one, and goes.
CREATE OR REPLACE FUNCTION public.rentals_lease_signer_left()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.user_id IS NULL AND OLD.user_id IS NOT NULL THEN
    DELETE FROM public.rental_leases l
     WHERE l.id = NEW.lease_id AND l.landlord_id IS NULL AND l.tenant_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = l.id AND s.user_id IS NOT NULL);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_signer_left() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS rental_lease_signers_left ON public.rental_lease_signers;
CREATE TRIGGER rental_lease_signers_left AFTER UPDATE OF user_id ON public.rental_lease_signers
  FOR EACH ROW EXECUTE FUNCTION public.rentals_lease_signer_left();

-- 3. A sent lease becomes a draft again: every signature goes, and everyone asked to sign is told, except p_not_told.
CREATE OR REPLACE FUNCTION public.rentals_lease_unsend(p_lease_id uuid, p_note text, p_not_told uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v record;
BEGIN
  UPDATE public.rental_leases
     SET status = 'draft', change_request = COALESCE(p_note, change_request), body_sha256 = NULL, blanks_sha256 = NULL, landlord_signed_name = NULL,
         landlord_signed_at = NULL, landlord_consent_at = NULL, landlord_initials = '{}', sent_at = NULL, updated_at = now()
   WHERE id = p_lease_id AND status = 'sent';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  FOR v IN DELETE FROM public.rental_lease_signers WHERE lease_id = p_lease_id RETURNING user_id, tenancy_id LOOP
    IF v.user_id IS DISTINCT FROM p_not_told THEN
      PERFORM public.rentals_notify(v.user_id, 'Lease taken back',
        'Your lease went back to your landlord to be changed. You will be told when it is ready to sign.', '/rentals?tab=rent&home=' || v.tenancy_id::text, false);
    END IF;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_unsend(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_unsend(uuid, text, uuid) TO service_role;

-- The tenant whose card a sent lease was written on is gone (p_left, null once the account is deleted). With other tenants
-- asked to sign, the landlord keeps the lease: it becomes a draft, every answer still in it, on the card of a tenant who is
-- still there. Only when each of those already has another open lease (a card holds one) does it go. Either way every other
-- signer and the landlord are told. A lease nobody else was asked to sign is left to the caller.
CREATE OR REPLACE FUNCTION public.rentals_lease_card_tenant_left(p_lease_id uuid, p_left uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
  v_to public.rental_tenancies%ROWTYPE;
  v_stays uuid;
  v record;
BEGIN
  -- Tenancy before lease, the lock order of the lease functions: two tenants leaving at once go one after the other.
  PERFORM 1 FROM public.rental_tenancies t
    JOIN public.rental_lease_signers s ON s.tenancy_id = t.id JOIN public.rental_leases l ON l.id = s.lease_id
   WHERE l.id = p_lease_id AND t.id IS DISTINCT FROM l.tenancy_id ORDER BY t.id FOR SHARE OF t;
  SELECT * INTO v_l FROM public.rental_leases WHERE id = p_lease_id AND status = 'sent' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT t.* INTO v_to
    FROM public.rental_tenancies t JOIN public.rental_lease_signers s ON s.tenancy_id = t.id
   WHERE s.lease_id = v_l.id AND t.id IS DISTINCT FROM v_l.tenancy_id AND t.status = 'active' AND t.tenant_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.rental_leases o WHERE o.tenancy_id = t.id AND o.status IN ('draft', 'sent'))
   ORDER BY t.accepted_at, t.id LIMIT 1;
  IF v_to.id IS NOT NULL THEN
    PERFORM public.rentals_lease_unsend(v_l.id, NULL, p_left);
    UPDATE public.rental_leases SET tenancy_id = v_to.id, tenant_id = v_to.tenant_id, updated_at = now() WHERE id = v_l.id;
    PERFORM public.rentals_notify(v_l.landlord_id, 'Lease back to you',
      'A tenant named on your lease left before everyone signed, so nobody has signed it now. We saved it as a draft with a tenant who is still there. Change the names and send it again under Homes.',
      '/rentals?tab=own&home=' || v_to.id::text, false);
    RETURN;
  END IF;
  FOR v IN SELECT s.user_id, s.tenancy_id FROM public.rental_lease_signers s JOIN public.rental_tenancies t ON t.id = s.tenancy_id
            WHERE s.lease_id = v_l.id AND t.id IS DISTINCT FROM v_l.tenancy_id AND t.status = 'active' AND s.user_id IS NOT NULL
            ORDER BY t.accepted_at, t.id LOOP
    v_stays := COALESCE(v_stays, v.tenancy_id);
    PERFORM public.rentals_notify(v.user_id, 'Lease removed',
      'A tenant named on your lease left before everyone signed, so that lease is gone and nobody has signed it. Your landlord was told.',
      '/rentals?tab=rent&home=' || v.tenancy_id::text, false);
  END LOOP;
  IF v_stays IS NOT NULL THEN
    PERFORM public.rentals_notify(v_l.landlord_id, 'Lease removed',
      'A tenant named on your lease left before everyone signed, so that lease is gone and nobody has signed it. The other lease you started for the tenant who is still there is under Homes.',
      '/rentals?tab=own&home=' || v_stays::text, false);
    DELETE FROM public.rental_leases WHERE id = v_l.id;
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_card_tenant_left(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_card_tenant_left(uuid, uuid) TO service_role;

-- SECURITY DEFINER, both: on Postgres 17 (production) an AFTER trigger set off by a foreign key runs as whoever deleted the
-- account, supabase_auth_admin, which has no rights on these tables. Without it that person's deletion fails every time.
CREATE OR REPLACE FUNCTION public.rentals_lease_drop_orphan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
BEGIN
  -- CHANGED 20261230171104 (HOM-10): a sent lease whose own tenant deleted their account, with others asked to sign, goes
  -- back to the landlord. Then the row is read again: it may have moved to another tenant since this was queued.
  IF NEW.status = 'sent' AND NEW.tenant_id IS NULL AND NEW.landlord_id IS NOT NULL THEN
    PERFORM public.rentals_lease_card_tenant_left(NEW.id, OLD.tenant_id);
  END IF;
  SELECT * INTO v_l FROM public.rental_leases WHERE id = NEW.id;
  -- An unsigned lease missing either party, or a signed one missing both, belongs to no one: it goes.
  IF (v_l.status <> 'signed' AND (v_l.landlord_id IS NULL OR v_l.tenant_id IS NULL))
     -- CHANGED 20261230171104 (HOM-10): a signed lease also belongs to every other tenant who signed it.
     OR (v_l.landlord_id IS NULL AND v_l.tenant_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = v_l.id AND s.user_id IS NOT NULL)) THEN
    DELETE FROM public.rental_leases WHERE id = v_l.id;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_drop_orphan() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rentals_lease_tenancy_ended()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v record;
BEGIN
  IF NEW.status IN ('ended', 'revoked') AND OLD.status IS DISTINCT FROM NEW.status THEN
    -- CHANGED 20261230171104 (HOM-10): a lease others had to sign too can't be signed by everyone any more. It goes back to
    -- the landlord as a draft, with no signature left on it: written on this person's card, it moves to one who stays.
    FOR v IN SELECT l.id FROM public.rental_leases l WHERE l.tenancy_id = NEW.id AND l.status = 'sent' LOOP
      PERFORM public.rentals_lease_card_tenant_left(v.id, OLD.tenant_id);
    END LOOP;
    DELETE FROM public.rental_leases WHERE tenancy_id = NEW.id AND status <> 'signed';
    FOR v IN SELECT l.id, l.landlord_id, l.tenancy_id FROM public.rental_leases l JOIN public.rental_lease_signers s ON s.lease_id = l.id
              WHERE s.tenancy_id = NEW.id AND l.status = 'sent' LOOP
      PERFORM public.rentals_lease_unsend(v.id, NULL, OLD.tenant_id);
      PERFORM public.rentals_notify(v.landlord_id, 'Lease back to you',
        'A tenant named on your lease left before everyone signed, so nobody has signed it now. Change the names and send it again under Homes.',
        '/rentals?tab=own&home=' || v.tenancy_id::text, false);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_tenancy_ended() FROM PUBLIC, anon, authenticated;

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
      -- CHANGED 20261230171104 (HOM-10): two adults named, each once and by first and last name (one adult: any name).
      ('tenant_names', cardinality(public.rentals_lease_adults(p_fields ->> 'tenant_names')) > 1
                       AND (cardinality(public.rentals_lease_adults(p_fields ->> 'tenant_names')) > 8
                            OR EXISTS (SELECT 1 FROM unnest(public.rentals_lease_adults(p_fields ->> 'tenant_names')) a(name)
                                        WHERE position(' ' in a.name) = 0 OR char_length(a.name) > 120)
                            OR (SELECT count(DISTINCT public.rentals_name_key(a.name)) FROM unnest(public.rentals_lease_adults(p_fields ->> 'tenant_names')) a(name))
                               < cardinality(public.rentals_lease_adults(p_fields ->> 'tenant_names')))),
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
$fn$
;

-- rentals_lease_blanks_sha256(text,jsonb) ce44a0df569b84be06066f4a611daa84
CREATE OR REPLACE FUNCTION public.rentals_lease_blanks_sha256(p_version text, p_fields jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT encode(sha256(convert_to(COALESCE(p_version, '') || E'\n' || COALESCE(p_fields::text, ''), 'UTF8')), 'hex');
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_bad_terms(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_bad_terms(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_for_action(p_lease_id uuid, p_side text, p_status text)
 RETURNS rental_leases
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_l public.rental_leases%ROWTYPE;
  v_t public.rental_tenancies%ROWTYPE;
BEGIN
  -- Lock order tenancy -> lease, the same as rentals_lease_save (no deadlock between a save and an action).
  SELECT * INTO v_t FROM public.rental_tenancies
   WHERE id = (SELECT l.tenancy_id FROM public.rental_leases l WHERE l.id = p_lease_id) FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_l FROM public.rental_leases WHERE id = p_lease_id FOR UPDATE;
  END IF;
  IF v_l.id IS NULL OR v_t.status IS DISTINCT FROM 'active'
     OR (p_side = 'landlord' AND v_t.landlord_id IS DISTINCT FROM v_uid)
     -- CHANGED 20261230171104 (HOM-10): a tenant acts on a lease they were sent to sign, while they still live there.
     OR (p_side = 'tenant' AND v_l.status <> 'draft' AND NOT EXISTS (
           SELECT 1 FROM public.rental_lease_signers s JOIN public.rental_tenancies m ON m.id = s.tenancy_id
            WHERE s.lease_id = v_l.id AND s.user_id = v_uid AND m.tenant_id = v_uid AND m.status = 'active'))
     -- The tenant never learns a draft's id is real.
     OR (p_side = 'tenant' AND v_l.status = 'draft') THEN
    RAISE EXCEPTION 'lease_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_l.status IS DISTINCT FROM p_status THEN
    RAISE EXCEPTION 'lease_not_open' USING ERRCODE = '22023';
  END IF;
  RETURN v_l;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_for_action(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_for_action(uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_send(p_lease_id uuid, p_template_version text, p_fields jsonb, p_body_sha256 text, p_signed_name text, p_consent boolean, p_initials text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
  v_name text;
  v_t public.rental_tenancies%ROWTYPE;
  v_home text;
  v_adults integer;
  v_here integer;
  v record;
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
  -- CHANGED 20261230171104 (HOM-10): with two adults or more on the lease, each one signs in their own account, so each
  -- has joined this home first, and nobody else has: a lease never waits for someone who can't sign it, and never shows its
  -- rent to someone it doesn't name.
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  v_adults := cardinality(public.rentals_lease_adults(v_l.fields ->> 'tenant_names'));
  IF v_adults > 1 THEN
    v_here := public.rentals_adults_here(v_t.unit_id);
    IF v_here < v_adults THEN
      RAISE EXCEPTION 'lease_adults_not_joined' USING ERRCODE = '22023';
    ELSIF v_here > v_adults THEN
      RAISE EXCEPTION 'lease_adults_missing' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'lease_consent_required' USING ERRCODE = '22023';
  END IF;
  IF (SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), '{}'::text[]) FROM unnest(COALESCE(p_initials, '{}'::text[])) k)
       IS DISTINCT FROM public.rentals_lease_initial_keys(v_l.fields) THEN
    RAISE EXCEPTION 'lease_initials_required' USING ERRCODE = '22023';
  END IF;
  v_name := public.rentals_lease_signature(p_signed_name);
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
  -- CHANGED 20261230171104 (HOM-10): everyone who signs has a line of their own, and is told. One name: this tenant.
  DELETE FROM public.rental_lease_signers WHERE lease_id = v_l.id;
  INSERT INTO public.rental_lease_signers (lease_id, user_id, tenancy_id)
  SELECT DISTINCT ON (m.tenant_id) v_l.id, m.tenant_id, m.id
    FROM public.rental_tenancies m
   WHERE m.tenant_id IS NOT NULL AND m.status = 'active' AND (m.id = v_t.id OR (v_adults > 1 AND m.unit_id = v_t.unit_id AND m.tenant_id <> v_t.tenant_id))
   ORDER BY m.tenant_id, m.accepted_at DESC, m.id;
  FOR v IN SELECT s.user_id, s.tenancy_id FROM public.rental_lease_signers s WHERE s.lease_id = v_l.id ORDER BY s.user_id LOOP
    PERFORM public.rentals_notify(v.user_id, 'Lease ready to sign',
      'Your landlord signed your lease and sent it to you. Read it and sign it under Homes.', '/rentals?tab=rent&home=' || v.tenancy_id::text, true);
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_send(uuid, text, jsonb, text, text, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease_send(uuid, text, jsonb, text, text, boolean, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_sign(p_lease_id uuid, p_sent_at timestamp with time zone, p_body_sha256 text, p_signed_name text, p_consent boolean, p_initials text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
  v_name text;
  v_t public.rental_tenancies%ROWTYPE;
  v_uid uuid := (SELECT auth.uid());
  v_me public.rental_lease_signers%ROWTYPE;
  v_first public.rental_lease_signers%ROWTYPE;
  v_adults text[];
  v_as text;
  v_left integer;
  v record;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_l := public.rentals_lease_for_action(p_lease_id, 'tenant', 'sent');
  -- The lease row is held (rentals_lease_for_action), so two people signing at once go one after the other.
  SELECT * INTO v_me FROM public.rental_lease_signers WHERE lease_id = v_l.id AND user_id = v_uid FOR UPDATE;
  IF v_me.id IS NULL THEN
    RAISE EXCEPTION 'lease_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_me.signed_at IS NOT NULL THEN
    RAISE EXCEPTION 'lease_you_signed' USING ERRCODE = '22023';
  END IF;
  IF p_sent_at IS DISTINCT FROM v_l.sent_at OR p_body_sha256 IS DISTINCT FROM v_l.body_sha256
     OR public.rentals_lease_blanks_sha256(v_l.template_version, v_l.fields) IS DISTINCT FROM v_l.blanks_sha256 THEN
    RAISE EXCEPTION 'lease_changed' USING ERRCODE = '22023';
  END IF;
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'lease_consent_required' USING ERRCODE = '22023';
  END IF;
  IF (SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), '{}'::text[]) FROM unnest(COALESCE(p_initials, '{}'::text[])) k)
       IS DISTINCT FROM public.rentals_lease_initial_keys(v_l.fields) THEN
    RAISE EXCEPTION 'lease_initials_required' USING ERRCODE = '22023';
  END IF;
  v_name := public.rentals_lease_signature(p_signed_name);
  -- CHANGED 20261230171104 (HOM-10): with two adults or more, the name typed is one of the names on the lease that nobody
  -- has signed for yet. The lease counts as signed once every adult it names has signed.
  v_adults := public.rentals_lease_adults(v_l.fields ->> 'tenant_names');
  IF cardinality(v_adults) > 1 THEN
    SELECT a.name INTO v_as FROM unnest(v_adults) WITH ORDINALITY a(name, n)
     WHERE public.rentals_name_key(a.name) = public.rentals_name_key(v_name)
       AND NOT EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = v_l.id AND s.signed_as = a.name)
     ORDER BY a.n LIMIT 1;
    IF v_as IS NULL THEN
      RAISE EXCEPTION 'lease_name_not_on_lease' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_as := COALESCE(v_adults[1], v_name);
  END IF;
  UPDATE public.rental_lease_signers
     SET signed_name = v_name, signed_as = v_as, signed_at = now(), consent_at = now(), initials = public.rentals_lease_initial_keys(v_l.fields)
   WHERE id = v_me.id;
  SELECT GREATEST(cardinality(v_adults), 1) - count(*) INTO v_left FROM public.rental_lease_signers WHERE lease_id = v_l.id AND signed_at IS NOT NULL;
  IF v_left > 0 THEN
    UPDATE public.rental_leases SET updated_at = now() WHERE id = v_l.id;
    PERFORM public.rentals_notify(v_l.landlord_id, 'One tenant signed the lease',
      v_as || ' signed the lease. It counts as signed once every adult on it has signed: ' || v_left || ' to go.', '/rentals?tab=own&home=' || v_l.tenancy_id::text, false);
    RETURN;
  END IF;
  -- tenant_* is the signature of the tenancy the lease was written on; every signature is in rental_lease_signers.
  SELECT * INTO v_first FROM public.rental_lease_signers WHERE lease_id = v_l.id AND user_id = v_l.tenant_id AND signed_at IS NOT NULL;
  IF v_first.id IS NULL THEN
    RAISE EXCEPTION 'lease_not_open' USING ERRCODE = '22023';
  END IF;
  UPDATE public.rental_leases
     SET status = 'signed', tenant_signed_name = v_first.signed_name, tenant_signed_at = v_first.signed_at, tenant_consent_at = v_first.consent_at,
         tenant_initials = v_first.initials, updated_at = now()
   WHERE id = v_l.id;
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  -- CHANGED 20261228141833 (HOM-27, owner answer 64): a home with a signed lease is not for rent any more.
  UPDATE public.rental_listings SET status = 'leased', updated_at = now()
   WHERE unit_id = v_t.unit_id AND kind = 'rent' AND status IN ('live', 'paused');
  PERFORM public.rentals_notify(v_t.landlord_id, 'Lease signed',
    CASE WHEN cardinality(v_adults) > 1 THEN 'Everyone signed the lease. Download the signed PDF under Homes.' ELSE 'Your tenant signed the lease. Download the signed PDF under Homes.' END, '/rentals?tab=own&home=' || v_t.id::text, true);
  FOR v IN SELECT s.user_id, s.tenancy_id FROM public.rental_lease_signers s WHERE s.lease_id = v_l.id AND s.user_id IS NOT NULL ORDER BY s.user_id LOOP
    PERFORM public.rentals_notify(v.user_id, 'Lease signed',
      CASE WHEN cardinality(v_adults) > 1 THEN 'Everyone signed the lease. Download the signed PDF under Homes any time.' ELSE 'You signed the lease. Download the signed PDF under Homes any time.' END,
      '/rentals?tab=rent&home=' || COALESCE(v.tenancy_id, v_t.id)::text, true);
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_sign(uuid, timestamptz, text, text, boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease_sign(uuid, timestamptz, text, text, boolean, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_withdraw(p_lease_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_l := public.rentals_lease_for_action(p_lease_id, 'landlord', 'sent');
  -- CHANGED 20261230171104 (HOM-10): every signature goes with it, and everyone who was asked to sign is told.
  PERFORM public.rentals_lease_unsend(v_l.id, NULL, NULL);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_withdraw(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease_withdraw(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_request_changes(p_lease_id uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_l public.rental_leases%ROWTYPE;
  v_note text := btrim(coalesce(p_note, ''));
  v_landlord uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_l := public.rentals_lease_for_action(p_lease_id, 'tenant', 'sent');
  IF char_length(v_note) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'bad_change_request' USING ERRCODE = '22023';
  END IF;
  -- CHANGED 20261230171104 (HOM-10): every signature goes with it, and the other tenants asked to sign are told.
  PERFORM public.rentals_lease_unsend(v_l.id, v_note, (SELECT auth.uid()));
  SELECT landlord_id INTO v_landlord FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  PERFORM public.rentals_notify(v_landlord, 'Lease changes asked',
    'Your tenant asked for changes to the lease before signing. See their note under Homes.', '/rentals?tab=own&home=' || v_l.tenancy_id::text, true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_request_changes(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease_request_changes(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease_signed_json(l rental_leases, p_uid uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT jsonb_build_object(
    'id', l.id, 'tenancy_id', l.tenancy_id, 'side', CASE WHEN l.landlord_id = p_uid THEN 'landlord' ELSE 'tenant' END,
    'home_label', l.home_label, 'template_version', l.template_version, 'fields', l.fields, 'body_sha256', l.body_sha256,
    'landlord_signed_name', l.landlord_signed_name, 'landlord_signed_at', l.landlord_signed_at, 'landlord_consent_at', l.landlord_consent_at,
    'landlord_initials', to_jsonb(l.landlord_initials),
    'tenant_signed_name', l.tenant_signed_name, 'tenant_signed_at', l.tenant_signed_at, 'tenant_consent_at', l.tenant_consent_at,
    'tenant_initials', to_jsonb(l.tenant_initials), 'sent_at', l.sent_at,
    -- CHANGED 20261230171104 (HOM-10): every tenant's own signature, and the moment the last one made it a signed lease.
    'signed_at', COALESCE((SELECT max(s.signed_at) FROM public.rental_lease_signers s WHERE s.lease_id = l.id), l.tenant_signed_at),
    'tenants', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', s.signed_name, 'at', s.signed_at, 'initials', to_jsonb(s.initials)) ORDER BY s.signed_at, s.id)
                           FROM public.rental_lease_signers s WHERE s.lease_id = l.id AND s.signed_at IS NOT NULL),
                        jsonb_build_array(jsonb_build_object('name', l.tenant_signed_name, 'at', l.tenant_signed_at, 'initials', to_jsonb(l.tenant_initials)))));
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease_signed_json(public.rental_leases, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_lease_signed_json(public.rental_leases, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_lease(p_tenancy_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_side text;
  v_open public.rental_leases%ROWTYPE;
  v_with public.rental_leases%ROWTYPE;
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
  SELECT * INTO v_open FROM public.rental_leases WHERE tenancy_id = p_tenancy_id AND status IN ('draft', 'sent');
  -- CHANGED 20261230171104 (HOM-10): a lease written on a housemate's card that this tenant signs too. The tenant reads and
  -- signs it here; the landlord works on it on the card it was written on, and here only sees that it covers this person.
  SELECT l.* INTO v_with FROM public.rental_leases l JOIN public.rental_lease_signers s ON s.lease_id = l.id
   WHERE s.tenancy_id = p_tenancy_id AND l.tenancy_id IS DISTINCT FROM p_tenancy_id AND l.status = 'sent' AND v_t.status = 'active'
   ORDER BY l.sent_at DESC LIMIT 1;
  IF v_side = 'tenant' AND v_with.id IS NOT NULL AND (v_open.id IS NULL OR v_open.status = 'draft') THEN
    v_open := v_with;
  END IF;
  RETURN jsonb_build_object(
    'side', v_side,
    'tenancy_status', v_t.status,
    'can_edit', v_side = 'landlord' AND v_t.status = 'active',
    -- How many people have joined this home as tenants: every adult on the lease has to be one of them (landlord only).
    'adults_here', CASE WHEN v_side = 'landlord' THEN public.rentals_adults_here(v_t.unit_id) END,
    'on_lease_with', CASE WHEN v_side = 'landlord' AND v_open.id IS NULL AND v_with.id IS NOT NULL
                          THEN jsonb_build_object('sent_at', v_with.sent_at, 'adults', to_jsonb(public.rentals_lease_adults(v_with.fields ->> 'tenant_names'))) END,
    'open', CASE
      WHEN v_open.id IS NULL THEN NULL
      -- Lead review #8: the tenant learns only that a lease is being prepared (and their own note).
      WHEN v_side = 'tenant' AND v_open.status = 'draft' THEN jsonb_build_object('status', 'draft', 'change_request', v_open.change_request)
      ELSE jsonb_build_object(
        'id', v_open.id,
        'status', v_open.status,
        'template_version', v_open.template_version,
        'fields', v_open.fields,
        'change_request', v_open.change_request,
        'body_sha256', v_open.body_sha256,
        'landlord_signed_name', v_open.landlord_signed_name,
        'landlord_signed_at', v_open.landlord_signed_at,
        'landlord_initials', to_jsonb(v_open.landlord_initials),
        'sent_at', v_open.sent_at,
        -- Every adult who signs it, who has, and whether the reader has.
        'adults', to_jsonb(public.rentals_lease_adults(v_open.fields ->> 'tenant_names')),
        'signed_by', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', s.signed_as, 'at', s.signed_at) ORDER BY s.signed_at, s.id)
                                 FROM public.rental_lease_signers s WHERE s.lease_id = v_open.id AND s.signed_at IS NOT NULL), '[]'::jsonb),
        'you_signed', EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = v_open.id AND s.user_id = v_uid AND s.signed_at IS NOT NULL),
        'updated_at', v_open.updated_at) END,
    'signed', (SELECT coalesce(jsonb_agg(public.rentals_lease_signed_json(l, v_uid) ORDER BY l.tenant_signed_at DESC), '[]'::jsonb)
      FROM public.rental_leases l WHERE l.status = 'signed'
       AND (l.tenancy_id = p_tenancy_id OR EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = l.id AND s.tenancy_id = p_tenancy_id))
       AND (l.landlord_id = v_uid OR l.tenant_id = v_uid OR EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = l.id AND s.user_id = v_uid))));
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_lease(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_lease(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_my_leases()
 RETURNS jsonb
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
  RETURN (SELECT coalesce(jsonb_agg(public.rentals_lease_signed_json(l, v_uid) ORDER BY l.tenant_signed_at DESC), '[]'::jsonb)
            FROM public.rental_leases l WHERE l.status = 'signed' AND (l.landlord_id = v_uid OR l.tenant_id = v_uid
                  OR EXISTS (SELECT 1 FROM public.rental_lease_signers s WHERE s.lease_id = l.id AND s.user_id = v_uid)));
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_my_leases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_my_leases() TO authenticated, service_role;

-- 4. Download My Data: a lease the member signed on a housemate's card is theirs too, and so is their own signature.
DO $migrate$
DECLARE
  r     record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'public.export_my_data(uuid)',
$p$      FROM public.rental_leases t
    WHERE t.landlord_id = v_uid OR t.tenant_id = v_uid));
$p$,
$q$      FROM public.rental_leases t
    WHERE t.landlord_id = v_uid OR t.tenant_id = v_uid
       OR t.id IN (SELECT s.lease_id FROM public.rental_lease_signers s WHERE s.user_id = v_uid)));
  -- ADDED 20261230171104 (HOM-10): the member's own signatures.
  v_out := v_out || v_t; v_t := jsonb_build_object('rental_lease_signers', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at), '[]'::jsonb) FROM public.rental_lease_signers t
    WHERE t.user_id = v_uid));
$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes signers %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes signers %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
