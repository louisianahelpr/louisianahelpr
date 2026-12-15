-- DEC-492 (deep audit 12-03, Declutter): strike appeals are promised in the Terms but were never built, and admins
-- had no way to see or remove a Declutter strike.
--
-- The Terms (TermsSection.tsx) say: "You can appeal each strike once, with a note and, if you like, a photo. An admin
-- removes or keeps it." declutter_strikes has had appeal_note, appeal_photo_path, appealed_at and appeal_decision since
-- 20261014193955, but nothing wrote them. A member locked out at 3 strikes by a wrong strike could only be helped with
-- service-role SQL.
--
-- 1. declutter_strikes.removed_note: why an admin removed a strike (the member is told it).
-- 2. declutter_appeal_strike(p_strike_id, p_note, p_photo_path): the member's one appeal of their own active strike.
--    Note 10 to 1,000 characters; the photo (optional) must be in the caller's own appeal folder for that strike and
--    uploaded. Every admin is told (never for test data). Granted to authenticated only.
-- 3. declutter_handover_photo_access (restated from 20261112060000): the 'appeal' folder, <uid>/declutter/appeal/
--    <strike>/<file>. Upload: your own folder, your own active strike not yet appealed. Read: you, or an admin once
--    the photo is on the appeal.
-- 4. declutter_admin_strike_appeals(p_include_test): admin read of appeals waiting for a decision.
-- 5. declutter_admin_member_strikes(p_user): admin read of one member's Declutter strikes (active and past).
-- 6. declutter_admin_decide_strike_appeal(p_strike_id, p_decision 'kept'|'removed', p_note): admin decision. 'removed'
--    also removes the strike (trg_declutter_strikes_seller_hidden recomputes the seller's listings). The member is told
--    either way. Audited.
-- 7. declutter_admin_remove_strike(p_strike_id, p_note): support removes a strike with a reason (an appeal waiting on
--    it is decided 'removed' too). The member is told. Audited.
-- An admin never decides or removes their own strike. Guard: src/test/dec492StrikeAppeals.test.ts; behaviour:
-- src/test/pglite/dec492StrikeAppeals.pglite.mjs.

ALTER TABLE public.declutter_strikes ADD COLUMN IF NOT EXISTS removed_note text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'declutter_strikes_removed_note_len') THEN
    ALTER TABLE public.declutter_strikes ADD CONSTRAINT declutter_strikes_removed_note_len
      CHECK (removed_note IS NULL OR char_length(removed_note) <= 1000);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.declutter_appeal_strike(p_strike_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  v_photo text := NULLIF(btrim(COALESCE(p_photo_path, '')), '');
  s public.declutter_strikes;
  a record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.declutter_strikes WHERE id = p_strike_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR s.removed_at IS NOT NULL OR s.expires_at <= now() THEN
    RAISE EXCEPTION 'strike_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.appealed_at IS NOT NULL THEN
    -- The same appeal sent again (a double tap) answers the same.
    IF s.appeal_note = v_note THEN
      RETURN jsonb_build_object('result', 'appealed', 'strike_id', s.id, 'appealed_at', s.appealed_at);
    END IF;
    RAISE EXCEPTION 'strike_already_appealed' USING ERRCODE = '55000',
      HINT = 'You already appealed this strike. Louisiana Helpr tells you what it decides.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 10 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us why this strike is wrong (10 to 1,000 characters).';
  END IF;
  IF v_photo IS NOT NULL AND (
       array_length(string_to_array(v_photo, '/'), 1) IS DISTINCT FROM 5
       OR split_part(v_photo, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(v_photo, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(v_photo, '/', 3) IS DISTINCT FROM 'appeal'
       OR split_part(v_photo, '/', 4) IS DISTINCT FROM s.id::text
       OR split_part(v_photo, '/', 5) = ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = v_photo)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_strikes
     SET appeal_note = v_note, appeal_photo_path = v_photo, appealed_at = now()
   WHERE id = s.id
  RETURNING * INTO s;
  -- Owner rule: test data never reaches an admin.
  IF NOT public.is_test_subject(v_uid) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' AND ur.user_id <> v_uid LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter strike appeal',
        'A member appealed a Declutter strike. Keep it or remove it in Admin > Declutter.', '/admin?view=declutter');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'appealed', 'strike_id', s.id, 'appealed_at', s.appealed_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_appeal_strike(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_appeal_strike(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_handover_photo_access(p_name text, p_write boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_write IS NULL
     -- Exactly <uid>/declutter/<handover|problem|return|talk|appeal>/<order or strike>/<file>: no extra or empty segments.
     OR array_length(string_to_array(p_name, '/'), 1) IS DISTINCT FROM 5
     OR split_part(p_name, '/', 2) IS DISTINCT FROM 'declutter'
     OR split_part(p_name, '/', 3) NOT IN ('handover', 'problem', 'return', 'talk', 'appeal')  -- CHANGED (DEC-492): 'appeal'
     OR split_part(p_name, '/', 4) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR split_part(p_name, '/', 5) = ''
     OR split_part(p_name, '/', 6) <> '' THEN
    RETURN false;
  END IF;
  v_order := split_part(p_name, '/', 4)::uuid;
  -- CHANGED (DEC-492): a strike appeal's photo, <uid>/declutter/appeal/<strike>/<file>. Written only into your own folder
  -- for your own active strike not yet appealed; read by you (your own strike) and by an admin once it is on the appeal.
  IF split_part(p_name, '/', 3) = 'appeal' THEN
    IF p_write THEN
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.declutter_strikes s
                      WHERE s.id = v_order AND s.user_id = v_uid AND s.removed_at IS NULL
                        AND s.expires_at > now() AND s.appealed_at IS NULL);
    END IF;
    RETURN (split_part(p_name, '/', 1) = v_uid::text
            AND EXISTS (SELECT 1 FROM public.declutter_strikes s WHERE s.id = v_order AND s.user_id = v_uid))
        OR (public.has_role(v_uid, 'admin')
            AND EXISTS (SELECT 1 FROM public.declutter_strikes s WHERE s.id = v_order AND s.appeal_photo_path = p_name));
  END IF;
  -- F389 (20261112060000): an order chat photo.
  IF split_part(p_name, '/', 3) = 'talk' THEN
    IF p_write THEN
      -- Into your own folder, on an order you are a side of, only while its chat is open and you may write in it.
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.declutter_orders o
                      WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid)
                        AND o.buyer_id IS NOT NULL AND o.seller_id IS NOT NULL
                        AND public.declutter_order_talk_until(o.id) > now()
                        AND NOT public.are_users_blocked(o.buyer_id, o.seller_id));
    END IF;
    -- The two sides: your own photo; the other side's only once it is on a sent message of THIS order (a photo
    -- uploaded but never sent stays the uploader's), and not once either blocked the other or either is banned
    -- (as names). An admin only on an order with a problem report that was not withdrawn.
    RETURN EXISTS (SELECT 1 FROM public.declutter_orders o
                    WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid)
                      AND (split_part(p_name, '/', 1) = v_uid::text
                           OR (split_part(p_name, '/', 1) IN (o.buyer_id::text, o.seller_id::text)
                               AND EXISTS (SELECT 1 FROM public.declutter_order_talk_messages m
                                             JOIN public.declutter_order_talks t ON t.id = m.talk_id
                                            WHERE m.photo_path = p_name AND t.order_id = o.id)
                               AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id))))
        OR (public.has_role(v_uid, 'admin')
            AND EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = v_order AND p.status <> 'withdrawn'));
  END IF;
  IF p_write THEN
    -- A return photo (20261030071818): into your own folder, only while the order's refund request is returning.
    IF split_part(p_name, '/', 3) = 'return' THEN
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND EXISTS (SELECT 1 FROM public.declutter_orders o
                       JOIN public.declutter_refund_requests r ON r.order_id = o.id
                      WHERE o.id = v_order AND r.status = 'returning' AND (o.buyer_id = v_uid OR o.seller_id = v_uid));
    END IF;
    -- Only into your own folder, only for an order you are a party of, and
    -- only while it is paid (both RPCs take a photo only then; lh-authz-rls
    -- review of lane J, should-fix 2: no uploads to a refunded or closed order).
    -- D2-3 (Builder 45, measured live 2026-10-29): problem and refund photos are taken after the handover too, so
    -- the 'problem' folder also takes uploads while the order is handed over and a problem can still be reported,
    -- a refund request waits for an answer, or a problem is open (the other side adds theirs). Handover photos: paid only.
    RETURN split_part(p_name, '/', 1) = v_uid::text
       AND EXISTS (SELECT 1 FROM public.declutter_orders o
                    WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid)
                      AND (o.status = 'paid'
                           OR (split_part(p_name, '/', 3) = 'problem' AND o.status = 'handed_over'
                               AND (public.declutter_problem_window_open(o.id)
                                    OR EXISTS (SELECT 1 FROM public.declutter_refund_requests r
                                                WHERE r.order_id = o.id AND r.status IN ('open', 'offered', 'returning'))
                                    OR EXISTS (SELECT 1 FROM public.declutter_problems x
                                                WHERE x.order_id = o.id AND x.status = 'open')))));
  END IF;
  RETURN public.has_role(v_uid, 'admin')
      OR EXISTS (SELECT 1 FROM public.declutter_orders o
                  WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_handover_photo_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_handover_photo_access(text, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_strike_appeals(p_include_test boolean DEFAULT false)
RETURNS TABLE(strike_id uuid, user_id uuid, member_name text, reason text, offender_side text, item_title text,
  given_at timestamptz, expires_at timestamptz, appeal_note text, appeal_photo_path text, appealed_at timestamptz,
  active_strikes integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, s.user_id, public.member_display_name(p.full_name), s.reason, s.offender_side, i.title,
           s.given_at, s.expires_at, s.appeal_note, s.appeal_photo_path, s.appealed_at,
           public.declutter_active_strike_count(s.user_id)
      FROM public.declutter_strikes s
      LEFT JOIN public.profiles p ON p.user_id = s.user_id
      LEFT JOIN public.declutter_items i ON i.id = s.item_id
     WHERE s.appealed_at IS NOT NULL AND s.appeal_decision IS NULL
       AND s.removed_at IS NULL AND s.expires_at > now()
       -- Owner rule: test data never shows on a real admin screen unless the admin asks for it.
       AND (COALESCE(p_include_test, false) OR NOT public.is_test_subject(s.user_id))
     ORDER BY s.appealed_at, s.id
     LIMIT 500;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_strike_appeals(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_strike_appeals(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_member_strikes(p_user uuid)
RETURNS TABLE(strike_id uuid, reason text, offender_side text, item_title text, given_at timestamptz,
  expires_at timestamptz, active boolean, removed_at timestamptz, removed_note text, appealed_at timestamptz,
  appeal_note text, appeal_decision text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, s.reason, s.offender_side, i.title, s.given_at, s.expires_at,
           s.removed_at IS NULL AND s.expires_at > now(), s.removed_at, s.removed_note, s.appealed_at,
           s.appeal_note, s.appeal_decision
      FROM public.declutter_strikes s
      LEFT JOIN public.declutter_items i ON i.id = s.item_id
     WHERE s.user_id = p_user
     ORDER BY s.given_at DESC, s.id
     LIMIT 200;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_member_strikes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_member_strikes(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_decide_strike_appeal(p_strike_id uuid, p_decision text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  s public.declutter_strikes;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('kept', 'removed') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Say why, in under 1,000 characters. The member reads it.';
  END IF;
  SELECT * INTO s FROM public.declutter_strikes WHERE id = p_strike_id FOR UPDATE;
  IF NOT FOUND OR s.appealed_at IS NULL THEN
    RAISE EXCEPTION 'strike_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.user_id = v_uid THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide your own appeal.';
  END IF;
  IF s.appeal_decision IS NOT NULL THEN
    -- Another admin, or a second tap: the end state asked for is already there.
    IF s.appeal_decision = p_decision THEN
      RETURN jsonb_build_object('result', s.appeal_decision, 'strike_id', s.id, 'active', public.declutter_active_strike_count(s.user_id));
    END IF;
    RAISE EXCEPTION 'appeal_already_decided' USING ERRCODE = '55000', HINT = 'Another admin already decided this appeal.';
  END IF;
  UPDATE public.declutter_strikes
     SET appeal_decision = p_decision, appeal_decided_at = now(), appeal_decided_by = v_uid,
         removed_at = CASE WHEN p_decision = 'removed' THEN COALESCE(removed_at, now()) ELSE removed_at END,
         removed_by = CASE WHEN p_decision = 'removed' THEN COALESCE(removed_by, v_uid) ELSE removed_by END,
         removed_note = CASE WHEN p_decision = 'removed' THEN COALESCE(removed_note, v_note) ELSE removed_note END
   WHERE id = s.id
  RETURNING * INTO s;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_admin_decide_strike_appeal', 'declutter_strike', s.id::text,
          jsonb_build_object('user_id', s.user_id, 'decision', p_decision, 'note', v_note));
  -- The member's notice is in the same Declutter group as 'You got a Declutter strike' (declutter_notice_type).
  PERFORM public.declutter_notify(s.user_id, 'declutter_refunds',
    CASE WHEN p_decision = 'removed' THEN 'Declutter strike removed' ELSE 'Your strike appeal was not accepted' END,
    CASE WHEN p_decision = 'removed'
         THEN format('Louisiana Helpr looked at your appeal and removed the strike. %s', v_note)
         ELSE format('Louisiana Helpr looked at your appeal and kept the strike. %s', v_note) END,
    '/declutter?tab=' || CASE WHEN s.offender_side = 'seller' THEN 'selling' ELSE 'buying' END);
  RETURN jsonb_build_object('result', p_decision, 'strike_id', s.id, 'active', public.declutter_active_strike_count(s.user_id));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_decide_strike_appeal(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_decide_strike_appeal(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_remove_strike(p_strike_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  s public.declutter_strikes;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Say why, in under 1,000 characters. The member reads it.';
  END IF;
  SELECT * INTO s FROM public.declutter_strikes WHERE id = p_strike_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'strike_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.user_id = v_uid THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must remove your own strike.';
  END IF;
  IF s.removed_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_removed', 'strike_id', s.id, 'active', public.declutter_active_strike_count(s.user_id));
  END IF;
  UPDATE public.declutter_strikes
     SET removed_at = now(), removed_by = v_uid, removed_note = v_note,
         -- An appeal waiting on this strike is answered by the removal.
         appeal_decision = CASE WHEN appealed_at IS NOT NULL AND appeal_decision IS NULL THEN 'removed' ELSE appeal_decision END,
         appeal_decided_at = CASE WHEN appealed_at IS NOT NULL AND appeal_decision IS NULL THEN now() ELSE appeal_decided_at END,
         appeal_decided_by = CASE WHEN appealed_at IS NOT NULL AND appeal_decision IS NULL THEN v_uid ELSE appeal_decided_by END
   WHERE id = s.id
  RETURNING * INTO s;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_admin_remove_strike', 'declutter_strike', s.id::text,
          jsonb_build_object('user_id', s.user_id, 'reason', s.reason, 'note', v_note));
  PERFORM public.declutter_notify(s.user_id, 'declutter_refunds', 'Declutter strike removed',
    format('Louisiana Helpr removed one of your Declutter strikes. %s', v_note),
    '/declutter?tab=' || CASE WHEN s.offender_side = 'seller' THEN 'selling' ELSE 'buying' END);
  RETURN jsonb_build_object('result', 'removed', 'strike_id', s.id, 'active', public.declutter_active_strike_count(s.user_id));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_remove_strike(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_remove_strike(uuid, text) TO authenticated, service_role;
