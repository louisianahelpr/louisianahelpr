-- SHO-422 (Shops permits): sending a renewal no longer hides "Permit on file" from a permit that is still good.
--
-- shop_permits held ONE row per shop and kind, so a renewal overwrote the checked permit: the badge went away until an
-- admin looked at the new copy, and for good if that copy was turned down. A kind can now hold the checked copy AND one
-- newer copy. Approving the newer one replaces the checked one; turning it down leaves the checked one as it was.
-- shop_badges already reads any checked, unexpired row, so it needs no change.
--
-- The files a renewal leaves behind (no permit row names them any more) are personal papers: shops_permit_files_due
-- lists them for the declutter-photo-purge cron, which removes them through the Storage API.

DROP INDEX IF EXISTS public.shop_permits_shop_kind_key;
CREATE UNIQUE INDEX IF NOT EXISTS shop_permits_verified_shop_kind_key
  ON public.shop_permits (shop_id, kind) WHERE status = 'verified';
CREATE UNIQUE INDEX IF NOT EXISTS shop_permits_open_shop_kind_key
  ON public.shop_permits (shop_id, kind) WHERE status <> 'verified';

CREATE OR REPLACE FUNCTION public.shops_submit_permit(p_kind text, p_document_path text, p_expires_on date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET "TimeZone" TO 'America/Chicago'
AS $fn$
DECLARE
  v_uid uuid;
  v_shop uuid;
  v_seed boolean;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  -- Q1284: the scope is the caller, stated here so the live-privileges gate
  -- (and a reader) sees it without following the helper.
  IF v_uid IS NULL OR v_uid IS DISTINCT FROM (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT s.id, s.is_seed INTO v_shop, v_seed FROM public.shops s WHERE s.owner_id = v_uid;
  IF v_shop IS NULL THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('food_permit', 'inflatable_registration') THEN
    RAISE EXCEPTION 'invalid_permit_kind' USING ERRCODE = '22023';
  END IF;
  IF p_expires_on IS NULL OR p_expires_on < current_date OR p_expires_on > current_date + 1826 THEN
    RAISE EXCEPTION 'invalid_permit_expiry' USING ERRCODE = '22023';
  END IF;
  IF p_document_path IS NULL
     OR p_document_path !~ ('^' || v_uid::text || '/shop-permits/' || p_kind || '-[0-9]{13}\.([Pp][Dd][Ff]|[Pp][Nn][Gg]|[Jj][Pp][Ee]?[Gg]|[Ww][Ee][Bb][Pp]|[Hh][Ee][Ii][Cc])$')
     -- CHANGED (SHO-426): the stored file itself must be a photo or PDF of at most 10 MB (the app's own limit,
     -- PERMIT_DOC_MAX_BYTES), not only a path with the right extension.
     OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'user-documents' AND o.name = p_document_path
                      AND o.metadata ->> 'mimetype' IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif')
                      AND COALESCE((o.metadata ->> 'size')::bigint, 0) BETWEEN 1 AND 10485760) THEN
    RAISE EXCEPTION 'invalid_permit_document' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.shop_permits (shop_id, owner_id, kind, document_path, expires_on, is_seed)
  VALUES (v_shop, v_uid, p_kind, p_document_path, p_expires_on, COALESCE(v_seed, false))
  -- CHANGED (SHO-422): only the copy that is waiting or was turned down is replaced. The checked one stays, so the
  -- shop keeps "Permit on file" while we look at the renewal.
  ON CONFLICT (shop_id, kind) WHERE status <> 'verified' DO UPDATE
    SET document_path = EXCLUDED.document_path,
        expires_on = EXCLUDED.expires_on,
        owner_id = EXCLUDED.owner_id,
        status = 'pending',
        review_note = NULL,
        reviewed_by = NULL,
        reviewed_at = NULL,
        created_at = now(),
        updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_submit_permit(text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_submit_permit(text, text, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_admin_review_permit(p_permit_id uuid, p_approve boolean, p_note text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  r public.shop_permits;
  v_owner uuid;
  v_status text;
  v_what text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  IF NOT p_approve AND (p_note IS NULL OR char_length(btrim(p_note)) < 3) THEN
    RAISE EXCEPTION 'reject_reason_required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.shop_permits WHERE id = p_permit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'permit_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT owner_id INTO v_owner FROM public.shops WHERE id = r.shop_id;
  IF v_owner = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'permit_already_reviewed' USING ERRCODE = '22023';
  END IF;
  -- NEW (SHO-426): a permit already past its expiry date can't be approved (the badge would never show and the notice
  -- would name a past day). Chicago's day, as the badge reads it (shop_badges runs in America/Chicago).
  IF p_approve AND r.expires_on < (now() AT TIME ZONE 'America/Chicago')::date THEN
    RAISE EXCEPTION 'permit_expired' USING ERRCODE = '22023',
      HINT = 'This permit has already expired. Turn it down so the shop sends the new one.';
  END IF;
  v_status := CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END;
  -- NEW (SHO-422): an approved renewal takes the place of the copy checked before it. A turned-down one leaves it alone.
  IF p_approve THEN
    DELETE FROM public.shop_permits x
     WHERE x.shop_id = r.shop_id AND x.kind = r.kind AND x.status = 'verified' AND x.id <> r.id;
  END IF;
  UPDATE public.shop_permits
     SET status = v_status, review_note = NULLIF(left(btrim(COALESCE(p_note, '')), 500), ''),
         reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
   WHERE id = r.id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shop_permit_review', 'shop', r.shop_id::text,
          jsonb_build_object('permit_id', r.id, 'kind', r.kind, 'status', v_status, 'note', left(btrim(COALESCE(p_note, '')), 500)));
  v_what := CASE r.kind WHEN 'food_permit' THEN 'food permit' ELSE 'inflatable registration' END;
  IF p_approve THEN
    PERFORM public.declutter_notify(v_owner, 'info', 'Permit on file',
      format('We checked your %s. Your shop now shows "Permit on file" until %s.', v_what, to_char(r.expires_on, 'FMMonth FMDD, YYYY')),
      '/shops/mine');
  ELSE
    PERFORM public.declutter_notify(v_owner, 'warning', 'We could not check your permit',
      -- CHANGED (SHO-426): the admin's note always ends in one period before the next sentence.
      format('We could not check your %s: %s Send a new copy from My shop.', v_what, rtrim(left(btrim(p_note), 300), '.') || '.'),
      '/shops/mine');
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_review_permit(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_review_permit(uuid, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_my_permits()
RETURNS TABLE (kind text, status text, expires_on date, review_note text, sent_at timestamptz, expired boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET "TimeZone" TO 'America/Chicago'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT p.kind, p.status, p.expires_on, CASE WHEN p.status = 'rejected' THEN p.review_note END, p.created_at,
           p.expires_on < current_date
      FROM public.shop_permits p
      JOIN public.shops s ON s.id = p.shop_id
     WHERE s.owner_id = v_uid
     -- CHANGED (SHO-422): a kind can have the checked copy and a renewal; the checked one first.
     ORDER BY p.kind, (p.status = 'verified') DESC;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_permits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_permits() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_permit_expiry_reminders()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  r record;
  v_what text;
  v_sent integer := 0;
BEGIN
  FOR r IN
    SELECT p.id, p.owner_id, p.kind, p.expires_on, (p.expires_on - v_today) AS days_left
      FROM public.shop_permits p
     WHERE p.status = 'verified'
       AND NOT p.is_seed
       -- NEW (SHO-422): the new copy is already with us, so nothing is asked for. Turned down, the reminder comes back.
       AND NOT EXISTS (SELECT 1 FROM public.shop_permits n
                        WHERE n.shop_id = p.shop_id AND n.kind = p.kind AND n.status = 'pending' AND n.expires_on > p.expires_on)
       AND p.expires_on BETWEEN v_today AND v_today + 30
       AND ((p.expires_on - v_today <= 1 AND p.expiry_reminder_1_for IS DISTINCT FROM p.expires_on)
            OR (p.expires_on - v_today > 1 AND p.expiry_reminder_30_for IS DISTINCT FROM p.expires_on))
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    v_what := CASE r.kind WHEN 'food_permit' THEN 'food permit' ELSE 'inflatable registration' END;
    PERFORM public.declutter_notify(r.owner_id, 'info',
      CASE WHEN r.days_left <= 1 THEN 'Your permit runs out ' || CASE WHEN r.days_left = 0 THEN 'today' ELSE 'tomorrow' END
           ELSE 'Your permit runs out soon' END,
      format('Your %s runs out on %s. Send the new one from My shop so your shop keeps "Permit on file".',
             v_what, to_char(r.expires_on, 'FMMonth FMDD, YYYY')),
      '/shops/mine');
    UPDATE public.shop_permits
       SET expiry_reminder_30_for = r.expires_on,
           expiry_reminder_1_for = CASE WHEN r.days_left <= 1 THEN r.expires_on ELSE expiry_reminder_1_for END
     WHERE id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN jsonb_build_object('sent', v_sent);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_permit_expiry_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_permit_expiry_reminders() TO service_role;

-- Permit copies no permit row names, an hour or more old (an upload whose send is still running is never listed).
-- p_paths re-asks for a batch right before it is removed.
CREATE OR REPLACE FUNCTION public.shops_permit_files_due(p_limit integer DEFAULT 200, p_paths text[] DEFAULT NULL)
RETURNS TABLE (storage_path text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT o.name
    FROM storage.objects o
   WHERE o.bucket_id = 'user-documents'
     AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/shop-permits/[^/]{1,200}$'
     AND o.created_at <= now() - interval '1 hour'
     AND (p_paths IS NULL OR o.name = ANY (p_paths))
     AND NOT EXISTS (SELECT 1 FROM public.shop_permits p WHERE p.document_path = o.name)
   ORDER BY o.created_at, o.name
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$fn$;
REVOKE ALL ON FUNCTION public.shops_permit_files_due(integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_permit_files_due(integer, text[]) TO service_role;
