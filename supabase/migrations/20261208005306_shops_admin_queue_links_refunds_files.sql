-- Fix queue 12-03, Q4-20: admin screens that touch Shops.
--   1. SHO-449 every Shops admin notice opens /admin?view=shops (shops_report_not_received, shop_helpr_answer_no_show,
--      shops_report_digital_problem, shop_handover_sweep restated; only the link changes).
--   2. SHO-449 admins are told once when a shop sends a permit or a Secretary of State number (test shops skipped).
--   3. SHO-372 shop_digital_download_path lets an admin open a download's file, and logs it to admin_audit_log.
--   4. SHO-448 a hand refund may be the whole charge: total_cents plus the setup fee the charge carried.
--   5. SHO-447 / SHO-453 / SHO-372 shops_admin_queue: open refunds only (pending, failed, held_for_review; capped), with
--      shop and buyer names; each problem says who opened it (problem_source) and lists a download's files.
--   6. SHO-117 shops_admin_pending_items returns the option lists and combinations with prices.
--   7. SHO-117 shops_set_item_variants moves submitted_at when a waiting item's options change.
--   8. SHO-457 a category suggestion's member is told when it is approved or declined; approved ones can be marked
--      added (category_suggestions.added_at, admin_mark_category_suggestion_added) and leave the approved list.
-- MONEY: 4 (bounds only; no amount the app sends changes). AUTHZ: 3 widens the download check to admins (service_role
-- only function; the edge function passes the caller's id), 8 adds an admin-only RPC.
-- REPLAY-SAFE: CREATE OR REPLACE, DROP FUNCTION IF EXISTS + CREATE, ADD COLUMN IF NOT EXISTS, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/shopsAdminQueueQ420.pglite.mjs (3x; NEW_MIGRATION=skip red).


-- 1. SHO-449: each Shops admin notice opens the Shops queue. RESTATED from the effective definitions; the only
--    change in each is the link ('/admin' -> '/admin?view=shops'), marked CHANGED.

CREATE OR REPLACE FUNCTION public.shops_report_not_received(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what happened, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  -- Open: a charged order not handed over yet, from its ready date (or the
  -- shop's ready tap). Once the buyer said "I got it" or the clock finished it,
  -- the order is final.
  IF (o.status = 'accepted' AND o.captured_at IS NOT NULL
      AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL)) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'Only a paid order that is due and not picked up can be reported here.';
  END IF;
  -- NEW (S018): the photo, when given, is the caller's own uploaded problem photo for THIS order (exactly
  -- <buyer>/shops/problem/<order>/<file>, the shop-handover bucket).
  IF p_photo_path IS NOT NULL AND NOT (array_length(string_to_array(p_photo_path, '/'), 1) = 5
       AND split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'shops'
       AND split_part(p_photo_path, '/', 3) = 'problem'
       AND split_part(p_photo_path, '/', 4) = o.id::text
       AND split_part(p_photo_path, '/', 5) <> ''
       AND char_length(p_photo_path) <= 300
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'That photo didn''t finish uploading. Try again.';
  END IF;
  -- The photo goes on the row only when this report opens the problem (an open problem keeps its own note and photo).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path) VALUES (o.id, now(), v_note, p_photo_path)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  -- S017 (Shops audit 11-12): a service has no pickup, and a delivery is not picked up.
  PERFORM public.declutter_notify(o.seller_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Problem reported'
         WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Delivery problem reported'
         ELSE 'Pickup problem reported' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      format('The buyer says something is wrong with the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The buyer says they did not get the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/dashboard', o.buyer_id);
  -- Every admin is told (as Declutter's problem reports, 20261017055502): the money waits for them.
  -- NEW (S048): test data never reaches one (owner rule), the same explicit skip as the download alert (20261108185110).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops pickup problem reported',
        'A buyer says they did not get a paid Shops order. The shop''s payout is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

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
  PERFORM public.require_feature('shops');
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

CREATE OR REPLACE FUNCTION public.shops_report_digital_problem(p_order_id uuid, p_reason text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
  v_label text;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_label := CASE p_reason WHEN 'broken' THEN 'The file is broken or will not open'
                           WHEN 'not_as_described' THEN 'The file is not what the listing described' END;
  IF v_label IS NULL THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what is wrong, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR NOT o.is_digital THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL OR o.captured_at + interval '72 hours' <= now() THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'A problem with a download can be reported in the 72 hours after you buy it. After that, contact support.';
  END IF;
  -- SHO-354: one report per order. The order row lock above serializes two taps; a second report notifies nobody.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_reported' USING ERRCODE = '55000',
      HINT = 'You already reported this. Louisiana Helpr is looking at it.';
  END IF;
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES (o.id, now(), v_label || ': ' || v_note)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Problem reported with a download',
    v_label || '. Louisiana Helpr will look at it before anyone is paid. To tell our team your side, contact Louisiana Helpr support.',
    '/shops/dashboard', o.buyer_id);
  -- Every admin is told; test data never reaches one (owner rule).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops download problem reported',
        'A buyer says a paid Shops download is broken or not as described. The shop''s payout is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.shop_handover_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  a record;
  v_auto integer := 0;
  v_nudged integer := 0;
  v_to_admin integer := 0;
  v_test boolean;
BEGIN
  -- (a) The shop said it is done and the buyer said nothing for 48 hours: the shop is paid. In person: the
  -- "Handed over" tap. Left out: the ready photo, counted from the later of the photo and the ready date's start.
  -- CHANGED (digital, owner 11-08): a download paid 72 hours ago with no problem reported is final and its shop is
  -- paid; a shop's "handed over" tap never shortens those 72 hours. A download has no handover row until it is
  -- finished, so the join is a LEFT JOIN (a made order still needs the shop's tap, which needs the row).
  FOR r IN
    SELECT o.id FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL
       AND ((NOT o.is_digital
             AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NOT NULL
             AND h.shop_confirmed_at + interval '48 hours' <= now())
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL
             AND greatest(h.ready_at, (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours' <= now())))
         OR (o.is_digital AND o.captured_at + interval '72 hours' <= now()))
       -- NEW (SHO-251 review, 20261203155644): a Helpr delivery is finished by helpr_task_sweep alone, 24 hours after
       -- the Helpr's drop-off, the way declutter_handover_sweep leaves delivery orders out. The shop's ready photo is
       -- not the buyer having it.
       AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      -- shop_complete_handover re-reads the row under its lock and refuses an open problem.
      IF (public.shop_complete_handover(r.id, 'auto') ->> 'result') = 'handed_over' THEN
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; it is logged and retried next run.
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b) Nobody has said anything 24 hours after the ready date: the money stays held. Both sides are nudged, then
  -- weekly; at 60 days every admin is told once. No money moves here.
  FOR r IN
    SELECT o.id, o.buyer_id, o.seller_id, o.handover_mode, o.ready_date, o.is_seed,
           h.held_nudged_at, h.held_admin_at,
           ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS held_from
      FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL
       AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NULL)
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NULL))
       -- CHANGED (digital): nobody hands a download over, so nobody is nudged about it.
       AND NOT o.is_digital
       AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '24 hours' <= now()
       AND (h.held_nudged_at IS NULL OR h.held_nudged_at + interval '7 days' <= now()
            OR (h.held_admin_at IS NULL
                AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '60 days' <= now()))
       -- Owner rule: test data never reaches a member or admin.
       AND o.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o.buyer_id, o.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o.buyer_id, o.seller_id) AND pr.is_seed)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      INSERT INTO public.shop_handovers (order_id) VALUES (r.id) ON CONFLICT (order_id) DO NOTHING;
      IF r.held_admin_at IS NULL AND r.held_from + interval '60 days' <= now() THEN
        -- H5 review note: like Declutter's system problem (20261102084222), the order gets an open problem, so it
        -- sits in admin > Shops orders' problems with the reason, and no tap pays or refunds it until an admin decides.
        UPDATE public.shop_handovers
           SET held_admin_at = now(), held_nudged_at = now(),
               problem_at = COALESCE(problem_at, now()),
               problem_note = COALESCE(problem_note,
                 'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.')
         WHERE order_id = r.id;
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/orders', r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/dashboard', r.buyer_id);
        v_test := public.is_test_subject(r.buyer_id) OR public.is_test_subject(r.seller_id);
        IF NOT v_test THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order held 60 days',
              'Nobody has confirmed a paid Shops handover for 60 days. The money is held until you decide it: pay the shop or refund the buyer.', '/admin?view=shops');  -- CHANGED (SHO-449)
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.shop_handovers SET held_nudged_at = now() WHERE order_id = r.id;
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Did you get your order?',
          'If you have it, tap "I got it" on the order in Shops. If not, report it there. Your money stays held until one of you says.',
          '/shops/orders', r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Did the buyer get this order?',
          CASE WHEN r.handover_mode = 'porch'
            THEN 'If it''s out, take the ready photo on the order. You aren''t paid until one of you says.'
            ELSE 'If they have it, tap "Handed over" on the order. You aren''t paid until one of you says.' END,
          '/shops/dashboard', r.buyer_id);
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('auto_handed_over', v_auto, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin);
END;
$function$;


-- 2. SHO-449: a permit or a Secretary of State number sent for checking tells every admin once, linked to the Shops
--    queue. A test shop or owner never reaches one (owner rule). A copy sent again (new file) or a changed number is a
--    new thing to check, so it tells them again; saving the shop with the same number does not.
CREATE OR REPLACE FUNCTION public.shop_permit_sent_tell_admins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  a record;
BEGIN
  IF NEW.status <> 'pending' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.document_path IS NOT DISTINCT FROM OLD.document_path AND OLD.status = 'pending' THEN
    RETURN NEW;
  END IF;
  IF NEW.is_seed OR public.is_test_subject(NEW.owner_id)
     OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = NEW.shop_id AND s.is_seed) THEN
    RETURN NEW;
  END IF;
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    PERFORM public.declutter_notify(a.user_id, 'info', 'Shops permit to check',
      'A shop sent a permit for you to check.', '/admin?view=shops');
  END LOOP;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_permit_sent_tell_admins() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_permit_sent_tell_admins ON public.shop_permits;
CREATE TRIGGER trg_shop_permit_sent_tell_admins
  AFTER INSERT OR UPDATE OF document_path, status ON public.shop_permits
  FOR EACH ROW
  EXECUTE FUNCTION public.shop_permit_sent_tell_admins();

CREATE OR REPLACE FUNCTION public.shop_sos_number_sent_tell_admins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  a record;
BEGIN
  IF NEW.sos_number IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.sos_number IS NOT DISTINCT FROM OLD.sos_number THEN
    RETURN NEW;
  END IF;
  IF NEW.is_seed OR public.is_test_subject(NEW.owner_id) THEN
    RETURN NEW;
  END IF;
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    PERFORM public.declutter_notify(a.user_id, 'info', 'Shops business number to check',
      'A shop sent a Secretary of State number for you to check.', '/admin?view=shops');
  END LOOP;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_sos_number_sent_tell_admins() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_sos_number_sent_tell_admins ON public.shops;
CREATE TRIGGER trg_shop_sos_number_sent_tell_admins
  AFTER INSERT OR UPDATE OF sos_number ON public.shops
  FOR EACH ROW
  EXECUTE FUNCTION public.shop_sos_number_sent_tell_admins();


-- 3. SHO-372: shop_digital_download_path RESTATED from 20261108182917 (newest CREATE). An admin may open a download's
--    file too, to decide a "broken or not as described" report; each admin open is written to admin_audit_log. Now
--    plpgsql and VOLATILE (it writes the log row); the signature, return and grants are unchanged.
CREATE OR REPLACE FUNCTION public.shop_digital_download_path(p_file_id uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  f public.shop_item_files;
BEGIN
  IF p_file_id IS NULL OR p_user IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO f FROM public.shop_item_files x WHERE x.id = p_file_id AND x.checked_at IS NOT NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF f.owner_id = p_user
     OR EXISTS (
       SELECT 1 FROM public.shop_order_lines l
        WHERE l.item_id = f.item_id
          AND l.kind = 'digital'
          AND public.shop_digital_access_ok(l.order_id, p_user)) THEN
    RETURN jsonb_build_object('storage_path', f.storage_path, 'file_name', f.file_name);
  END IF;
  -- NEW (SHO-372): an admin, logged.
  IF public.has_role(p_user, 'admin') THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (p_user, 'shop_digital_file_opened', 'shop_item_file', f.id::text,
            jsonb_build_object('item_id', f.item_id, 'file_name', f.file_name));
    RETURN jsonb_build_object('storage_path', f.storage_path, 'file_name', f.file_name);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_download_path(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_download_path(uuid, uuid) TO service_role;


-- 4. SHO-448: a hand refund is bounded by what the charge took: total_cents plus the $2 setup fee when this
--    order's charge carried it (setup_fee_state 'claimed', or 'put_back' after the app refunded it). RESTATED.

CREATE OR REPLACE FUNCTION public.shops_admin_record_hand_refund(p_admin uuid, p_order_id uuid, p_stripe_refund_id text,
  p_amount_cents integer, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := p_admin;
  v_note text := btrim(COALESCE(p_note, ''));
  v_ref text := btrim(COALESCE(p_stripe_refund_id, ''));
  o public.shop_orders;
  v_out text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  IF v_ref !~ '^(re|pyr)_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023', HINT = 'Paste the Stripe refund id (re_...).';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.stripe_payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (SHO-448): the setup fee rode on the same PaymentIntent, outside total_cents (S035).
  IF p_amount_cents IS NULL OR p_amount_cents <= 0
     OR p_amount_cents > o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END) THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023', HINT = 'Enter the amount refunded, at most what the buyer paid.';
  END IF;
  -- A re_ id another money row already holds is not this order's hand refund.
  IF NOT EXISTS (SELECT 1 FROM public.shop_hand_refunds h WHERE h.stripe_refund_id = v_ref AND h.order_id = o.id)
     AND NOT EXISTS (SELECT 1 FROM public.shop_refunds r WHERE r.stripe_refund_id = v_ref AND r.order_id = o.id)
     AND public.money_ref_in_use(v_ref) THEN
    RAISE EXCEPTION 'ref_already_used' USING ERRCODE = '23505',
      HINT = 'That Stripe id is already recorded on another payout or refund. Check you have the right one.';
  END IF;
  v_out := public.shop_record_hand_refund(o.stripe_payment_intent_id, v_ref, p_amount_cents, o.payment_livemode, 'admin', v_uid, v_note);
  IF v_out <> 'already' THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, 'shops_admin_record_hand_refund', 'shop_order', o.id::text,
            jsonb_build_object('stripe_refund_id', v_ref, 'amount_cents', p_amount_cents, 'note', v_note, 'outcome', v_out));
  END IF;
  RETURN jsonb_build_object('result', v_out, 'order_id', o.id);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.shop_record_hand_refund(p_payment_intent_id text, p_stripe_refund_id text,
  p_amount_cents integer, p_livemode boolean, p_how text, p_admin uuid, p_note text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  r public.shop_refunds;
  p public.shop_payouts;
  v_prior public.shop_hand_refunds;
  v_covered bigint;
  v_outcome text;
  v_full boolean;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_'
     OR p_stripe_refund_id IS NULL OR p_stripe_refund_id !~ '^(re|pyr)_[A-Za-z0-9]+$'
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 OR p_how IS NULL OR p_how NOT IN ('webhook', 'admin') THEN
    RAISE EXCEPTION 'invalid_hand_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_prior FROM public.shop_hand_refunds h WHERE h.stripe_refund_id = p_stripe_refund_id;
  IF FOUND THEN
    RETURN CASE WHEN v_prior.stripe_payment_intent_id = p_payment_intent_id THEN 'already' ELSE 'recorded_other_order' END;
  END IF;
  -- The order row lock first (every Shops money path takes it).
  -- 11-07: an order paid in two charges is found by the rest's PaymentIntent too, so a refund made by hand there is
  -- recorded and holds the order exactly like one on the deposit (option B: such refunds are only ever made by hand).
  SELECT * INTO o FROM public.shop_orders
   WHERE stripe_payment_intent_id = p_payment_intent_id
      OR (balance_payment_intent_id = p_payment_intent_id AND payment_plan = 'deposit_50')
   ORDER BY (stripe_payment_intent_id = p_payment_intent_id) DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_shops';
  END IF;
  SELECT * INTO r FROM public.shop_refunds WHERE order_id = o.id FOR UPDATE;
  IF r.id IS NOT NULL AND r.stripe_refund_id = p_stripe_refund_id THEN
    RETURN 'already';
  END IF;
  v_covered := p_amount_cents + COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h
                                           WHERE h.order_id = o.id AND h.failed_at IS NULL), 0);
  -- CHANGED (SHO-448): full is judged against the whole charge, the setup fee included when it carried one.
  v_full := v_covered >= o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END);
  IF o.captured_at IS NULL THEN
    v_outcome := 'recorded_not_charged';
  ELSIF r.id IS NOT NULL THEN
    v_outcome := CASE WHEN r.status = 'succeeded' THEN 'recorded_row_already_settled' ELSE 'recorded_refund_held' END;
  ELSE
    SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
    v_outcome := CASE WHEN p.id IS NOT NULL AND p.status IN ('succeeded', 'settled_by_hand') THEN 'recorded_after_payout'
                      WHEN v_full THEN 'closed_refunded' ELSE 'closed_partially_refunded' END;
  END IF;
  INSERT INTO public.shop_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, shop_refund_id, amount_cents,
                                        livemode, recorded_how, recorded_by, outcome, note)
  VALUES (p_stripe_refund_id, p_payment_intent_id, o.id, r.id, p_amount_cents, p_livemode, p_how, p_admin, v_outcome,
          NULLIF(btrim(COALESCE(p_note, '')), ''));
  -- Rule A: the whole order is held (its unsent app refund and its unsent payout).
  PERFORM public.shop_hold_order_for_hand_refund(o.id,
    format('refunded_by_hand: %s ($%s) was refunded in Stripe; decide this row by hand',
           p_stripe_refund_id, to_char(p_amount_cents / 100.0, 'FM999999990.00')));
  IF r.id IS NOT NULL OR v_outcome = 'recorded_not_charged' THEN
    RETURN v_outcome;
  END IF;
  -- No app refund: the order closes (whatever it was), and the shop is not paid by any clock.
  IF o.status = 'accepted' THEN
    PERFORM public.shop_return_stock(o.id);
    DELETE FROM public.shop_cottage_sales WHERE source_ref = o.id;
  END IF;
  IF o.status IN ('accepted', 'handed_over', 'cancelled', 'partially_refunded') THEN
    UPDATE public.shop_orders
       SET status = CASE WHEN v_full THEN 'refunded' ELSE 'partially_refunded' END,
           close_reason = 'refunded_by_hand', closed_at = COALESCE(closed_at, now())
     WHERE id = o.id;
  END IF;
  IF v_outcome <> 'recorded_after_payout' THEN
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
      format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out for now. Louisiana Helpr will tell you what happens next.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard', o.buyer_id);
  END IF;
  RETURN v_outcome;
END;
$fn$;


-- 5. shops_admin_queue RESTATED from 20261206203140 (newest CREATE).

CREATE OR REPLACE FUNCTION public.shops_admin_queue()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'problems', (SELECT COALESCE(jsonb_agg(x ORDER BY x.problem_at), '[]'::jsonb) FROM (
      SELECT o.id AS order_id, o.buyer_id, o.seller_id, o.shop_id, s.name AS shop_name, o.ready_date, o.items_cents,
             o.total_cents, o.card_fee_cents, o.tax_cents, o.handover_mode, h.problem_at, h.problem_note,
             h.ready_photo_path, h.ready_at, h.problem_photo_path, o.is_seed,
             -- NEW (SHO-442): the Helpr's side of a Helpr delivery.
             o.fulfillment,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.pickup_photo_path END AS helpr_pickup_photo_path,
             CASE WHEN o.fulfillment = 'helpr_delivers' THEN ht.dropoff_photo_path END AS helpr_dropoff_photo_path,
             -- NEW (SHO-445): who bought it and what, and how it was handed over, so the card can be decided.
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name,
             o.is_digital,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('title', l.title, 'quantity', l.quantity, 'kind', l.kind,
                                                           'at_buyer', l.at_buyer) ORDER BY l.title, l.id)
                         FROM public.shop_order_lines l WHERE l.order_id = o.id), '[]'::jsonb) AS lines,
             -- NEW (SHO-453): who opened the problem. The Helpr's answer and the 60-day sweep write their own notes
             -- (shop_helpr_answer_no_show, shop_handover_sweep); a download report comes from the buyer of a download.
             CASE WHEN h.problem_note LIKE 'The Helpr answers the shop''s "didn''t come" report:%' THEN 'helpr_answer'
                  WHEN h.held_admin_at IS NOT NULL AND h.problem_note LIKE 'Nobody has said anything about this handover for 60 days%' THEN 'no_confirm_60d'
                  WHEN o.is_digital THEN 'download'
                  ELSE 'buyer' END AS problem_source,
             -- NEW (SHO-372): the files of a download order, so the admin can open what the buyer got.
             CASE WHEN o.is_digital THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('file_id', f.id, 'file_name', f.file_name)
                                                                     ORDER BY f.position, f.id)
                                                     FROM public.shop_item_files f
                                                    WHERE f.checked_at IS NOT NULL
                                                      AND f.item_id IN (SELECT l2.item_id FROM public.shop_order_lines l2
                                                                         WHERE l2.order_id = o.id AND l2.kind = 'digital')), '[]'::jsonb)
                  ELSE '[]'::jsonb END AS files
        FROM public.shop_orders o
        JOIN public.shop_handovers h ON h.order_id = o.id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        -- NEW (SHO-442): at most one row (helpr_tasks_one_per_source), so no problem is listed twice.
        LEFT JOIN public.helpr_tasks ht ON ht.source_kind = 'shop_delivery' AND ht.source_id = o.id
       WHERE o.status = 'accepted' AND h.problem_at IS NOT NULL) x),
    'refunds', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT r.id AS refund_id, r.order_id, r.reason, r.fee_policy, r.refund_cents, r.status, r.attempts, r.last_error,
             r.created_at, r.next_attempt_at, o.is_seed,
             -- NEW (SHO-447): whose order it is, in words.
             s.name AS shop_name, (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name
        FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id
        LEFT JOIN public.shops s ON s.id = o.shop_id
       -- CHANGED (SHO-447): only refunds still open. 'settled_by_hand' (and 'succeeded') are done, so they leave the
       -- list; a cap keeps one bad day from growing it forever.
       WHERE r.status IN ('pending', 'failed', 'held_for_review')
       ORDER BY r.created_at LIMIT 200) x),
    'payouts', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at), '[]'::jsonb) FROM (
      SELECT p.id AS payout_id, p.order_id, o.seller_id, s.name AS shop_name, p.amount_cents, p.status, p.attempts,
             p.last_error, p.review_reason, p.created_at, (ph.helper_id IS NOT NULL) AS on_hold, ph.reason AS hold_reason, o.is_seed,
             -- NEW (SHO-464): why the payout waits on the shop owner's Stripe setup, and since when.
             w.category AS wait_category, w.first_waiting_at AS waiting_since
        FROM public.shop_payouts p
        JOIN public.shop_orders o ON o.id = p.order_id
        LEFT JOIN public.shops s ON s.id = o.shop_id
        LEFT JOIN public.payout_holds ph ON ph.helper_id = o.seller_id
        -- NEW (SHO-464): at most one row (primary key payout_kind, payout_id).
        LEFT JOIN public.payout_payee_waits w ON w.payout_kind = 'shop' AND w.payout_id = p.id
       -- held_for_review too (/code-review of shops-m3-v1 #6): a payout no cron will send is exactly one an admin must see.
       WHERE p.status IN ('pending', 'failed', 'held_for_review')) x),
    'facilitator', jsonb_build_object(
      'year', extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer,
      'ytd_cents', public.facilitated_la_sales_cents(extract(year FROM (now() AT TIME ZONE 'America/Chicago'))::integer),
      'warn_cents', 8000000, 'duty_cents', 10000000),
    'strikes', (SELECT COALESCE(jsonb_agg(x ORDER BY x.given_at DESC), '[]'::jsonb) FROM (
      SELECT k.id AS strike_id, k.user_id, k.offender_side, k.reason, k.order_id, k.given_at, k.expires_at,
             public.shop_active_strike_count(k.user_id) AS active_count, k.is_seed,
             -- NEW (SHO-464): who it is, in words.
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = k.user_id) AS member_name,
             CASE WHEN k.offender_side = 'shop' THEN (SELECT ks.name FROM public.shops ks WHERE ks.owner_id = k.user_id) END AS shop_name
        FROM public.shop_strikes k
       WHERE k.removed_at IS NULL AND k.expires_at > now()
       ORDER BY k.given_at DESC LIMIT 200) x));
END;
$fn$;


-- 6. SHO-117: shops_admin_pending_items also returns the option lists and the combinations a buyer can pick, with
--    their prices. RESTATED from 20261203210504 (newest CREATE); the return type grows, so DROP + CREATE.
DROP FUNCTION IF EXISTS public.shops_admin_pending_items();

CREATE FUNCTION public.shops_admin_pending_items()
 RETURNS TABLE(item_id uuid, shop_id uuid, shop_name text, owner_id uuid, kind text, subtype text, title text, description text, price_cents integer, submitted_at timestamptz, ai_checked_at timestamptz, ai_flag_reason text, text_flag_reason text, approved_items integer, photo_paths text[], owner_last_rejected_at timestamptz, owner_last_rejection_note text, is_seed boolean, hold_reason text, option_names text[], variants jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_feature('shops');
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Test data never counts (b62): "approved items" drops test items. The
  -- pending list keeps every item and says which are test (is_seed, S007), so
  -- the owner's card drops them while a test admin's run can still see its own.
  RETURN QUERY
    SELECT i.id, i.shop_id, s.name, i.owner_id, i.kind, i.subtype, i.title, i.description, i.price_cents,
           i.submitted_at, p.ai_checked_at, p.ai_flag_reason, p.text_flag_reason,
           (SELECT count(*)::integer FROM public.shop_items a
             WHERE a.shop_id = i.shop_id AND a.admin_approved_at IS NOT NULL AND a.is_seed IS NOT TRUE),
           (SELECT COALESCE(array_agg(ph.storage_path ORDER BY ph.position), ARRAY[]::text[])
              FROM public.shop_item_photos ph WHERE ph.item_id = i.id),
           rj.created_at, rj.details->>'note',
           -- NEW (S007): a test item, a test shop or a test owner; the card drops it (withoutTestRows).
           (i.is_seed OR s.is_seed OR public.is_test_subject(i.owner_id)),
           -- NEW (SHO-446): why it waits, from the same facts shops_publish_item held it on.
           CASE
             WHEN p.ai_checked_at IS NOT NULL AND p.ai_flag_reason IS NOT NULL THEN 'ai_flag'
             WHEN p.text_flag_reason IS NOT NULL THEN 'text_flag'
             WHEN p.admin_rejected_at IS NOT NULL THEN 'resent_after_rejection'
             WHEN rj.created_at IS NOT NULL THEN 'recent_rejection'
             WHEN p.ai_checked_at IS NULL THEN 'ai_not_run'
           END,
           -- NEW (SHO-117): the words and prices the admin approves along with the title.
           COALESCE(i.option_names, ARRAY[]::text[]),
           COALESCE((SELECT jsonb_agg(jsonb_build_object('values', to_jsonb(v.option_values), 'price_cents', v.price_cents)
                                      ORDER BY v.position, v.id)
                       FROM public.shop_item_variants v WHERE v.item_id = i.id AND v.active), '[]'::jsonb)
      FROM public.shop_items i
      JOIN public.shops s ON s.id = i.shop_id
      LEFT JOIN public.shop_item_private p ON p.item_id = i.id
      LEFT JOIN LATERAL (
        SELECT l.created_at, l.details FROM public.admin_audit_log l
         WHERE l.action = 'shop_item_rejected' AND l.details->>'owner_id' = i.owner_id::text
           AND l.created_at > now() - interval '30 days'
         ORDER BY l.created_at DESC LIMIT 1) rj ON true
     WHERE i.status = 'pending_review'
     ORDER BY i.submitted_at NULLS LAST, i.id
     LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_pending_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_pending_items() TO authenticated, service_role;


-- 7. SHO-117: shops_set_item_variants RESTATED from 20261206212945 (newest CREATE). An item waiting for an admin
--    whose lists, words or prices change gets a new submitted_at, so a decision on the old version is refused
--    (item_changed) and the admin sees what will go live.

CREATE OR REPLACE FUNCTION public.shops_set_item_variants(p_item_id uuid, p_option_names text[], p_variants jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
  v_names text[] := ARRAY[]::text[];
  v_name text;
  v_n integer;
  v_row jsonb;
  v_values text[];
  v_value text;
  v_price integer;
  v_stock integer;
  v_active boolean;
  v_keep uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_pos integer := 0;
  v_leak text;
  k integer;
  v_flag text;
  v_old_words text;
  v_words_changed boolean;
  v_status text;
  v_stored integer;
  v_had boolean;
  v_old_seen jsonb;  -- NEW (SHO-117)
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status NOT IN ('draft', 'pending_review', 'live') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  -- CHANGED (SHO-357): a preorder has one price and its checkout sends no option (shops_request_preorder), so options
  -- on a preorder item made every preorder fail with variant_required. Clearing the options is always allowed.
  IF v_item.preorder_ready_by IS NOT NULL AND cardinality(COALESCE(p_option_names, ARRAY[]::text[])) > 0 THEN
    RAISE EXCEPTION 'options_on_preorder' USING ERRCODE = '22023', HINT = 'Turn off the preorder to add options.';
  END IF;

  -- The lists: 0 to 3 names, 1 to 30 characters, no two alike.
  IF cardinality(COALESCE(p_option_names, ARRAY[]::text[])) > 3 THEN
    RAISE EXCEPTION 'too_many_option_lists' USING ERRCODE = '22023', HINT = 'An item has at most 3 option lists.';
  END IF;
  FOREACH v_name IN ARRAY COALESCE(p_option_names, ARRAY[]::text[]) LOOP
    v_name := btrim(COALESCE(v_name, ''));
    IF char_length(v_name) NOT BETWEEN 1 AND 30 THEN
      RAISE EXCEPTION 'invalid_option_name' USING ERRCODE = '22023', HINT = 'Name each option list in 1 to 30 characters.';
    END IF;
    IF lower(v_name) IN (SELECT lower(x) FROM unnest(v_names) x) THEN
      RAISE EXCEPTION 'invalid_option_name' USING ERRCODE = '22023', HINT = 'Give each option list its own name.';
    END IF;
    v_leak := public.contact_leak_reason(v_name);
    IF v_leak IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'check_violation',
        MESSAGE = v_leak || ' in an option. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
    END IF;
    v_names := v_names || v_name;
  END LOOP;
  v_n := cardinality(v_names);
  IF p_variants IS NULL OR jsonb_typeof(p_variants) <> 'array' THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
  END IF;
  IF v_n = 0 AND jsonb_array_length(p_variants) > 0 THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Add an option list first.';
  END IF;
  IF v_n > 0 AND jsonb_array_length(p_variants) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'too_many_variants' USING ERRCODE = '22023', HINT = 'An item has 1 to 100 combinations.';
  END IF;

  -- The words a buyer reads before this save (review follow-up 2: only new words re-run the check).
  v_old_words := public.shop_item_option_words(v_item.id);
  -- NEW (SHO-117): what an admin reviewing this item sees of its options before this save.
  v_old_seen := jsonb_build_object('names', to_jsonb(COALESCE((SELECT si.option_names FROM public.shop_items si WHERE si.id = v_item.id), ARRAY[]::text[])),
                   'rows', COALESCE((SELECT jsonb_agg(jsonb_build_array(v.option_values, v.price_cents) ORDER BY v.option_values)
                                       FROM public.shop_item_variants v WHERE v.item_id = v_item.id AND v.active), '[]'::jsonb));

  -- The item row is locked (shops_lock_own_item): write the names first, so
  -- the rollup sees them.
  UPDATE public.shop_items SET option_names = v_names, updated_at = now() WHERE id = v_item.id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_variants) LOOP
    IF jsonb_typeof(v_row) <> 'object' OR jsonb_typeof(v_row -> 'values') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_row -> 'values') <> v_n THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Each combination has one value for each option list.';
    END IF;
    v_values := ARRAY[]::text[];
    FOR v_value IN SELECT jsonb_array_elements_text(v_row -> 'values') LOOP
      v_value := btrim(COALESCE(v_value, ''));
      IF char_length(v_value) NOT BETWEEN 1 AND 30 THEN
        RAISE EXCEPTION 'invalid_option_value' USING ERRCODE = '22023', HINT = 'Keep each option from 1 to 30 characters.';
      END IF;
      v_leak := public.contact_leak_reason(v_value);
      IF v_leak IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'check_violation',
          MESSAGE = v_leak || ' in an option. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
      END IF;
      v_values := v_values || v_value;
    END LOOP;
    BEGIN
      v_price := (v_row ->> 'price_cents')::integer;
      v_stock := (v_row ->> 'stock_count')::integer;
      v_active := COALESCE((v_row ->> 'active')::boolean, true);
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
    END;
    IF v_price IS NULL OR v_price NOT BETWEEN 100 AND 500000 THEN
      RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
    END IF;
    IF v_stock IS NOT NULL AND v_stock NOT BETWEEN 0 AND 9999 THEN
      RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
    END IF;
    -- SHO-110: a rental has no stock count, per combination too.
    IF v_item.kind = 'rental' AND v_stock IS NOT NULL THEN
      RAISE EXCEPTION 'rental_no_stock' USING ERRCODE = '22023', HINT = 'A rental has no stock count.';
    END IF;
    -- SHO-111: a saved combination's row may carry the count the form loaded (expected_stock, null allowed).
    IF v_row ? 'expected_stock' THEN
      SELECT v.stock_count, true INTO v_stored, v_had
        FROM public.shop_item_variants v WHERE v.item_id = v_item.id AND v.option_values = v_values;
      IF COALESCE(v_had, false) THEN
        BEGIN
          v_stock := public.shops_stock_after_edit(v_stored, v_stock, (v_row ->> 'expected_stock')::integer);
        EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
          RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023';
        END;
      END IF;
      v_had := false;
    END IF;
    INSERT INTO public.shop_item_variants (item_id, option_values, price_cents, stock_count, active, position)
    VALUES (v_item.id, v_values, v_price, v_stock, v_active, v_pos)
    ON CONFLICT (item_id, option_values) DO UPDATE
      SET price_cents = EXCLUDED.price_cents, stock_count = EXCLUDED.stock_count,
          active = EXCLUDED.active, position = EXCLUDED.position, updated_at = now()
    RETURNING id INTO v_id;
    IF v_id = ANY (v_keep) THEN
      RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Each combination once.';
    END IF;
    v_keep := v_keep || v_id;
    v_pos := v_pos + 1;
  END LOOP;

  -- Each list holds at most 10 values.
  FOR k IN 1 .. v_n LOOP
    IF (SELECT count(DISTINCT v.option_values[k]) FROM public.shop_item_variants v
         WHERE v.id = ANY (v_keep)) > 10 THEN
      RAISE EXCEPTION 'too_many_option_values' USING ERRCODE = '22023', HINT = 'Each option list has at most 10 choices.';
    END IF;
  END LOOP;
  IF v_n > 0 AND NOT EXISTS (SELECT 1 FROM public.shop_item_variants v WHERE v.id = ANY (v_keep) AND v.active) THEN
    RAISE EXCEPTION 'invalid_variants' USING ERRCODE = '22023', HINT = 'Offer at least one combination.';
  END IF;

  -- The rest: kept switched off while an order line names it, else removed.
  UPDATE public.shop_item_variants v SET active = false, updated_at = now()
   WHERE v.item_id = v_item.id AND NOT (v.id = ANY (v_keep)) AND v.active
     AND EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.variant_id = v.id);
  DELETE FROM public.shop_item_variants v
   WHERE v.item_id = v_item.id AND NOT (v.id = ANY (v_keep))
     AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.variant_id = v.id);

  -- Q-variant-words (owner rule: content goes live at once; only a failed automatic check goes to an admin): the option
  -- lists and choices are words a buyer reads, so they pass the same word check as the title and description, with
  -- the same rule as a live title edit (shops_update_item, 20261105173912). Review follow-ups (11-06):
  --   1. New option words that hold a live item move submitted_at to now and clear live_at; the AI verdict (it judged
  --      the old words) and any admin approval are cleared, as shops_update_item does.
  --   2. Only NEW words re-run the check: a price, stock or on/off change that leaves the words a buyer reads the
  --      same never re-holds an item an admin approved.
  -- A live item with new words also waits after a rejection in the last 30 days, as a live title edit does.
  -- A draft is checked when it is listed (shops_publish_item reads the options too).
  v_words_changed := v_old_words IS DISTINCT FROM public.shop_item_option_words(v_item.id);
  v_status := v_item.status;
  IF v_words_changed THEN
    v_flag := public.shop_item_text_flag(v_item.kind, v_item.title,
                COALESCE(v_item.description, '') || ' ' || public.shop_item_option_words(v_item.id));
    IF v_item.status = 'live' AND (v_flag IS NOT NULL OR EXISTS (
         SELECT 1 FROM public.admin_audit_log l
          WHERE l.action = 'shop_item_rejected'
            AND l.details->>'owner_id' = v_uid::text
            AND l.created_at > now() - interval '30 days')) THEN
      v_status := 'pending_review';
    END IF;
    -- An item already waiting for an admin keeps the reasons it was held for (lead nit, 11-06): the admin still
    -- sees why; a new word flag is added on top, never a cleared one.
    UPDATE public.shop_item_private
       SET ai_checked_at = CASE WHEN v_item.status = 'pending_review' THEN ai_checked_at END,
           ai_flag_reason = CASE WHEN v_item.status = 'pending_review' THEN ai_flag_reason END,
           text_flag_reason = CASE WHEN v_item.status = 'draft' THEN text_flag_reason
                                   WHEN v_item.status = 'pending_review' THEN COALESCE(v_flag, text_flag_reason)
                                   ELSE v_flag END,
           updated_at = now()
     WHERE item_id = v_item.id;
    UPDATE public.shop_items
       SET admin_approved_at = NULL,
           status = v_status,
           submitted_at = CASE WHEN v_status = 'pending_review' AND v_item.status = 'live' THEN now() ELSE submitted_at END,
           live_at = CASE WHEN v_status = 'live' THEN live_at END
     WHERE id = v_item.id;
  END IF;

  -- NEW (SHO-117): a waiting item whose lists, words or prices changed is a new version for the admin.
  IF v_item.status = 'pending_review' AND v_old_seen IS DISTINCT FROM jsonb_build_object('names', to_jsonb(COALESCE((SELECT si.option_names FROM public.shop_items si WHERE si.id = v_item.id), ARRAY[]::text[])),
                   'rows', COALESCE((SELECT jsonb_agg(jsonb_build_array(v.option_values, v.price_cents) ORDER BY v.option_values)
                                       FROM public.shop_item_variants v WHERE v.item_id = v_item.id AND v.active), '[]'::jsonb)) THEN
    UPDATE public.shop_items SET submitted_at = now() WHERE id = v_item.id AND status = 'pending_review';
  END IF;

  UPDATE public.shop_items SET updated_at = now() WHERE id = v_item.id;
  RETURN jsonb_build_object('item_id', v_item.id, 'option_names', to_jsonb(v_names), 'variant_count', cardinality(v_keep),
    'held_for_review', v_item.status = 'live' AND v_status = 'pending_review');
END;
$fn$;


-- 8. SHO-457: category suggestions. The member hears back either way, and an approved suggestion can be marked added.
ALTER TABLE public.category_suggestions ADD COLUMN IF NOT EXISTS added_at timestamptz;
ALTER TABLE public.category_suggestions ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS category_suggestions_added_by_idx ON public.category_suggestions (added_by);

-- admin_review_category_suggestion RESTATED from 20261103055505 (newest CREATE): each member whose suggestion this
-- decides is told (test accounts skipped, one notice per member).
CREATE OR REPLACE FUNCTION public.admin_review_category_suggestion(p_id uuid, p_approve boolean, p_note text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid  uuid := (SELECT auth.uid());
  v_row  public.category_suggestions%ROWTYPE;
  v_to   text;
  v_n    integer;
  v_who  record;  -- NEW (SHO-457)
  v_area text;    -- NEW (SHO-457)
  v_msg  text;    -- NEW (SHO-457)
BEGIN
  PERFORM public.require_feature('suggest_category');
  IF v_uid IS NULL OR NOT COALESCE(public.has_role(v_uid, 'admin'::app_role), false) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_approve IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 300 THEN
    RAISE EXCEPTION 'note_too_long' USING ERRCODE = '22023';
  END IF;

  -- Read plain, then serialize on the WORDS before locking any row: two admins
  -- deciding two suggestions with the same words would otherwise each hold one
  -- row and wait for the other's (a deadlock). normalized is generated from a
  -- column nothing updates, so the key is stable.
  SELECT * INTO v_row FROM public.category_suggestions WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_suggestion' USING ERRCODE = 'PT404';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('review_category_suggestion'),
                                hashtext(v_row.suggested_in || '|' || v_row.normalized));
  SELECT * INTO v_row FROM public.category_suggestions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_suggestion' USING ERRCODE = 'PT404';
  END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '55000';
  END IF;

  v_to := CASE WHEN p_approve THEN 'approved' ELSE 'declined' END;
  UPDATE public.category_suggestions s
     SET status = v_to, reviewed_by = v_uid, reviewed_at = now(),
         admin_note = NULLIF(btrim(p_note), '')
   WHERE s.status = 'pending'
     AND s.suggested_in = v_row.suggested_in
     AND s.normalized = v_row.normalized;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  -- NEW (SHO-457): tell each member whose suggestion this decided. now() is the same moment the rows were stamped.
  v_area := CASE v_row.suggested_in WHEN 'jobs' THEN 'Jobs' WHEN 'declutter' THEN 'Declutter' ELSE 'Shops' END;
  FOR v_who IN
    SELECT DISTINCT s.user_id FROM public.category_suggestions s
     WHERE s.suggested_in = v_row.suggested_in AND s.normalized = v_row.normalized
       AND s.status = v_to AND s.reviewed_by = v_uid AND s.reviewed_at = now()
       AND s.user_id IS NOT NULL AND NOT COALESCE(public.is_test_subject(s.user_id), false)
  LOOP
    v_msg := CASE WHEN p_approve
      THEN format('Thanks for your idea. We''re adding "%s" to %s categories in an upcoming update.', v_row.suggestion, v_area)
      ELSE format('Thanks for suggesting "%s". We''re not adding it right now.', v_row.suggestion) END;
    -- A Declutter idea is filed under the Declutter listings switch by name (declutterNoticeKinds.test.ts); a Jobs or
    -- Shops idea keeps 'info' and its own screen's link (declutter_notice_type files a /shops link under Shops).
    IF v_row.suggested_in = 'declutter' THEN
      PERFORM public.declutter_notify(v_who.user_id, 'declutter_listings', 'About your category idea', v_msg, '/declutter');
    ELSE
      PERFORM public.declutter_notify(v_who.user_id, 'info', 'About your category idea', v_msg,
        CASE v_row.suggested_in WHEN 'jobs' THEN '/jobs' ELSE '/shops' END);
    END IF;
  END LOOP;

  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'review_category_suggestion', 'category_suggestion', p_id::text,
          jsonb_build_object('decision', v_to, 'area', v_row.suggested_in,
                             'suggestion', v_row.suggestion, 'resolved', v_n));
  RETURN v_n;
END;
$function$;

-- admin_list_category_suggestions RESTATED from 20261203210504 (newest CREATE): the approved list is the ones not
-- added yet (added_at IS NULL), so it is the list to add from.
CREATE OR REPLACE FUNCTION public.admin_list_category_suggestions(p_status text DEFAULT 'pending'::text)
 RETURNS TABLE(id uuid, area text, suggestion text, status text, created_at timestamp with time zone, suggester_name text, same_count bigint, reviewed_at timestamp with time zone, admin_note text, is_seed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_feature('suggest_category');
  IF NOT COALESCE(public.has_role((SELECT auth.uid()), 'admin'::app_role), false) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('pending', 'approved', 'declined') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  -- Test data never counts (b62): "N people asked for this" drops test accounts.
  RETURN QUERY
    SELECT s.id, s.suggested_in, s.suggestion, s.status, s.created_at,
           p.full_name::text,
           (SELECT count(*) FROM public.category_suggestions o
             WHERE o.suggested_in = s.suggested_in AND o.normalized = s.normalized
               AND NOT public.is_test_member(o.user_id)),
           s.reviewed_at, s.admin_note,
           -- NEW (SHO-451): a test account's suggestion; the card drops it (withoutTestRows).
           COALESCE(public.is_test_subject(s.user_id), false)
      FROM public.category_suggestions s
      LEFT JOIN public.profiles p ON p.user_id = s.user_id
     WHERE s.status = p_status
       -- NEW (SHO-457): an approved suggestion marked added leaves the list.
       AND (p_status <> 'approved' OR s.added_at IS NULL)
     ORDER BY s.created_at DESC
     LIMIT 200;
END;
$function$;

-- NEW (SHO-457): mark an approved suggestion added (every approved row with the same words in that area). Admin only,
-- audited. Returns how many rows it marked.
CREATE OR REPLACE FUNCTION public.admin_mark_category_suggestion_added(p_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_row public.category_suggestions%ROWTYPE;
  v_n   integer;
BEGIN
  PERFORM public.require_feature('suggest_category');
  IF v_uid IS NULL OR NOT COALESCE(public.has_role(v_uid, 'admin'::app_role), false) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.category_suggestions s WHERE s.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_suggestion' USING ERRCODE = 'PT404';
  END IF;
  IF v_row.status <> 'approved' THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '55000';
  END IF;
  UPDATE public.category_suggestions s
     SET added_at = now(), added_by = v_uid
   WHERE s.status = 'approved' AND s.added_at IS NULL
     AND s.suggested_in = v_row.suggested_in AND s.normalized = v_row.normalized;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'category_suggestion_added', 'category_suggestion', p_id::text,
          jsonb_build_object('area', v_row.suggested_in, 'suggestion', v_row.suggestion, 'marked', v_n));
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_mark_category_suggestion_added(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_category_suggestion_added(uuid) TO authenticated, service_role;
