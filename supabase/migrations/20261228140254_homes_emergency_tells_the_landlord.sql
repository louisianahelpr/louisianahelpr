-- HOM-03 (homes audit 12-27): in an emergency, "I'm safe. Tell my landlord now" told nobody. It opened the rest of the
-- form, and the landlord heard only after a description of 10 letters and a second button.
--
-- FIX
--   1. rentals_report_emergency: that one tap files the request and tells the landlord. The details come after
--      (rentals_add_request_details), so nothing the tenant still has to type holds the alert back. A second tap within
--      15 minutes finds the same request instead of making another.
--   2. rentals_tell_emergency tells the landlord in the app, on their phone and by email, and answers which of those
--      really went, so the tenant's screen says only what happened. It is kept on the request (emergency_told).
--   3. The emergency notice reaches the landlord at any hour: it passes their notice switches and quiet hours
--      (notice_must_reach; the push and the email carry must_reach, which send-push-notification and
--      send-notification-email read). A text goes too, at once, but only to a landlord who asked for texts: consent and
--      STOP are the law and stay as they are.
--   4. rentals_file_request (an emergency sent with the whole form) uses the same teller.
--
-- MONEY: none. AUTHZ: the two new member functions start with require_feature('rentals'), refuse a banned or under-18
-- member, and act only on the caller's own active home or own request. The other two are server only.
-- Nobody outside the hidden 'rentals' switch can reach any of it. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-03). Guards: src/test/homesAudit1227/emergency.test.tsx,
-- src/test/rentalsMaintenance.test.ts.

ALTER TABLE public.maintenance_requests
  ADD COLUMN IF NOT EXISTS details_pending boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS emergency_told jsonb;

-- A notice that must reach the person at any hour, whatever their notice switches or quiet hours say.
CREATE OR REPLACE FUNCTION public.notice_must_reach(p_type text, p_title text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT COALESCE(p_type = 'job_updates' AND p_title = 'Emergency at your rental', false);
$fn$;
REVOKE ALL ON FUNCTION public.notice_must_reach(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notice_must_reach(text, text) TO service_role;

-- Tells a landlord about an emergency. Answers what went out: {"at", "app", "phone", "email"}.
CREATE OR REPLACE FUNCTION public.rentals_tell_emergency(p_landlord uuid, p_label text, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_link text := '/rentals/requests/' || p_request_id::text || CASE WHEN auth.uid() IS NULL THEN '' ELSE '?user=' || auth.uid()::text END;
  v_title text := 'Emergency at your rental';
  v_message text := 'Your tenant at ' || p_label || ' reported an emergency. Open it now and answer them.';
  v_notice uuid;
  v_phone boolean := false;
  v_email boolean := false;
BEGIN
  IF p_landlord IS NULL THEN
    RETURN jsonb_build_object('at', now(), 'app', false, 'phone', false, 'email', false);
  END IF;
  -- The bell row. Its triggers send the push and the text. The seed boundary may drop it (no row, no id).
  BEGIN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (p_landlord, v_title, v_message, 'job_updates', v_link)
    RETURNING id INTO v_notice;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rentals_tell_emergency: %', SQLERRM;
    v_notice := NULL;
  END;
  IF v_notice IS NOT NULL THEN
    v_phone := EXISTS (SELECT 1 FROM public.push_tokens WHERE user_id = p_landlord)
            OR EXISTS (SELECT 1 FROM public.push_subscriptions WHERE user_id = p_landlord);
  END IF;
  BEGIN
    IF NOT public.notification_crosses_seed_boundary(p_landlord, NULL, v_link, v_actor)
       AND EXISTS (SELECT 1 FROM public.profiles pr
                    WHERE pr.user_id = p_landlord AND COALESCE(pr.email, '') <> ''
                      AND NOT EXISTS (SELECT 1 FROM public.suppressed_emails s WHERE s.email = lower(pr.email))) THEN
      PERFORM net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
        ),
        body := jsonb_build_object('user_id', p_landlord, 'title', v_title, 'message', v_message, 'type', 'job_updates',
                                   'link', v_link, 'must_reach', true)
      );
      v_email := true;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rentals_tell_emergency email: %', SQLERRM;
    v_email := false;
  END;
  RETURN jsonb_build_object('at', now(), 'app', v_notice IS NOT NULL, 'phone', v_phone, 'email', v_email);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_tell_emergency(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_tell_emergency(uuid, text, uuid) TO service_role;

-- The tap on "I'm safe. Tell my landlord now". Answers {"request_id", "told"}.
CREATE OR REPLACE FUNCTION public.rentals_report_emergency(p_tenancy_id uuid, p_category text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_p public.rental_properties%ROWTYPE;
  v_unit_label text;
  v_category text := COALESCE(NULLIF(btrim(p_category), ''), 'other');
  v_id uuid;
  v_told jsonb;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_t FROM public.rental_tenancies
   WHERE id = p_tenancy_id AND tenant_id = v_uid AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_category !~ '^[a-z][a-z0-9_]{1,39}$' THEN
    RAISE EXCEPTION 'bad_category' USING ERRCODE = '22023';
  END IF;
  -- One at a time per tenant, with the full form too (same lock): a double tap finds the first request.
  PERFORM pg_advisory_xact_lock(hashtext('rentals_file:' || v_uid::text));
  SELECT r.id, r.emergency_told INTO v_id, v_told FROM public.maintenance_requests r
   WHERE r.tenancy_id = v_t.id AND r.tenant_id = v_uid AND r.urgency = 'emergency' AND r.details_pending
     AND r.status = 'submitted' AND r.created_at > now() - interval '15 minutes'
   ORDER BY r.created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('request_id', v_id, 'told', v_told);
  END IF;
  -- Emergencies have their own limit, so a day of ordinary requests never holds one back.
  IF (SELECT count(*) FROM public.maintenance_requests
       WHERE tenant_id = v_uid AND urgency = 'emergency' AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'too_many_requests' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_p FROM public.rental_properties WHERE id = v_t.property_id;
  SELECT label INTO v_unit_label FROM public.rental_units WHERE id = v_t.unit_id;
  INSERT INTO public.maintenance_requests (
    tenancy_id, unit_id, property_id, tenant_id, landlord_id, property_label, unit_label, property_address,
    category, description, urgency, details_pending)
  VALUES (
    v_t.id, v_t.unit_id, v_t.property_id, v_uid, v_t.landlord_id,
    v_p.label, coalesce(v_unit_label, ''), v_p.street_address || ', ' || v_p.city || ', LA ' || v_p.zip_code,
    v_category, 'Emergency reported. No details yet.', 'emergency', true)
  RETURNING id INTO v_id;
  v_told := public.rentals_tell_emergency(v_t.landlord_id, v_p.label, v_id);
  UPDATE public.maintenance_requests SET emergency_told = v_told WHERE id = v_id;
  RETURN jsonb_build_object('request_id', v_id, 'told', v_told);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_report_emergency(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_report_emergency(uuid, text) TO authenticated, service_role;

-- The details of an emergency already reported: once, by the tenant who reported it, while it is still open.
CREATE OR REPLACE FUNCTION public.rentals_add_request_details(
  p_request_id uuid,
  p_category text,
  p_description text,
  p_access_windows text,
  p_pets_on_site boolean,
  p_ok_to_enter_alone boolean,
  p_access_notes text,
  p_photo_paths text[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_r public.maintenance_requests%ROWTYPE;
  v_leak text;
  v_path text;
  v_pos int := 0;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_r FROM public.maintenance_requests
   WHERE id = p_request_id AND tenant_id = v_uid AND details_pending AND job_id IS NULL
     AND status IN ('submitted', 'approved') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_category IS NULL OR p_category !~ '^[a-z][a-z0-9_]{1,39}$' THEN
    RAISE EXCEPTION 'bad_category' USING ERRCODE = '22023';
  END IF;
  IF p_description IS NULL OR char_length(btrim(p_description)) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'bad_description' USING ERRCODE = '22023';
  END IF;
  IF char_length(coalesce(p_access_windows, '')) > 300 OR char_length(coalesce(p_access_notes, '')) > 500 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  -- The same message filter as rentals_file_request; the private access notes are not scanned there either.
  v_leak := public.contact_leak_reason(p_description || ' ' || coalesce(p_access_windows, ''));
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION 'contact_info_not_allowed' USING ERRCODE = '22023', DETAIL = v_leak;
  END IF;
  IF coalesce(array_length(p_photo_paths, 1), 0) > 10 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023';
  END IF;
  UPDATE public.maintenance_requests
     SET category = p_category, description = btrim(p_description), access_windows = btrim(coalesce(p_access_windows, '')),
         pets_on_site = coalesce(p_pets_on_site, false), ok_to_enter_alone = coalesce(p_ok_to_enter_alone, false),
         access_notes = btrim(coalesce(p_access_notes, '')), details_pending = false, updated_at = now()
   WHERE id = v_r.id;
  IF p_photo_paths IS NOT NULL THEN
    FOREACH v_path IN ARRAY p_photo_paths LOOP
      IF v_path IS NULL OR v_path !~ format('^%s/rentals/requests/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$', v_uid) THEN
        RAISE EXCEPTION 'bad_photo_path' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.maintenance_request_photos (request_id, tenant_id, storage_path, position)
      VALUES (v_r.id, v_uid, v_path, v_pos);
      v_pos := v_pos + 1;
    END LOOP;
  END IF;
  PERFORM public.rentals_notify(v_r.landlord_id, 'Emergency details added',
    'Your tenant at ' || v_r.property_label || ' described the emergency. Open it to read more.',
    '/rentals/requests/' || v_r.id::text, true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_add_request_details(uuid, text, text, text, boolean, boolean, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_add_request_details(uuid, text, text, text, boolean, boolean, text, text[]) TO authenticated, service_role;

-- rentals_file_request, restated from 20261104175521. CHANGED: an emergency goes through rentals_tell_emergency.
CREATE OR REPLACE FUNCTION public.rentals_file_request(
  p_tenancy_id uuid,
  p_category text,
  p_description text,
  p_urgency text,
  p_access_windows text,
  p_pets_on_site boolean,
  p_ok_to_enter_alone boolean,
  p_access_notes text,
  p_photo_paths text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_t public.rental_tenancies%ROWTYPE;
  v_p public.rental_properties%ROWTYPE;
  v_unit_label text;
  v_id uuid;
  v_auto boolean;
  v_leak text;
  v_path text;
  v_pos int := 0;
  v_told jsonb;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT * INTO v_t FROM public.rental_tenancies
   WHERE id = p_tenancy_id AND tenant_id = v_uid AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenancy_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_p FROM public.rental_properties WHERE id = v_t.property_id;
  SELECT label INTO v_unit_label FROM public.rental_units WHERE id = v_t.unit_id;
  IF p_urgency IS NULL OR p_urgency NOT IN ('emergency', 'soon', 'whenever') THEN
    RAISE EXCEPTION 'bad_urgency' USING ERRCODE = '22023';
  END IF;
  IF p_category IS NULL OR p_category !~ '^[a-z][a-z0-9_]{1,39}$' THEN
    RAISE EXCEPTION 'bad_category' USING ERRCODE = '22023';
  END IF;
  IF p_description IS NULL OR char_length(btrim(p_description)) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'bad_description' USING ERRCODE = '22023';
  END IF;
  IF char_length(coalesce(p_access_windows, '')) > 300 OR char_length(coalesce(p_access_notes, '')) > 500 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  -- The existing message filter rules (owner: maintenance uses them as-is).
  -- The private access notes (gate codes) are not scanned: digits there are
  -- codes, and only the landlord and the booked Helpr ever read them.
  v_leak := public.contact_leak_reason(p_description || ' ' || coalesce(p_access_windows, ''));
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION 'contact_info_not_allowed' USING ERRCODE = '22023', DETAIL = v_leak;
  END IF;
  IF coalesce(array_length(p_photo_paths, 1), 0) > 10 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023';
  END IF;
  -- Rate limit: 20 requests a day per tenant, serialized per tenant (it also
  -- bounds emergency emails to the landlord; review #6).
  PERFORM pg_advisory_xact_lock(hashtext('rentals_file:' || v_uid::text));
  IF (SELECT count(*) FROM public.maintenance_requests
       WHERE tenant_id = v_uid AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'too_many_requests' USING ERRCODE = '22023';
  END IF;
  v_auto := p_urgency <> 'emergency' AND v_p.auto_approve_limit_cents IS NOT NULL;
  INSERT INTO public.maintenance_requests (
    tenancy_id, unit_id, property_id, tenant_id, landlord_id,
    property_label, unit_label, property_address,
    category, description, urgency, access_windows, pets_on_site, ok_to_enter_alone, access_notes,
    status, auto_approved, approved_budget_cents, decided_at)
  VALUES (
    v_t.id, v_t.unit_id, v_t.property_id, v_uid, v_t.landlord_id,
    v_p.label, coalesce(v_unit_label, ''), v_p.street_address || ', ' || v_p.city || ', LA ' || v_p.zip_code,
    p_category, btrim(p_description), p_urgency, btrim(coalesce(p_access_windows, '')),
    coalesce(p_pets_on_site, false), coalesce(p_ok_to_enter_alone, false), btrim(coalesce(p_access_notes, '')),
    CASE WHEN v_auto THEN 'approved' ELSE 'submitted' END, v_auto,
    CASE WHEN v_auto THEN v_p.auto_approve_limit_cents END,
    CASE WHEN v_auto THEN now() END)
  RETURNING id INTO v_id;
  IF p_photo_paths IS NOT NULL THEN
    FOREACH v_path IN ARRAY p_photo_paths LOOP
      IF v_path IS NULL OR v_path !~ format('^%s/rentals/requests/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$', v_uid) THEN
        RAISE EXCEPTION 'bad_photo_path' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.maintenance_request_photos (request_id, tenant_id, storage_path, position)
      VALUES (v_id, v_uid, v_path, v_pos);
      v_pos := v_pos + 1;
    END LOOP;
  END IF;
  IF p_urgency = 'emergency' THEN
    v_told := public.rentals_tell_emergency(v_t.landlord_id, v_p.label, v_id);
    UPDATE public.maintenance_requests SET emergency_told = v_told WHERE id = v_id;
  ELSIF v_auto THEN
    PERFORM public.rentals_notify(v_t.landlord_id, 'Repair ready to post',
      'A repair request at ' || v_p.label || ' was approved on its own. Post the job to book a Helpr.',
      '/rentals/requests/' || v_id::text, false);
  ELSE
    PERFORM public.rentals_notify(v_t.landlord_id, 'New repair request',
      'Your tenant at ' || v_p.label || ' sent a repair request.',
      '/rentals/requests/' || v_id::text, false);
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_file_request(uuid, text, text, text, text, boolean, boolean, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_file_request(uuid, text, text, text, text, boolean, boolean, text, text[]) TO authenticated, service_role;

-- The push, the text and their switches: small edits to the newest bodies, each refused if its text is not there.
DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_done   boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'fan_out_push_on_notification',
           $p$  IF prefs\.user_id IS NOT NULL AND prefs\.push_enabled IS NOT TRUE THEN
$p$,
           $q$  -- CHANGED 20261228140254 (HOM-03): an emergency at a rental reaches the landlord whatever the switches say.
  IF prefs.user_id IS NOT NULL AND prefs.push_enabled IS NOT TRUE AND NOT public.notice_must_reach(NEW.type, NEW.title) THEN
$q$, ''),
      (20, 'fan_out_push_on_notification',
           $p$  IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN
    NULL;
$p$,
           $q$  IF public.notice_must_reach(NEW.type, NEW.title) THEN
    NULL;
  ELSIF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN
    NULL;
$q$, ''),
      (30, 'fan_out_push_on_notification',
           $p$      'notification_id', NEW\.id
$p$,
           $q$      'notification_id', NEW.id,
      -- CHANGED 20261228140254 (HOM-03): send-push-notification passes quiet hours for this one.
      'must_reach', public.notice_must_reach(NEW.type, NEW.title)
$q$, ''),
      (40, 'sms_kind_for',
           $p$    WHEN p_type = 'message' THEN 'message'
$p$,
           $q$    WHEN p_type = 'message' THEN 'message'
    -- CHANGED 20261228140254 (HOM-03): an emergency at a rental, only to a landlord who asked for texts.
    WHEN p_type = 'job_updates' AND p_title = 'Emergency at your rental' THEN 'home_emergency'
$q$, ''),
      (50, 'sms_fan_out_on_notification',
           $p$  ON CONFLICT \(notification_id\) DO NOTHING;
$p$,
           $q$  ON CONFLICT (notification_id) DO NOTHING;
  -- CHANGED 20261228140254 (HOM-03): an emergency text does not wait to see whether the app was opened.
  IF v_kind = 'home_emergency' THEN
    UPDATE public.sms_messages SET due_at = now() WHERE notification_id = NEW.id;
  END IF;
$q$, ''),
      (60, 'sms_claim_due',
           -- Before the first reason, not on the v_urgent line itself: 20261228084053 rewrites that line.
           $p$    IF n\.id IS NULL THEN
$p$,
           $q$    -- CHANGED 20261228140254 (HOM-03): an emergency at a rental is never held for a switch, a cap or quiet hours.
    IF r.kind = 'home_emergency' THEN v_urgent := true; END IF;
    IF n.id IS NULL THEN
$q$, ''),
      (70, 'sms_claim_due',
           $p$    IF v_reason IS NULL THEN
      -- CHANGED 20261209214118$p$,
           $q$    IF v_reason IS NULL AND r.kind <> 'home_emergency' THEN
      -- CHANGED 20261209214118$q$, ''),
      (80, 'sms_claim_due',
           $p$      v_release := public\.sms_quiet_release\(v_release, prefs\.quiet_start, prefs\.quiet_end\);
$p$,
           $q$      IF r.kind <> 'home_emergency' THEN
        v_release := public.sms_quiet_release(v_release, prefs.quiet_start, prefs.quiet_end);
      END IF;
$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind IN ('f', 'p')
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
      RAISE WARNING 'homes emergency %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'homes emergency %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
