-- HOM-02, HOM-17, and the invite link of HOM-31 (homes audit 12-27).
--
-- WHAT WAS WRONG
--   HOM-02  Whoever opened an invite link first was the tenant at once and read the street address, and the landlord was
--           told only "A tenant accepted your invite". Two tenants of one unit looked the same.
--   HOM-17  The invite page could not say which home or which landlord, looked valid for any made-up link, and told a
--           tenant who had already joined that their own link had expired.
--
-- FIX
--   1. Opening the link and tapping Join now ASKS to join: the tenancy is 'joining' until the landlord says yes
--      (rentals_confirm_tenant). Every Homes read and write asks for an 'active' tenancy, so a person who is only
--      joining sees no street address, rent, deposit, lease or repair. "No" closes the link for good.
--   2. rentals_my_people names the other person on each of the caller's homes, first name and last initial
--      (member_display_name), never more. Both sides of a tenancy read it, nobody else.
--   3. rentals_invite reads a link when the page opens: the home's name and city and the landlord's name while it is
--      open, or that it is dead, already yours, or waiting. Never the street.
--   4. A tenant who opens their own used link goes to their home.
--
-- MONEY: none. AUTHZ: all behind require_feature('rentals'). Only the tenancy's landlord confirms; an invite is read only
-- by someone holding its 64-character token. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-02, HOM-17). Guard: src/test/homesAudit1227/invites.test.tsx.

ALTER TABLE public.rental_tenancies DROP CONSTRAINT IF EXISTS rental_tenancies_status_check;
ALTER TABLE public.rental_tenancies ADD CONSTRAINT rental_tenancies_status_check
  CHECK (status IN ('invited', 'joining', 'active', 'ended', 'revoked'));

-- rentals_accept_invite, restated from 20261103052255. CHANGED: joins as 'joining'; your own used link finds your home.
CREATE OR REPLACE FUNCTION public.rentals_accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_existing uuid;
  v_home text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  IF p_token IS NULL OR p_token !~ '^[0-9a-p]{64}$' THEN
    RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_t FROM public.rental_tenancies
   WHERE invite_token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   FOR UPDATE;
  IF FOUND AND v_t.tenant_id = v_uid AND v_t.status IN ('joining', 'active') THEN
    RETURN v_t.id;
  END IF;
  IF v_t.id IS NULL OR v_t.status <> 'invited' OR v_t.invite_expires_at <= now() THEN
    RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_t.landlord_id = v_uid THEN
    RAISE EXCEPTION 'own_invite' USING ERRCODE = '22023';
  END IF;
  SELECT o.id INTO v_existing FROM public.rental_tenancies o
   WHERE o.unit_id = v_t.unit_id AND o.tenant_id = v_uid AND o.status IN ('joining', 'active');
  IF v_existing IS NOT NULL THEN
    -- Already living there (or already asked): the link is spent either way.
    UPDATE public.rental_tenancies SET status = 'revoked', ended_at = now() WHERE id = v_t.id;
    RETURN v_existing;
  END IF;
  UPDATE public.rental_tenancies SET tenant_id = v_uid, status = 'joining', accepted_at = now()
   WHERE id = v_t.id;
  SELECT p.label || CASE WHEN u.label IN ('', 'Main') THEN '' ELSE ', ' || u.label END INTO v_home
    FROM public.rental_properties p JOIN public.rental_units u ON u.id = v_t.unit_id
   WHERE p.id = v_t.property_id;
  PERFORM public.rentals_notify(v_t.landlord_id, 'Is this your tenant?',
    (SELECT public.member_display_name(pr.full_name, 'Someone') FROM public.profiles pr WHERE pr.user_id = v_uid)
      || ' opened your invite for ' || v_home || '. They can''t see anything until you say it''s them.',
    '/rentals?tab=own&home=' || v_t.id::text, true);
  RETURN v_t.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_accept_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_accept_invite(text) TO authenticated, service_role;

-- The landlord's answer about who joined: yes opens the home to them, no closes the link for good.
CREATE OR REPLACE FUNCTION public.rentals_confirm_tenant(p_tenancy_id uuid, p_yes boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_label text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  IF p_yes IS NULL THEN
    RAISE EXCEPTION 'answer_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = p_tenancy_id FOR UPDATE;
  IF NOT FOUND OR v_t.landlord_id IS DISTINCT FROM v_uid OR v_t.status <> 'joining' OR v_t.tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT p.label INTO v_label FROM public.rental_properties p WHERE p.id = v_t.property_id;
  IF p_yes THEN
    UPDATE public.rental_tenancies SET status = 'active' WHERE id = v_t.id;
    PERFORM public.rentals_notify(v_t.tenant_id, 'You''re connected to your home',
      'Your landlord confirmed you at ' || v_label || '. Your rent, lease and repairs are under Homes.',
      '/rentals?tab=rent&home=' || v_t.id::text, true);
  ELSE
    UPDATE public.rental_tenancies SET status = 'revoked', ended_at = now() WHERE id = v_t.id;
    PERFORM public.rentals_notify(v_t.tenant_id, 'Your landlord didn''t confirm you',
      'Your request to join ' || v_label || ' was turned down. If you live there, ask your landlord for a new link.',
      '/rentals?tab=rent', false);
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_confirm_tenant(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_confirm_tenant(uuid, boolean) TO authenticated, service_role;

-- What an invite link is, for the member who opened it. state: open, waiting, joined, own or dead.
CREATE OR REPLACE FUNCTION public.rentals_invite(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_t public.rental_tenancies%ROWTYPE;
  v_state text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NOT NULL AND p_token ~ '^[0-9a-p]{64}$' THEN
    SELECT * INTO v_t FROM public.rental_tenancies
     WHERE invite_token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  END IF;
  v_state := CASE
    WHEN v_t.id IS NULL THEN 'dead'
    WHEN v_t.landlord_id = v_uid AND v_t.status = 'invited' THEN 'own'
    WHEN v_t.tenant_id = v_uid AND v_t.status = 'joining' THEN 'waiting'
    WHEN v_t.tenant_id = v_uid AND v_t.status = 'active' THEN 'joined'
    WHEN v_t.status = 'invited' AND v_t.invite_expires_at > now() THEN 'open'
    ELSE 'dead' END;
  -- A dead link names nothing: not the home, not the landlord.
  IF v_state = 'dead' THEN
    RETURN jsonb_build_object('state', 'dead');
  END IF;
  RETURN (
    SELECT jsonb_build_object('state', v_state, 'tenancy_id', CASE WHEN v_state IN ('waiting', 'joined') THEN v_t.id END,
             'label', p.label, 'unit_label', u.label, 'city', p.city,
             'landlord_name', (SELECT public.member_display_name(pr.full_name, 'Your landlord') FROM public.profiles pr WHERE pr.user_id = v_t.landlord_id))
      FROM public.rental_properties p JOIN public.rental_units u ON u.id = v_t.unit_id
     WHERE p.id = v_t.property_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_invite(text) TO authenticated, service_role;

-- Who is on the other side of each of the caller's homes (joining, live, or ended in the last year).
CREATE OR REPLACE FUNCTION public.rentals_my_people()
RETURNS TABLE (tenancy_id uuid, side text, status text, name text, label text, unit_label text, city text, since timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('rentals');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT t.id, CASE WHEN t.landlord_id = v_uid THEN 'landlord' ELSE 'tenant' END, t.status,
           (SELECT public.member_display_name(pr.full_name, CASE WHEN t.landlord_id = v_uid THEN 'Your tenant' ELSE 'Your landlord' END)
              FROM public.profiles pr
             WHERE pr.user_id = CASE WHEN t.landlord_id = v_uid THEN t.tenant_id ELSE t.landlord_id END),
           p.label, u.label, p.city, t.accepted_at
      FROM public.rental_tenancies t
      JOIN public.rental_properties p ON p.id = t.property_id
      JOIN public.rental_units u ON u.id = t.unit_id
     WHERE (t.landlord_id = v_uid OR t.tenant_id = v_uid)
       AND (t.status IN ('joining', 'active') OR (t.status = 'ended' AND t.ended_at > now() - interval '1 year'))
     ORDER BY t.accepted_at DESC NULLS LAST, t.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_my_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_my_people() TO authenticated, service_role;

-- A person who was joining deletes their account: the link is closed, not an ended tenancy.
CREATE OR REPLACE FUNCTION public.rentals_end_tenancy_on_tenant_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.tenant_id IS NULL AND OLD.tenant_id IS NOT NULL AND NEW.status IN ('active', 'joining') THEN
    NEW.status := CASE WHEN NEW.status = 'joining' THEN 'revoked' ELSE 'ended' END;
    NEW.ended_at := now();
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_end_tenancy_on_tenant_delete() FROM PUBLIC, anon, authenticated;

-- HOM-31: an invite link is letters only. With digits in it, about 7 links in 100 read as a phone number and the chat
-- refused them. The same 244 random bits: each digit is written as a letter from g to p.
DO $token$
DECLARE
  v_def text;
  v_old text := 'v_token := replace(gen_random_uuid()::text, ''-'', '''') || replace(gen_random_uuid()::text, ''-'', '''');';
  v_new text := 'v_token := translate(replace(gen_random_uuid()::text, ''-'', '''') || replace(gen_random_uuid()::text, ''-'', ''''), ''0123456789'', ''ghijklmnop'');';
BEGIN
  IF to_regprocedure('public.rentals_invite_tenant(uuid)') IS NULL THEN
    RAISE WARNING 'homes invites: rentals_invite_tenant does not exist, skipped';
    RETURN;
  END IF;
  v_def := pg_get_functiondef('public.rentals_invite_tenant(uuid)'::regprocedure);
  IF position(v_new in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'homes invites: the text to change is not in public.rentals_invite_tenant';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$token$;

-- rentals_end_tenancy: someone who only asked to join can take it back, which closes the link.
DO $migrate$
DECLARE
  v_def text;
  v_new text;
BEGIN
  IF to_regprocedure('public.rentals_end_tenancy(uuid)') IS NULL THEN
    RAISE WARNING 'homes joiners: rentals_end_tenancy does not exist, skipped';
    RETURN;
  END IF;
  v_def := pg_get_functiondef('public.rentals_end_tenancy(uuid)'::regprocedure);
  IF position('IN (''invited'', ''joining'', ''active'')' in v_def) > 0 THEN
    RETURN;
  END IF;
  v_new := replace(v_def, 'CASE WHEN status = ''invited'' THEN ''revoked''', 'CASE WHEN status IN (''invited'', ''joining'') THEN ''revoked''');
  v_new := replace(v_new, 'status IN (''invited'', ''active'')', 'status IN (''invited'', ''joining'', ''active'')');
  IF v_new = v_def OR position('IN (''invited'', ''joining'', ''active'')' in v_new) = 0 THEN
    RAISE EXCEPTION 'homes joiners: the text to change is not in public.rentals_end_tenancy';
  END IF;
  EXECUTE v_new;
END
$migrate$;
