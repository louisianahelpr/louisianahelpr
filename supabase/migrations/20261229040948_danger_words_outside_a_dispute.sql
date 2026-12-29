-- Q2919: danger words outside a dispute. "The poster pulled a gun on me" said while leaving a job, in a cancel reason, a
-- refund or Guarantee request, a fix request, a Declutter or Shops problem, a no-show answer or a strike appeal told nobody.
-- They text the owner at any hour now, by the same rule as a dispute (dispute_words_are_safety, 20261228154153).
--
--   1. notify_ops_case_safety: one text and one Slack post for each person's words on one case, each at most once in 15
--      minutes, with a link to the screen where the words are. The words go to neither. Test data goes to the error log only.
--      Like every danger it uses none of the 12 texts an hour an ordinary report counts against. It never stops what the
--      member was doing.
--   2. words_say_danger: one trigger function on the tables where those words are kept, so every way of writing them counts.
--      Words that were already a danger before the change are not sent again. A server job or an admin writing there is not
--      a member asking for help.
--   3. helper_abort_job, before any work started, keeps the reason nowhere a trigger could read it alone: it calls 1 itself.
--      (Once work started it opens a dispute, which is read already.)
--
-- Not here, because Admin has no screen that shows the words yet, so a link would lead nowhere: a Declutter refund request
-- before it reaches our team, a delivery note that opens no problem, and a rent dispute. docs/OPEN.md Q2919 has them.
--
-- MONEY: none. REPLAY-SAFE. Proof: src/test/pglite/dangerWordsOutsideADispute.pglite.mjs.
-- Guard: src/test/dangerWordsOutsideADispute.test.tsx.

CREATE OR REPLACE FUNCTION public.notify_ops_case_safety(p_view text, p_case uuid, p_uid uuid, p_words text, p_test boolean DEFAULT false, p_sure boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_url text;
  v_key text;
  v_text text;
  v_slack text;
  v_what text := CASE p_view WHEN 'jobs' THEN 'SAFETY: what somebody wrote about a job'
                             WHEN 'shops' THEN 'SAFETY: a Shops order problem' ELSE 'SAFETY: a Declutter problem' END;
BEGIN
  IF p_view IS NULL OR p_view NOT IN ('jobs', 'declutter', 'shops') OR p_case IS NULL THEN
    RAISE EXCEPTION 'notify_ops_case_safety: no screen for % %', p_view, p_case;
  END IF;
  IF p_sure IS NOT TRUE AND NOT public.dispute_words_are_safety(p_words) THEN
    RETURN;
  END IF;
  -- A test account's words reach nobody.
  IF p_test IS TRUE OR public.is_test_subject(p_uid) THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('info', v_what,
            jsonb_build_object('source', 'ops-alert-seed', 'kind', 'case_safety', 'seed', true, 'would_have_been', 'critical'),
            jsonb_build_object('case_id', p_case::text));
    RETURN;
  END IF;

  -- The text, as owner_alert_text sends a danger: at any hour, and a 'safety:' key, which the 12 an hour never count. One that
  -- can't be read texts. The kind says which page the link opens (ownerAlertText in _shared/smsPolicy.ts).
  BEGIN
    INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
    VALUES ('safety:' || p_view || ':' || p_case::text || ':' || COALESCE(p_uid::text, 'nobody'), now())
    ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
      WHERE t.last_sent_at <= now() - interval '15 minutes'
    RETURNING t.conversation_key INTO v_text;
  EXCEPTION WHEN OTHERS THEN
    v_text := 'unread';
  END;
  IF v_text IS NOT NULL THEN
    BEGIN
      PERFORM public.owner_text_send('safety_' || p_view,
        jsonb_build_object('owner_support_text', true, 'owner_alert', 'safety_' || p_view)
          || CASE WHEN p_view = 'jobs' THEN jsonb_build_object('owner_alert_job', p_case) ELSE '{}'::jsonb END, true);
    EXCEPTION WHEN OTHERS THEN
      -- The Slack post below still goes.
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'owner text could not be queued', jsonb_build_object('source', 'notify_ops_case_safety'),
              jsonb_build_object('view', p_view, 'case_id', p_case::text, 'sqlstate', SQLSTATE, 'error', SQLERRM));
    END;
  END IF;

  -- Slack alone may fail: the text above stays.
  BEGIN
    v_url := public.get_supabase_url();
    v_key := public.get_service_role_key();
    IF v_url IS NULL OR v_key IS NULL THEN
      RAISE WARNING 'notify_ops_case_safety: vault secrets missing, Slack alert skipped for %', p_case;
      RETURN;
    END IF;
    -- As in notify_ops_dispute_answer_safety: a key of its own, given back when the post fails; one that can't be read posts.
    BEGIN
      INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
      VALUES ('safety:slack:' || p_view || ':' || p_case::text || ':' || COALESCE(p_uid::text, 'nobody'), now())
      ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
        WHERE t.last_sent_at <= now() - interval '15 minutes'
      RETURNING t.conversation_key INTO v_slack;
    EXCEPTION WHEN OTHERS THEN
      v_slack := 'unread';
    END;
    IF v_slack IS NULL THEN
      RETURN;
    END IF;
    PERFORM net.http_post(
      url     := v_url || '/functions/v1/slack-ops-alert',
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
      body    := jsonb_build_object(
        'kind',     'dispute_filed',
        'severity', 'critical',
        'title',    v_what,
        'message',  'Someone may be in danger. Read it in Admin > ' || initcap(p_view) || ' now.',
        'fields',   jsonb_build_object('Job, order or strike ID', p_case::text,
                                       'Written by', COALESCE(p_uid::text, 'unknown'), 'Safety', 'yes'),
        'link',     'https://www.louisianahelpr.com/admin?view=' || p_view || CASE WHEN p_view = 'jobs' THEN '&job=' || p_case::text ELSE '' END));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_ops_case_safety: Slack alert not posted for %: %', p_case, SQLERRM;
  END;
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error', 'a danger in a member''s words could not be sent', jsonb_build_object('source', 'notify_ops_case_safety'),
          jsonb_build_object('view', p_view, 'case_id', p_case::text, 'sqlstate', SQLSTATE, 'error', SQLERRM));
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_ops_case_safety(text, uuid, uuid, text, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_ops_case_safety(text, uuid, uuid, text, boolean, boolean) TO service_role;

-- words_say_danger(<Admin view>, <the column with the case's id>, <a column of words>, ...)
CREATE OR REPLACE FUNCTION public.words_say_danger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  v_case uuid := (v_new ->> TG_ARGV[1])::uuid;
  v_test boolean;
  v_words text := '';
  v_sure boolean := false;
  i integer;
BEGIN
  IF v_uid IS NULL OR public.has_role(v_uid, 'admin'::app_role) THEN
    RETURN NULL;
  END IF;
  FOR i IN 2 .. TG_NARGS - 1 LOOP
    IF (v_new ->> TG_ARGV[i]) IS DISTINCT FROM (v_old ->> TG_ARGV[i]) AND (v_new ->> TG_ARGV[i]) IS NOT NULL
       AND NOT (COALESCE(v_old ->> TG_ARGV[i], '') <> '' AND public.dispute_words_are_safety(v_old ->> TG_ARGV[i])) THEN
      v_words := v_words || E'\n' || (v_new ->> TG_ARGV[i]);
    END IF;
  END LOOP;
  -- "Safety" picked as the reason of a Declutter problem says it without any of the words.
  v_sure := TG_OP = 'INSERT' AND TG_TABLE_NAME = 'declutter_problems' AND (v_new ->> 'reason') IS NOT DISTINCT FROM 'safety';
  IF v_words = '' AND NOT v_sure THEN
    RETURN NULL;
  END IF;
  IF TG_ARGV[0] = 'jobs' THEN
    SELECT j.is_seed IS TRUE OR public.is_test_subject(j.customer_id) OR public.is_test_subject(j.helper_id)
      INTO v_test FROM public.jobs j WHERE j.id = v_case FOR KEY SHARE;
  ELSIF TG_ARGV[0] = 'shops' THEN
    SELECT o.is_seed IS TRUE OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)
      INTO v_test FROM public.shop_orders o WHERE o.id = v_case;
  ELSE
    SELECT o.is_seed IS TRUE OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)
      INTO v_test FROM public.declutter_orders o WHERE o.id = v_case;
  END IF;
  PERFORM public.notify_ops_case_safety(TG_ARGV[0], v_case, v_uid, v_words,
    COALESCE(v_test, false) OR COALESCE((v_new ->> 'is_seed')::boolean, false), v_sure);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- What the member was doing always goes through.
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error', 'a member''s words could not be checked for danger', jsonb_build_object('source', 'words_say_danger'),
          jsonb_build_object('table', TG_TABLE_NAME, 'sqlstate', SQLSTATE, 'error', SQLERRM));
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.words_say_danger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_zz_cancel_words_danger ON public.jobs;
CREATE TRIGGER trg_jobs_zz_cancel_words_danger
  AFTER UPDATE OF cancellation_reason ON public.jobs
  FOR EACH ROW WHEN (NEW.cancellation_reason IS NOT NULL AND NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason)
  EXECUTE FUNCTION public.words_say_danger('jobs', 'id', 'cancellation_reason');
DROP TRIGGER IF EXISTS trg_job_revisions_zz_words_danger ON public.job_revisions;
CREATE TRIGGER trg_job_revisions_zz_words_danger
  AFTER INSERT ON public.job_revisions
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('jobs', 'job_id', 'description');
DROP TRIGGER IF EXISTS trg_refund_requests_zz_words_danger ON public.refund_requests;
CREATE TRIGGER trg_refund_requests_zz_words_danger
  AFTER INSERT ON public.refund_requests
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('jobs', 'job_id', 'reason');
DROP TRIGGER IF EXISTS trg_job_guarantee_claims_zz_words_danger ON public.job_guarantee_claims;
CREATE TRIGGER trg_job_guarantee_claims_zz_words_danger
  AFTER INSERT OR UPDATE OF note, poster_reject_note ON public.job_guarantee_claims
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('jobs', 'job_id', 'note', 'poster_reject_note');
DROP TRIGGER IF EXISTS trg_declutter_problems_zz_words_danger ON public.declutter_problems;
CREATE TRIGGER trg_declutter_problems_zz_words_danger
  AFTER INSERT OR UPDATE OF note, other_side_note, buyer_side_note ON public.declutter_problems
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('declutter', 'order_id', 'note', 'other_side_note', 'buyer_side_note');
DROP TRIGGER IF EXISTS trg_declutter_strikes_zz_words_danger ON public.declutter_strikes;
CREATE TRIGGER trg_declutter_strikes_zz_words_danger
  AFTER UPDATE OF appeal_note ON public.declutter_strikes
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('declutter', 'id', 'appeal_note');
DROP TRIGGER IF EXISTS trg_shop_handovers_zz_words_danger ON public.shop_handovers;
CREATE TRIGGER trg_shop_handovers_zz_words_danger
  AFTER INSERT OR UPDATE OF problem_note, shop_side_note ON public.shop_handovers
  FOR EACH ROW EXECUTE FUNCTION public.words_say_danger('shops', 'order_id', 'problem_note', 'shop_side_note');

DO $migrate$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_new text;
  v_any boolean;
  v_done boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'helper_abort_job',
           $p$  PERFORM set_config\('app\.helper_cancel_rpc', '0', true\);$p$,
           $q$  PERFORM set_config('app.helper_cancel_rpc', '0', true);

  -- ADDED 20261229040948 (Q2919): a danger in the reason for leaving, before any work started.
  PERFORM public.notify_ops_case_safety('jobs', v_job.id, v_uid, v_reason,
    COALESCE((SELECT j.is_seed IS TRUE OR public.is_test_subject(j.customer_id) FROM public.jobs j WHERE j.id = v_job.id), false));$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = r.fn
         AND p.prokind = 'f'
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
      RAISE WARNING 'danger words %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'danger words %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
