-- SHO-004 review 3 (fix queue 12-03, packet Q1-04): the booked Helpr can answer a "didn't come" report while Shops
-- is paused.
-- 20261207103300 lets the shop run shop_report_helpr_no_show while Shops is off. That report tells the Helpr: "Answer
-- within 24 hours in Deliver... If you don't, you get a strike and the delivery goes to another Helpr." But the
-- Helpr's answer, shop_helpr_answer_no_show (newest CREATE 20261208005306), still ran a bare
-- require_feature('shops'), so a paused Helpr got feature_disabled and helpr_task_sweep gave a strike to a Helpr who
-- could never answer.
-- Restated verbatim from 20261208005306 except that bare require_feature: it now runs only when Shops is off for the
-- caller AND the caller is not the booked Helpr of THIS shop delivery with an open (reported, not settled) no-show on
-- an accepted order. A stranger, a settled report and a closed order still get feature_disabled while Shops is off;
-- every check after it (sign-in, banned, task owner, report open, answered, late, note, contact details, photo) is
-- unchanged.
-- AUTHZ: lh-authz-rls. MONEY: no money moves here (the answer opens the same handover problem hold as before).
-- Replay-safe: CREATE OR REPLACE only; grants restated.
-- Proof: src/test/pglite/shopsPausedOrderActions.pglite.mjs (applied 3x; NEW_MIGRATION=skip red).

-- RESTATED from 20261208005306_shops_admin_queue_links_refunds_files.sql (newest CREATE), paused-answer carve-out added.
CREATE OR REPLACE FUNCTION public.shop_helpr_answer_no_show(p_task_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-004: Shops off still lets the booked Helpr answer an open "didn't come" report, so no strike lands on a
  -- Helpr who could not answer.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.helpr_tasks x
         JOIN public.shop_orders so ON so.id = x.source_id
        WHERE x.id = p_task_id AND x.source_kind = 'shop_delivery' AND x.helpr_id = v_uid
          AND x.seller_no_show_reported_at IS NOT NULL AND x.seller_no_show_settled_at IS NULL
          AND so.status = 'accepted') THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.helpr_id IS DISTINCT FROM v_uid OR t.source_kind IS DISTINCT FROM 'shop_delivery' THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.seller_no_show_reported_at IS NULL OR t.seller_no_show_settled_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_not_reported' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = t.source_id FOR UPDATE;
  -- The same answer sent again (a double tap) answers the same.
  IF t.seller_no_show_answered_at IS NOT NULL THEN
    SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id;
    IF h.problem_at IS NOT NULL AND h.problem_note = left(format('The Helpr answers the shop''s "didn''t come" report: %s', v_note), 500) THEN
      RETURN o.id;
    END IF;
    RAISE EXCEPTION 'already_answered' USING ERRCODE = '55000',
      HINT = 'You already answered. Louisiana Helpr looks at both sides and tells you what it decides.';
  END IF;
  IF now() >= t.seller_no_show_answer_by THEN
    RAISE EXCEPTION 'no_show_answer_late' USING ERRCODE = '55000', HINT = 'The 24 hours to answer are over.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  -- As every Shops note (shops_report_not_received): no contact details.
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  -- The proof photo: one from the Helpr's own task folder (the helpr-tasks bucket, as every task photo), any age.
  IF p_photo_path IS NOT NULL AND NOT (split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'task'
       AND split_part(p_photo_path, '/', 3) = t.id::text
       AND split_part(p_photo_path, '/', 4) <> ''
       AND split_part(p_photo_path, '/', 5) = ''
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'helpr-tasks' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  -- The hold: a handover problem on the order (an admin decides it), as the Helpr's own "the shop wasn't there".
  -- A problem already open keeps its own note; the answer is still recorded, so the Helpr gets no strike.
  -- NEW (20261107035259): the answer photo goes on the problem, so an admin sees it beside the note. Only when this
  -- answer opens the problem: a problem already open keeps its own note AND its own photo (never a Helpr's photo
  -- shown beside someone else's words).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path, is_seed)
  VALUES (o.id, now(), left(format('The Helpr answers the shop''s "didn''t come" report: %s', v_note), 500), p_photo_path, o.is_seed)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, EXCLUDED.problem_at),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  UPDATE public.helpr_tasks SET seller_no_show_answered_at = now(), updated_at = now() WHERE id = t.id;
  PERFORM public.helpr_task_log(t.id, 'seller_no_show_answer', v_uid,
    left(v_note, 200) || CASE WHEN p_photo_path IS NULL THEN '' ELSE ' | photo ' || p_photo_path END);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'The Helpr answered your report',
    'About your order. Louisiana Helpr looks at both sides and tells you what it decides. The money stays held until then.',
    '/shops/dashboard', NULL);
  -- Owner rule: test data never reaches an admin.
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id) OR public.is_test_subject(v_uid)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops pickup problem reported',
        'A shop reported that the Helpr didn''t come, and the Helpr answered. The money is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN o.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) TO authenticated, service_role;
