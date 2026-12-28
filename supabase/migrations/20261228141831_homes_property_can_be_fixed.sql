-- HOM-28, HOM-43 (homes audit 12-27).
--
-- WHAT WAS WRONG
--   HOM-28  A mistyped address could never be fixed and a property or unit never removed, even when the ownership proof
--           was refused for that very reason. The wrong address fills the lease and is where the Helpr is sent.
--   HOM-43  A home in Houston, TX 77002 could be added, and the app then wrote its address as LA.
--
-- FIX
--   1. rentals_update_property: the name changes any time. The address changes only until the ownership is approved, and
--      a new address always needs its own proof: a proof that was waiting is taken back, so nobody approves a proof of
--      one house for another. The take-down rule (rentals_property_takedown_guard) still runs on every address.
--   2. rentals_remove_property, rentals_rename_unit, rentals_remove_unit: only while nobody has ever joined there and
--      nothing on it is listed, so no tenant's rent, deposit or lease record can go with it.
--   3. A property's ZIP must be a Louisiana one (louisiana_zip_parishes, the list Jobs reads).
--
-- MONEY: none. AUTHZ: the property's owner only, behind the hidden switch. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-28, HOM-43). Guard: src/test/homesAudit1227/owning.test.tsx.

-- Is this one of Louisiana's ZIP codes? An empty list (a fresh database) refuses nobody.
CREATE OR REPLACE FUNCTION public.rentals_zip_ok(p_zip text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(p_zip ~ '^[0-9]{5}$', false)
     AND (EXISTS (SELECT 1 FROM public.louisiana_zip_parishes z WHERE z.zip_code = p_zip)
          OR NOT EXISTS (SELECT 1 FROM public.louisiana_zip_parishes));
$fn$;
REVOKE ALL ON FUNCTION public.rentals_zip_ok(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_zip_ok(text) TO service_role;

-- rentals_create_property, restated from 20261019051407. CHANGED: the ZIP and the lengths answer in words.
CREATE OR REPLACE FUNCTION public.rentals_create_property(p_label text, p_street_address text, p_city text, p_zip_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  -- No identity check here (owner 2026-10-19): the landlord adds the property,
  -- then sends ID and ownership proof together for one admin review.
  -- rentals_invite_tenant still requires both before anyone else is reached.
  PERFORM public.rentals_check_address(p_label, p_street_address, p_city, p_zip_code);
  -- Serialize the cap per owner (a parallel burst cannot pass the count together).
  PERFORM pg_advisory_xact_lock(hashtext('rentals_property:' || v_uid::text));
  IF (SELECT count(*) FROM public.rental_properties WHERE owner_id = v_uid) >= 50 THEN
    RAISE EXCEPTION 'too_many_properties' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.rental_properties (owner_id, label, street_address, city, zip_code)
  VALUES (v_uid, btrim(p_label), btrim(p_street_address), btrim(p_city), btrim(p_zip_code))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_create_property(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_create_property(text, text, text, text) TO authenticated, service_role;

-- The boxes of a property, checked once for adding and for fixing.
CREATE OR REPLACE FUNCTION public.rentals_check_address(p_label text, p_street_address text, p_city text, p_zip_code text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF char_length(btrim(COALESCE(p_label, ''))) NOT BETWEEN 2 AND 60 THEN
    RAISE EXCEPTION 'bad_property_name' USING ERRCODE = '22023';
  END IF;
  IF char_length(btrim(COALESCE(p_street_address, ''))) NOT BETWEEN 5 AND 200
     OR char_length(btrim(COALESCE(p_city, ''))) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'bad_property_address' USING ERRCODE = '22023';
  END IF;
  IF NOT public.rentals_zip_ok(btrim(COALESCE(p_zip_code, ''))) THEN
    RAISE EXCEPTION 'zip_not_in_louisiana' USING ERRCODE = '22023';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_check_address(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_check_address(text, text, text, text) TO service_role;

-- Fix a property. Answers whether its proof has to be sent again.
CREATE OR REPLACE FUNCTION public.rentals_update_property(p_property_id uuid, p_label text, p_street_address text, p_city text, p_zip_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_p public.rental_properties%ROWTYPE;
  v_moved boolean;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_p FROM public.rental_properties WHERE id = p_property_id AND owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'property_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_moved := (btrim(COALESCE(p_street_address, '')), btrim(COALESCE(p_city, '')), btrim(COALESCE(p_zip_code, '')))
             IS DISTINCT FROM (v_p.street_address, v_p.city, v_p.zip_code);
  IF NOT v_moved THEN
    -- Only the name: any time, and nothing about the proof changes.
    IF char_length(btrim(COALESCE(p_label, ''))) NOT BETWEEN 2 AND 60 THEN
      RAISE EXCEPTION 'bad_property_name' USING ERRCODE = '22023';
    END IF;
    UPDATE public.rental_properties SET label = btrim(p_label), updated_at = now() WHERE id = v_p.id;
    RETURN false;
  END IF;
  -- The proof was for the old address: approved means the address is settled.
  IF v_p.ownership_status = 'approved' THEN
    RAISE EXCEPTION 'address_is_approved' USING ERRCODE = '42501';
  END IF;
  -- A taken-down home can't be turned into another address.
  IF v_p.listings_taken_down_at IS NOT NULL THEN
    RAISE EXCEPTION 'property_taken_down' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_check_address(p_label, p_street_address, p_city, p_zip_code);
  UPDATE public.rental_properties
     SET label = btrim(p_label), street_address = btrim(p_street_address), city = btrim(p_city), zip_code = btrim(p_zip_code),
         -- A waiting proof is taken back and a refusal cleared: the new address needs its own proof.
         ownership_status = 'needs_proof', ownership_proof_path = NULL, ownership_submitted_at = NULL,
         ownership_reviewed_at = NULL, ownership_reviewed_by = NULL, ownership_review_note = NULL, updated_at = now()
   WHERE id = v_p.id;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_update_property(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_update_property(uuid, text, text, text, text) TO authenticated, service_role;

-- Has anyone ever joined here, or is anything on it listed or still holding photos? Then it stays.
CREATE OR REPLACE FUNCTION public.rentals_place_in_use(p_property_id uuid, p_unit_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.rental_tenancies t
                  WHERE t.property_id = p_property_id AND (p_unit_id IS NULL OR t.unit_id = p_unit_id)
                    AND t.status IN ('joining', 'active', 'ended'))
      OR EXISTS (SELECT 1 FROM public.rental_listings l
                  WHERE l.property_id = p_property_id AND (p_unit_id IS NULL OR l.unit_id = p_unit_id)
                    AND (l.status <> 'removed'
                         OR EXISTS (SELECT 1 FROM public.rental_listing_photos ph WHERE ph.listing_id = l.id)));
$fn$;
REVOKE ALL ON FUNCTION public.rentals_place_in_use(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_place_in_use(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.rentals_remove_property(p_property_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_p public.rental_properties%ROWTYPE;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_p FROM public.rental_properties WHERE id = p_property_id AND owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'property_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A take-down is remembered on the property, so it can't be removed and added again to escape it.
  IF v_p.listings_taken_down_at IS NOT NULL THEN
    RAISE EXCEPTION 'property_taken_down' USING ERRCODE = '42501';
  END IF;
  -- Open invites wait: someone may be tapping Join right now.
  PERFORM 1 FROM public.rental_tenancies WHERE property_id = v_p.id FOR UPDATE;
  IF public.rentals_place_in_use(v_p.id, NULL) THEN
    RAISE EXCEPTION 'place_in_use' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.rental_properties WHERE id = v_p.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_remove_property(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_remove_property(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_rename_unit(p_unit_id uuid, p_label text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_prop uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT u.property_id INTO v_prop FROM public.rental_units u
    JOIN public.rental_properties p ON p.id = u.property_id
   WHERE u.id = p_unit_id AND p.owner_id = v_uid FOR UPDATE OF u;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unit_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF char_length(btrim(COALESCE(p_label, ''))) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'bad_unit_name' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rental_units u WHERE u.property_id = v_prop AND u.label = btrim(p_label) AND u.id <> p_unit_id) THEN
    RAISE EXCEPTION 'unit_exists' USING ERRCODE = '22023';
  END IF;
  UPDATE public.rental_units SET label = btrim(p_label) WHERE id = p_unit_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_rename_unit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_rename_unit(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rentals_remove_unit(p_unit_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_prop uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT u.property_id INTO v_prop FROM public.rental_units u
    JOIN public.rental_properties p ON p.id = u.property_id
   WHERE u.id = p_unit_id AND p.owner_id = v_uid FOR UPDATE OF u;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unit_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM 1 FROM public.rental_tenancies WHERE unit_id = p_unit_id FOR UPDATE;
  IF public.rentals_place_in_use(v_prop, p_unit_id) THEN
    RAISE EXCEPTION 'place_in_use' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.rental_units WHERE id = p_unit_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_remove_unit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_remove_unit(uuid) TO authenticated, service_role;
