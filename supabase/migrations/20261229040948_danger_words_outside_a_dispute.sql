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

-- Why somebody cancels or leaves is mostly everyday trouble: "family emergency", "my son is sick", "I have to pick up my
-- kids", "hurt my back". The shared rule reads emergency, a child and hurt as a danger, which is right in a report and would
-- text her at 3 AM here. For THESE reasons only, those phrases are taken out, whole.
-- Only the whole everyday phrase goes: "my son was hit by the poster" keeps "my son". Unless nothing but harmless filler is
-- left then ("so sorry, I can't make it today"), it is a danger. In doubt it texts.
CREATE OR REPLACE FUNCTION public.leave_reason_is_safety(p_words text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- A child, and a child in Spanish.
  c_kid text := '(step)?(son|daughter|kid|kiddo|child|children|baby|babies|toddler|newborn|grandson|granddaughter|grandkid|grandbaby|niece|nephew|little girl|little boy|little one|teenager)s?';
  c_hijo text := '(hij[oa]|niet[oa]|sobrin[oa]|niñ[oa]|beb[eé])s?';
  v_left text;
BEGIN
  IF NOT public.dispute_words_are_safety(p_words) THEN
    RETURN false;
  END IF;
  v_left := translate(p_words, '’‘', '''''');
  -- An emergency of one's own.
  v_left := regexp_replace(v_left, '\m(((i|we)(''ve)? )?(have|had|got|having) )?((a|an|my|our|some|sudden|unexpected|last minute) )*(family|medical|personal|health|dental|work|home|house|household|car|vet|pet|plumbing|childcare)(( and | or |/)(family|medical|personal|health|work|home))? emergenc(y|ies)( at home| at work)?\M', ' ', 'gi');
  v_left := regexp_replace(v_left, '\m((i|we)(''ve)? )?(have|has|had|having|got|due to|because of|for) an emergency( at home| at work)?\M|\man emergency (came up|has come up|come up|at home|at work|at my house)\M|\memergency (at home|at work|room|surgery|c-section|vet|dentist|dental|appointment)\M', ' ', 'gi');
  -- A child who is sick, busy, or needs a ride.
  v_left := regexp_replace(v_left, '\m(my|our|the) ' || c_kid || '( is| are| was| were| got| has| have| had| woke up| came down with|''s)( been)?( now| very| really| so| also| still| both| just| a little)?( feeling| running| home| having)?( with)?'
    || ' (a |an |the |his |her |their )?(high |bad |stomach |ear |school |soccer |football |dance |baseball |doctor''?s? |dentist |dental )?(sick|ill|unwell|under the weather|not feeling well|throwing up|fever|flu|cold|covid|strep|bug|virus|infection|graduating|graduation|appointment|game|recital|birthday|practice|meeting|surgery|in the hospital|at the hospital|at the doctor)\M', ' ', 'gi');
  -- Only the writer's own errand: "he is going to get my kids" stays.
  v_left := regexp_replace(v_left, '(\m(i|we)(''m|''re|''ve|''ll| am| are| will| can| was| were)?( just| also| really)?( (have|had|need|needed|got|gotta|must|going|gonna))?( got)?( to)? |(^|[.,!\n]|\m(and|but|so|sorry))\s*(have|had|need|needed|got|gotta)( to)? |\m(nobody|no one)( is| was)?( available)?( to| can| could)? |^\s*|[.!\n]\s*)(go )?(pick(ing)? up|drop(ping)?( off)?|get|watch|take care of|taking care of|care for|babysit(ting)?|stay(ing)?( home)? with) (my|our|the) ' || c_kid || '\M( up| off)?', ' ', 'gi');
  v_left := regexp_replace(v_left, '\m(my|our) ' || c_kid || '''?s?''? (school|daycare|teacher|doctor|dentist|babysitter|sitter|birthday|graduation|recital|game|practice|wedding|surgery|appointment)\M|\m(child ?care|child support)\M', ' ', 'gi');
  -- One's own body. "He pushed me and hurt my arm" keeps it: somebody else is doing it.
  v_left := regexp_replace(v_left, '(^\s*(sorry|hi|hey|hello|unfortunately|so sorry|i''m sorry)?[,.]?\s*|[.!\n]\s*|\mi(''ve| have)? )(just |really |also |accidentally |badly )*(hurt|hurting|injured) my (own |lower |upper |left |right |bad )*(back|knee|ankle|shoulder|hand|wrist|foot|leg|arm|hip|neck|finger|head|elbow|toe|rib)s?\M', ' ', 'gi');
  v_left := regexp_replace(v_left, '\mblood (pressure|work|test|sugar|clot|draw)s?\M', ' ', 'gi');
  -- Spanish.
  v_left := regexp_replace(v_left, '\m((tengo|tuve|tenemos|tuvimos|hubo) )?((una?|unas|mi) )?emergencias? (familiar|m[eé]dica|personal|dental|de salud|de familia|de trabajo|en (la |mi )?casa|en el trabajo|con mi familia)(es|s)?\M|\m((se )?(me|nos) )?(tengo|tuve|surgi[oó]|hubo|por) una emergencia( en (la |mi )?casa)?\M|\msala de emergencias?\M', ' ', 'gi');
  v_left := regexp_replace(v_left, '\m(mis?|nuestr[oa]s?) ' || c_hijo || '( menor| mayor| pequeñ[oa])? ((se )?(enferm[oó]|enfermaron)|(se )?(est[aá]n?|estuvo|puso|amaneci[oó]|tienen?|tuvo)( muy| un poco| con| una?| en)*( el| la)?( (enferm[oa]s?|mal[oa]?s?|fiebre|gripe|gripa|calentura|tos|covid|v[oó]mitos?|cita|hospital|cirug[ií]a|graduaci[oó]n|cumpleaños|juego)))\M', ' ', 'gi');
  v_left := regexp_replace(v_left, '\m(tengo|ten[ií]a|tuve|debo|necesito|voy) (que )?(a )?(ir )?(a )?(recoger|buscar|llevar|cuidar|por|quedarme con) (a )?(mis?|nuestr[oa]s?) ' || c_hijo || '\M|\mse (me )?enferm[oó] mi ' || c_hijo || '\M', ' ', 'gi');
  v_left := regexp_replace(v_left, '\mme (lastim[eé]|golpe[eé]) (la|el|mi|una?) (espalda|rodilla|tobillo|hombro|mano|muñeca|pie|pierna|brazo|cadera|cuello|dedo|cabeza|codo|costilla)s?\M|\m(presi[oó]n|examen|an[aá]lisis|prueba|muestra) (de )?(la )?sangre\M|\mgolpe de calor\M', ' ', 'gi');

  -- Only harmless filler may be left ("so sorry, I can't make it today"). Any other word texts: no list of dangers holds them
  -- all ("the door is locked from the outside"). One that does not text is still in Slack and on record (p_quiet below).
  RETURN regexp_replace(v_left, '\m((i|we) )?(can''?t|cannot|can not|won''?t be able to|am not able to) (make it|come|do it|do the job|work)\M|\m(i |we )?(have|need) to (cancel|reschedule)\M|\mno (puedo|podr[eé]) (ir|llegar|trabajar)\M|\mlo siento\M|\m(and|so|but|very|really|sorry|please|thanks?|thank you|today|tonight|tomorrow|yesterday|this|morning|afternoon|evening|week|for|y|muy|hoy|ma[nñ]ana|ayer|gracias|disculpe|perd[oó]n)\M', ' ', 'gi') ~ '\w';
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error', 'a reason for leaving could not be checked for danger', jsonb_build_object('source', 'leave_reason_is_safety'),
          jsonb_build_object('sqlstate', SQLSTATE, 'error', SQLERRM));
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.leave_reason_is_safety(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leave_reason_is_safety(text) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_ops_case_safety(p_view text, p_case uuid, p_uid uuid, p_words text, p_test boolean DEFAULT false, p_sure boolean DEFAULT false, p_quiet boolean DEFAULT false)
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
  v_who text := COALESCE(p_uid::text, 'nobody');
  v_capped boolean := false;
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

  -- p_quiet: a reason to cancel or leave that reads as everyday trouble (leave_reason_is_safety). No text, but never silent:
  -- always a log row, and a Slack post that says so, under a key of its own so it can't hold back a danger on the same case.
  IF p_quiet IS TRUE THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('info', 'safety text not sent: reads as everyday trouble', jsonb_build_object('source', 'notify_ops_case_safety'),
            jsonb_build_object('view', p_view, 'case_id', p_case::text, 'written_by', v_who));
  END IF;

  -- The text, as owner_alert_text sends a danger: at any hour, and a 'safety:' key, which the 12 an hour never count. One that
  -- can't be read texts. The kind says which page the link opens (ownerAlertText in _shared/smsPolicy.ts).
  BEGIN
    INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
    SELECT 'safety:' || p_view || ':' || p_case::text || ':' || COALESCE(p_uid::text, 'nobody'), now() WHERE p_quiet IS NOT TRUE
    ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
      WHERE t.last_sent_at <= now() - interval '15 minutes'
    RETURNING t.conversation_key INTO v_text;
    -- At most 3 of these texts an hour about one person's words, whatever the case: one member can't ring her phone all night.
    -- Past that Slack still says it, marked, and it is on record. One at a time per person, so two at once can't both be third.
    IF v_text IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('case-safety-texts:' || v_who, 0));
      IF (SELECT count(*) FROM private.support_text_throttle s
           WHERE s.conversation_key LIKE 'safety:sent:' || v_who || ':%' AND s.last_sent_at > now() - interval '1 hour') >= 3 THEN
        v_text := NULL;
        v_capped := true;
        INSERT INTO public.error_logs (severity, message, tags, context)
        VALUES ('warning', 'safety text not sent: 3 an hour for one person', jsonb_build_object('source', 'notify_ops_case_safety'),
                jsonb_build_object('view', p_view, 'case_id', p_case::text, 'written_by', v_who));
      ELSE
        INSERT INTO private.support_text_throttle (conversation_key, last_sent_at)
        VALUES ('safety:sent:' || v_who || ':' || gen_random_uuid()::text, now());
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_text := CASE WHEN p_quiet IS TRUE THEN NULL ELSE 'unread' END;
    v_capped := false;
  END;
  IF v_text IS NOT NULL THEN
    BEGIN
      -- 'safety' is a kind the text sender already knows: until its next version is live (functions deploy a few minutes after
      -- the database) the text says a safety problem was reported and opens Reports. owner_alert_case then picks the page.
      PERFORM public.owner_text_send('safety_' || p_view,
        jsonb_build_object('owner_support_text', true, 'owner_alert', 'safety', 'owner_alert_case', p_view)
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
      VALUES (CASE WHEN p_quiet IS TRUE THEN 'safety:quiet:' ELSE 'safety:slack:' END || p_view || ':' || p_case::text || ':' || COALESCE(p_uid::text, 'nobody'), now())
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
        -- slack-ops-alert paints every dispute_filed critical, whatever the severity.
        'kind',     CASE WHEN p_quiet IS TRUE THEN 'custom' ELSE 'dispute_filed' END,
        'severity', CASE WHEN p_quiet IS TRUE THEN 'warning' ELSE 'critical' END,
        'title',    CASE WHEN p_quiet IS TRUE THEN 'SAFETY? Reads as everyday trouble: a reason to cancel or leave a job' ELSE v_what END,
        'message',  'Someone may be in danger. Read it in Admin > ' || initcap(p_view) || ' now.'
                      || CASE WHEN p_quiet IS TRUE THEN ' (no text was sent: it reads as everyday trouble)' ELSE '' END,
        'fields',   jsonb_build_object('Job, order or strike ID', p_case::text,
                                       'Written by', COALESCE(p_uid::text, 'unknown'), 'Safety', CASE WHEN p_quiet IS TRUE THEN 'maybe' ELSE 'yes' END)
          || CASE WHEN p_quiet IS TRUE THEN jsonb_build_object('Text', 'not sent, reads as everyday trouble') WHEN v_capped THEN jsonb_build_object('Text', 'not sent: 3 this hour about this person already') ELSE '{}'::jsonb END,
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
REVOKE ALL ON FUNCTION public.notify_ops_case_safety(text, uuid, uuid, text, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_ops_case_safety(text, uuid, uuid, text, boolean, boolean, boolean) TO service_role;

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
  IF public.is_server_context() OR public.has_role(v_uid, 'admin'::app_role) THEN
    RETURN NULL;
  END IF;
  FOR i IN 2 .. TG_NARGS - 1 LOOP
    IF (v_new ->> TG_ARGV[i]) IS DISTINCT FROM (v_old ->> TG_ARGV[i]) AND (v_new ->> TG_ARGV[i]) IS NOT NULL
       -- Why a job was cancelled: everyday trouble is not a danger (leave_reason_is_safety), before or now.
       AND NOT (COALESCE(v_old ->> TG_ARGV[i], '') <> '' AND CASE WHEN TG_TABLE_NAME = 'jobs' THEN public.leave_reason_is_safety(v_old ->> TG_ARGV[i])
                                                                  ELSE public.dispute_words_are_safety(v_old ->> TG_ARGV[i]) END) THEN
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
    COALESCE(v_test, false) OR COALESCE((v_new ->> 'is_seed')::boolean, false), v_sure,
    TG_TABLE_NAME = 'jobs' AND public.leave_reason_is_safety(v_words) IS FALSE);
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
    COALESCE((SELECT j.is_seed IS TRUE OR public.is_test_subject(j.customer_id) FROM public.jobs j WHERE j.id = v_job.id), false),
    false, public.leave_reason_is_safety(v_reason) IS FALSE);$q$, '')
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
