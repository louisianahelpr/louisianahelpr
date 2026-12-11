-- DEC-574 (fix queue 1203, Q4-78): taking down a listing or Wanted post, or removing a question, answer or review,
-- resolved only the one report the admin acted from. When several members reported the same thing, the others stayed
-- New with no Take It Down button left, and clearing them with Dismiss told those reporters "We looked into it and
-- didn't find a rule broken". Now each of the four RPCs resolves every open report (pending, new, investigating) on
-- the same target, so trg_reports_zz_reporter_outcome tells every reporter "took action" once.
--
-- Restated verbatim from the NEWEST CREATE of each function (measured 2026-12-10 with grep over supabase/migrations
-- on origin/train/ftux-1203):
--   declutter_admin_take_down_item   20261209210000_q4_53_declutter_offers_bundles_recheck.sql
--   declutter_admin_take_down_wanted 20261207163627_wanted_notices_say_wanted_post.sql
--   declutter_admin_remove_question  20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql
--   declutter_admin_remove_review    20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql
-- The ONLY change in each is the marked reports UPDATE. Already-resolved reports are left as they are (no second
-- "took action" notice). REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.
-- Proof: src/test/pglite/q478ReportsResolveTogether.pglite.mjs (3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_admin_take_down_item(p_item_id uuid, p_note text, p_report_id uuid DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required'
      USING ERRCODE = '22023', HINT = 'Say why the listing is taken down.';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- As declutter_admin_review_item: an admin never decides on their own listing.
  IF v_item.seller_id = v_uid THEN
    RAISE EXCEPTION 'own_listing' USING ERRCODE = '42501', HINT = 'Another admin must decide on your own listing.';
  END IF;
  -- Reserved / sold / completed have a buyer and money in play: those go through
  -- the order's problem case, never a take-down.
  IF v_item.status NOT IN ('live', 'paused', 'pending_review') THEN
    RAISE EXCEPTION 'item_not_removable' USING ERRCODE = '22023';
  END IF;
  -- The report, when the take-down comes from one, must be about this listing.
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_item' AND rp.reported_id = p_item_id) THEN
    RAISE EXCEPTION 'report_not_for_item' USING ERRCODE = '22023';
  END IF;

  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'came_down', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item taken down',
      format('"%s" was taken down, so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  UPDATE public.declutter_items SET status = 'removed', updated_at = now() WHERE id = p_item_id;
  UPDATE public.declutter_item_private SET review_note = v_note, updated_at = now() WHERE item_id = p_item_id;
  -- CHANGED (DEC-574): every open report on this listing is resolved with it, so each reporter hears "took action"
  -- once and none is left open (or later dismissed as "no rule broken") for a listing that is already down.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';

  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_listing_taken_down', 'declutter_item', p_item_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id, 'was', v_item.status));

  PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing was taken down',
    format('"%s" was taken down: %s', COALESCE(v_item.title, 'Your item'), v_note),
    '/declutter/item/' || p_item_id::text, v_uid);
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_item(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_item(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  w public.declutter_wanted%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO w FROM public.declutter_wanted WHERE id = p_wanted_id FOR UPDATE;
  IF NOT FOUND OR w.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF w.user_id = v_uid THEN
    RAISE EXCEPTION 'own_post' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_wanted' AND rp.reported_id = p_wanted_id) THEN
    RAISE EXCEPTION 'report_not_for_post' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_wanted
     SET status = 'closed', closed_at = COALESCE(closed_at, now()), removed_at = now(), photos_cleared = '{}'
   WHERE id = p_wanted_id;
  -- CHANGED (DEC-574): every open report on this Wanted post is resolved with it.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_wanted' AND reported_id = p_wanted_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_wanted_taken_down', 'declutter_wanted', p_wanted_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id));
  PERFORM public.declutter_wanted_notify(w.user_id, 'Your Wanted post was taken down',
    -- FTU-1305: "Wanted post", never the bare noun "Your Wanted".
    format('Your Wanted post for "%s" was taken down: %s', w.what, v_note), '/declutter?tab=wanted');
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_remove_question(p_question_id uuid, p_part text, p_note text, p_report_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  q public.declutter_questions%ROWTYPE;
  -- CHANGED (DEC-575)
  v_item public.declutter_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF p_part IS NULL OR p_part NOT IN ('question', 'answer') THEN
    RAISE EXCEPTION 'invalid_part' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO q FROM public.declutter_questions WHERE id = p_question_id FOR UPDATE;
  IF NOT FOUND OR q.removed_at IS NOT NULL OR (p_part = 'answer' AND q.answer IS NULL) THEN
    RAISE EXCEPTION 'question_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF q.asker_id = v_uid OR EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = q.item_id AND i.seller_id = v_uid) THEN
    RAISE EXCEPTION 'own_question' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type IN ('declutter_question', 'declutter_answer') AND rp.reported_id = p_question_id) THEN
    RAISE EXCEPTION 'report_not_for_question' USING ERRCODE = '22023';
  END IF;
  IF p_part = 'question' THEN
    UPDATE public.declutter_questions SET removed_at = now() WHERE id = p_question_id;
  ELSE
    UPDATE public.declutter_questions SET answer = NULL, answered_at = NULL WHERE id = p_question_id;
  END IF;
  -- CHANGED (DEC-574): every open report on what was removed is resolved with it. Removing the question takes its
  -- answer with it, so reports on either are resolved; removing only the answer resolves the answer's reports.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_id = p_question_id AND status IN ('pending', 'new', 'investigating')
              AND reported_type IN ('declutter_answer', CASE WHEN p_part = 'question' THEN 'declutter_question' END)))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE p_part WHEN 'question' THEN 'declutter_question_removed' ELSE 'declutter_answer_removed' END,
          'declutter_question', p_question_id::text,
          jsonb_build_object('note', NULLIF(v_note, ''), 'report_id', p_report_id, 'item_id', q.item_id,
                             'answer', CASE WHEN p_part = 'answer' THEN q.answer END));
  -- CHANGED (DEC-575): the author is told what was removed and why (the asker for a question, the seller for an
  -- answer). A test listing's question or answer tells nobody. Typed declutter_questions, the switch the question and
  -- its answer were sent under ('warning' fell back to declutter_refunds: declutterNoticeKinds.test.ts).
  SELECT * INTO v_item FROM public.declutter_items i WHERE i.id = q.item_id;
  IF FOUND AND NOT COALESCE(v_item.is_seed, false) THEN
    PERFORM public.declutter_notify(CASE p_part WHEN 'question' THEN q.asker_id ELSE v_item.seller_id END, 'declutter_questions',
      CASE p_part WHEN 'question' THEN 'Your question was removed' ELSE 'Your answer was removed' END,
      format('Louisiana Helpr removed your %s on "%s".', p_part, v_item.title)
        || CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END,
      '/declutter/item/' || q.item_id::text);
  END IF;
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_remove_question(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_remove_question(uuid, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  r public.declutter_reviews%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.declutter_reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND OR r.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF r.reviewer_id = v_uid OR r.reviewee_id = v_uid THEN
    RAISE EXCEPTION 'own_review' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_review' AND rp.reported_id = p_review_id) THEN
    RAISE EXCEPTION 'report_not_for_review' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_reviews SET removed_at = now() WHERE id = p_review_id;
  -- CHANGED (DEC-574): every open report on this review is resolved with it.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_review' AND reported_id = p_review_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_review_removed', 'declutter_review', p_review_id::text,
          jsonb_build_object('note', NULLIF(v_note, ''), 'report_id', p_report_id, 'order_id', r.order_id,
                             'stars', r.stars, 'comment', r.comment));
  -- CHANGED (DEC-575): the reviewer is told their review was removed and why. A test review tells nobody. Typed
  -- declutter_sales, the switch a Declutter review notice is sent under ('warning' fell back to declutter_refunds).
  IF r.reviewer_id IS NOT NULL AND NOT COALESCE(r.is_seed, false) THEN
    PERFORM public.declutter_notify(r.reviewer_id, 'declutter_sales', 'Your review was removed',
      format('Louisiana Helpr removed your review on %s.', public.declutter_order_items_named(r.order_id))
        || CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END,
      '/declutter?tab=' || CASE WHEN r.reviewer_side = 'seller' THEN 'selling' ELSE 'buying' END);
  END IF;
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;
