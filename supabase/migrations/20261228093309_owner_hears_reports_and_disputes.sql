-- A member report and a new dispute text the owner (ADM-05, audit 2026-12-27)
--
-- Only a support message texted her. A report of a person or a post wrote a bell notice (0 of 83 admin bell notices were ever
-- read, and the three admin accounts have no phone registered for push), and a dispute posted to Slack. Both now use the
-- text channel that already works: sms_post_to_edge -> send-sms-notification, fixed words and a link, never anything typed.
--
-- How often (review 2026-12-28): one text an hour for all of one member's ordinary reports, however many things they report,
-- and one per disputed job each 15 minutes. Someone in danger has a key of their own, each 15 minutes, so a "Hi, are you
-- there?" a minute before never uses it up. Ordinary reports and support share 12 an hour; a dispute or a danger is never
-- held back by that and never uses it up. Danger messages from guests, who can type any address, have 12 an hour of their own.
--
-- When: support, disputes and danger text at any hour. Only an ordinary report between 9 PM and 8 AM in Louisiana waits, and
-- one text at 8 AM says there is something to read (owner_texts_flush, run by the text job that runs every 2 minutes).
--
-- A test, seed or admin reporter, and a report about a test account, listing, shop, message or job, text nobody.
CREATE TABLE IF NOT EXISTS private.owner_texts_waiting (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- When the 8 AM text was last asked for, and how often: a row leaves only once Twilio took the text (owner_texts_sent).
  asked_at timestamptz,
  tries integer NOT NULL DEFAULT 0
);
ALTER TABLE private.owner_texts_waiting ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.owner_texts_waiting FROM PUBLIC, anon, authenticated;

-- Does this say someone may be in danger, in English or Spanish? It only decides when and how often a text goes; no word of it
-- is ever in the text. A word too many costs one text at night; a word missing leaves someone waiting, so it leans to yes.
-- p_reason is what was picked (a report's reason, a support topic): "Report Someone", and anything about threats, violence,
-- harassment, weapons, unsafe work or a child, is always safety, whatever is typed in p_words.
CREATE OR REPLACE FUNCTION public.owner_text_is_safety(p_reason text, p_words text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT COALESCE(p_reason, '') ~* '^\[Report Someone\]|\m(child|kid|minor|underage|menor|niñ)'
      -- "Dog grooming" and "a minor scratch" are neither. Only those words are taken out, whole, and everything else in the
      -- text is still looked at. "Minor" goes only where it describes a thing ("a minor scratch"): "the minor" is a person,
      -- and change, wear, fix and repair are left out because they may be what someone had them do. In doubt it texts.
      OR regexp_replace(concat_ws(E'\n', p_reason, p_words),
           '\m(dog|cat|pet|puppy|horse)s? groom(ing|er|ers|ed)?\M|\mgroom(ing|ed) ((my|the|a|his|her|our|your) )?(dog|cat|pet|puppy|horse|lawn|yard)s?\M'
           '|(^|[\n.,;:]\s*|\m(a|some|only|has|have|had|with|very|few|and|or|any|no|normal) )minor (scratch|scuff|damage|issue|detail|flaw|crack|dent|stain|problem|thing|chip|tear|leak|delay|wear and tear)(s|es)?\M(?! (himself|herself|her|his|their)\M)',
           ' ', 'gi') ~* (
        '\m(threat|violen|harass|abus|assault|attack|stalk|danger|weapon|knife|knives|guns?\M|kill|stab|murder|rape|rapist|kidnap'
     || '|suicid|punch|chok|grop|blood|bleed|police|911\M|emergency|scared|afraid|terrif|unsafe (or|work|behav)|(feel|felt|am) unsafe'
     || '|(touch|hurt|hurting|touched|touching|shot|shoot|shooting|hits?|beat|beats|grabbed|grabs) (me|my|him|her|us)\M(?! up)|shot at|shooting at'
     || '|(follow|follows|followed|following) (me|my|us|her|him)\M|(outside|in front of|showed up at|came to) my (house|home|door|apartment|window)|broke in(to)? my'
     || '|won.?t (leave|let me (go|leave|out))|(come|coming|came) after me'
     -- Sexual, or about a child.
     || '|sexual|sexy\M|sex\M|naked|nudes?\M|nudity|genital|private parts|porn|molest|pedo|predator|groom|expos(ed|es|ing) (himself|herself|themsel|his|her)'
     || '|daughters?\M|(his|her|their|our|your|the|a|\w+[''’]s) (son|kid|niece|nephew|grandson)s?\M'
     || '|my (daughter|son|kid|little girl|little boy|baby|niece|nephew|grandson|granddaughter|grandkid)s?\M|child|children|minors?\M|underage|(little|young) (girl|boy)s?\M'
     -- Spanish
     || '|amenaz|acos(o|a|ó|á)|agred|agres|atac|peligr|arma(s|do|da)?\M|cuchill|navaja|machete|pistola|escopeta|matar|mató\M|apuñal|dispar(ó|o|a)|balazo'
     || '|asesin|viol(ar|ó|aron|ación|acion)\M|secuestr|sangr|polic[ií]a|emergencia|miedo|asustad|golpe|lastim|persig|persegu|insegur[ao]\M'
     || '|me (toc|peg|sigue|siguen|siguió|siguio|está siguiendo|esta siguiendo|agarr|forz)|sigui[eé]ndome|hizo daño|hacerme daño|hacer daño'
     || '|(afuera|fuera|frente|enfrente|cerca) (de|a) mi (casa|puerta|apartamento|ventana)|en mi puerta\M|no (se quiere ir|me deja (ir|salir))'
     || '|sexo\M|desnud|partes ([ií]ntimas|privadas)|genital|manose|pederast|se (desnud|exhib|expuso|bajó los pantalones)|exhibicionis'
     || '|mis? (hij|niet|sobrin|niñ|beb[eé])|niñ[oa]s?\M|menor(es)? de edad|(un|una|unos|unas|con|a) menor(es)?\M(?! (precio|costo|valor|tamaño)s?\M))')
      -- A person's age under 18 ("she is 13", "a 15 yo girl"), always; never a thing's ("a 12 year old dryer", "15 minutes").
      OR COALESCE(p_words, '') ~* (
        '\m(she|he|who)( is| was|[''’]s) (only |just |about |like |maybe )?([1-9]|1[0-7])( ?(years?|yrs?)([ -]old)?| ?y/?o)?\s*($|[.,;:!?)\n]| (and|but)\M)'
     || '|\m([1-9]|1[0-7])[ -]?((years?|yrs?)[ -]?old|y/?o) (girl|boy|son|student|sister|brother|cousin|neighbor|babysitter|helper|male|female)s?\M'
     || '|\m(a|an|the|my|his|her) ([1-9]|1[0-7])[ -]?((year|yr)[ -]?old|y/?o)\s*($|[.!?\n]| (who|whose|named|alone)\M)'
     || '|\m(chic[oa]|muchach[oa]|jovencit[oa]|joven|adolescente|nen[ea]|ella|él) (de|tiene|tenía|que tiene|que tenía) (solo |apenas )?([1-9]|1[0-7]) años\M')
      -- A girl, boy or teenager only beside a worrying word: "the boy next door mowed my lawn" waits.
      OR (COALESCE(p_words, '') ~* '\m(a|an|the|this|that|another|some|two) (\w+ )?(girl|boy|teen|teenager)\M(?![''’]s)|\m(teenage|teen) (girl|boy)s?\M|\m(teenagers|teens|preteens?)\M'
          AND p_words ~* ('\malone\M|\mkiss|\mundress|\mflirt|\mbeer|\malcohol|\mdrunk|\mdrugs?\M|\mvap(e|es|ing)\M|\mcrying\M|\mhow old\M|\msnapchat\M'
            || '|\m(in|into|inside|to) his (bed|bedroom|bathroom|room|car|truck|van|house|place|apartment)\M'
            || '|\m(messag|text|dm|chat|talk)\w* (to |with )?(a|the|this|that|another|some) (\w+ )?(girl|boy|teen)'
            || '|\m(photo|picture|pic|video)s? of (a|the|this|that|another|some) (\w+ )?(girl|boy|teen)'))
      OR (COALESCE(p_words, '') ~* '\m(un|una|la|el|esa|ese|esta|este) (chic[oa]|muchach[oa]|jovencit[oa]|adolescente|nen[ea])\M'
          AND p_words ~* '\ma solas\M|\mestaba sol[oa]\M|\mbes(ó|ar|ando)\M|\mborrach|\mcerveza|\mdrogas?\M|\m(en|a) su (carro|casa|cuarto|cama|troca|apartamento)\M');
$function$;
REVOKE ALL ON FUNCTION public.owner_text_is_safety(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_text_is_safety(text, text) TO service_role;

-- Sends one owner text now, or keeps it for 8 AM.
CREATE OR REPLACE FUNCTION public.owner_text_send(p_kind text, p_body jsonb, p_any_hour boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_any_hour IS TRUE OR public.sms_quiet_release(now(), time '21:00', time '08:00') <= now() THEN
    PERFORM public.sms_post_to_edge(p_body);
  ELSE
    INSERT INTO private.owner_texts_waiting (kind) VALUES (p_kind);
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_text_send(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_text_send(text, jsonb, boolean) TO service_role;

-- Asks for the one text at 8 AM for everything that waited. Returns how many it stands for, 0 = nothing asked for. The rows
-- stay until send-sms-notification says Twilio took it (owner_texts_sent); until then the next run asks again: five times one
-- run after another (100 seconds: longer than a call may take, so two are never on their way), then once an hour.
-- Its own request name, not owner_support_text: a copy of the function that can't clear the list refuses it and texts nobody.
CREATE OR REPLACE FUNCTION public.owner_texts_flush()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer;
  v_through bigint;
  v_asked timestamptz;
  v_tries integer;
BEGIN
  IF public.sms_quiet_release(now(), time '21:00', time '08:00') > now() THEN
    RETURN 0;
  END IF;
  SELECT count(*), max(id), max(asked_at), max(tries) INTO v_n, v_through, v_asked, v_tries FROM private.owner_texts_waiting;
  IF v_n = 0 OR v_asked > now() - (CASE WHEN v_tries < 5 THEN interval '100 seconds' ELSE interval '1 hour' END) THEN
    RETURN 0;
  END IF;
  UPDATE private.owner_texts_waiting SET asked_at = now(), tries = tries + 1 WHERE id <= v_through;
  PERFORM public.sms_post_to_edge(jsonb_build_object('owner_overnight', v_through));
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_texts_flush() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_texts_flush() TO service_role;

-- Twilio took the 8 AM text: what it stood for is off the list. Anything newer stays.
CREATE OR REPLACE FUNCTION public.owner_texts_sent(p_through bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer;
BEGIN
  DELETE FROM private.owner_texts_waiting WHERE id <= p_through;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_texts_sent(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_texts_sent(bigint) TO service_role;

-- Restated from 20261021193738 with the flush added first. It can't stop the members' texts.
CREATE OR REPLACE FUNCTION public.sms_dispatch_due()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_due integer;
BEGIN
  BEGIN
    PERFORM public.owner_texts_flush();
  EXCEPTION WHEN OTHERS THEN
    -- The members' texts below still go; error_logs reaches the ops sweep.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'the owner''s waiting texts were not sent', jsonb_build_object('source', 'sms_dispatch_due'),
            jsonb_build_object('sqlstate', SQLSTATE, 'error', SQLERRM));
  END;
  SELECT count(*) INTO v_due FROM public.sms_messages WHERE status = 'pending' AND due_at <= now();
  IF v_due > 0 THEN
    PERFORM public.sms_post_to_edge(jsonb_build_object('drain', true));
  END IF;
  RETURN jsonb_build_object('due', v_due);
END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_dispatch_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_dispatch_due() TO service_role;

CREATE OR REPLACE FUNCTION public.owner_alert_text(p_kind text, p_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_claimed text;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('report', 'safety', 'dispute') OR p_key IS NULL THEN
    RETURN false;
  END IF;
  DELETE FROM private.support_text_throttle WHERE last_sent_at < now() - interval '1 day';
  IF p_kind = 'report'
     AND (SELECT count(*) FROM private.support_text_throttle
           WHERE last_sent_at > now() - interval '1 hour' AND conversation_key NOT LIKE 'dispute:%' AND conversation_key NOT LIKE 'safety:%') >= 12 THEN
    IF NOT EXISTS (SELECT 1 FROM public.error_logs e
                    WHERE e.tags->>'source' = 'notify_owner_support_text' AND e.message = 'support text cap reached'
                      AND coalesce(e.tags->>'origin', '') <> 'client'
                      AND e.created_at > now() - interval '1 hour') THEN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('warning', 'support text cap reached', jsonb_build_object('source', 'notify_owner_support_text'), jsonb_build_object('kind', p_kind));
    END IF;
    RETURN false;
  END IF;
  INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
  VALUES (p_kind || ':' || p_key, now())
  ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
    WHERE t.last_sent_at <= now() - CASE WHEN p_kind = 'report' THEN interval '1 hour' ELSE interval '15 minutes' END
  RETURNING t.conversation_key INTO v_claimed;
  IF v_claimed IS NULL THEN
    RETURN false;
  END IF;
  PERFORM public.owner_text_send(p_kind, jsonb_build_object('owner_support_text', true, 'owner_alert', p_kind), p_kind <> 'report');
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  -- A text that can't be queued never stops a report or a dispute.
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error', 'owner text could not be queued', jsonb_build_object('source', 'owner_alert_text'),
          jsonb_build_object('kind', p_kind, 'sqlstate', SQLSTATE, 'error', SQLERRM));
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_alert_text(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_alert_text(text, text) TO service_role;

-- Is the reported thing a test one: marked so itself, on a test job, or belonging to a test account? A lookup that fails says
-- no and is logged, so a real report still texts.
CREATE OR REPLACE FUNCTION public.owner_report_is_test(p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_seed boolean := false;
  v_people uuid[] := '{}'::uuid[];
  v_job uuid;
BEGIN
  IF p_id IS NULL THEN
    RETURN false;
  END IF;
  CASE p_type
    WHEN 'user' THEN v_people := ARRAY[p_id];
    WHEN 'job' THEN v_job := p_id;
    WHEN 'application' THEN SELECT ARRAY[a.helper_id], a.job_id INTO v_people, v_job FROM public.applications a WHERE a.id = p_id;
    WHEN 'message' THEN SELECT ARRAY[m.sender_id], m.job_id INTO v_people, v_job FROM public.messages m WHERE m.id = p_id;
    WHEN 'review' THEN SELECT ARRAY[r.reviewer_id, r.reviewee_id], r.job_id INTO v_people, v_job FROM public.reviews r WHERE r.id = p_id;
    WHEN 'declutter_item' THEN SELECT i.is_seed, ARRAY[i.seller_id] INTO v_seed, v_people FROM public.declutter_items i WHERE i.id = p_id;
    WHEN 'declutter_wanted' THEN SELECT w.is_seed, ARRAY[w.user_id] INTO v_seed, v_people FROM public.declutter_wanted w WHERE w.id = p_id;
    WHEN 'declutter_question', 'declutter_answer' THEN
      SELECT i.is_seed, ARRAY[q.asker_id, i.seller_id] INTO v_seed, v_people
        FROM public.declutter_questions q JOIN public.declutter_items i ON i.id = q.item_id WHERE q.id = p_id;
    WHEN 'declutter_review' THEN SELECT r.is_seed, ARRAY[r.reviewer_id, r.reviewee_id] INTO v_seed, v_people FROM public.declutter_reviews r WHERE r.id = p_id;
    WHEN 'shop' THEN SELECT s.is_seed, ARRAY[s.owner_id] INTO v_seed, v_people FROM public.shops s WHERE s.id = p_id;
    WHEN 'shop_item' THEN
      SELECT i.is_seed IS TRUE OR s.is_seed IS TRUE, ARRAY[i.owner_id] INTO v_seed, v_people
        FROM public.shop_items i JOIN public.shops s ON s.id = i.shop_id WHERE i.id = p_id;
    WHEN 'shop_review' THEN SELECT r.is_seed, ARRAY[r.reviewer_id, r.reviewee_id] INTO v_seed, v_people FROM public.shop_reviews r WHERE r.id = p_id;
    WHEN 'shop_talk_message' THEN
      SELECT s.is_seed, ARRAY[t.buyer_id, s.owner_id] INTO v_seed, v_people
        FROM public.shop_talk_messages m JOIN public.shop_talks t ON t.id = m.talk_id JOIN public.shops s ON s.id = t.shop_id WHERE m.id = p_id;
    WHEN 'shop_custom_request' THEN
      SELECT c.is_seed IS TRUE OR s.is_seed IS TRUE, ARRAY[c.buyer_id, s.owner_id] INTO v_seed, v_people
        FROM public.shop_custom_requests c JOIN public.shops s ON s.id = c.shop_id WHERE c.id = p_id;
    WHEN 'home_listing' THEN SELECT ARRAY[h.owner_id] INTO v_people FROM public.rental_listings h WHERE h.id = p_id;
    WHEN 'home_talk_message' THEN
      SELECT ARRAY[m.sender_id, t.member_id, h.owner_id] INTO v_people
        FROM public.home_talk_messages m JOIN public.home_talks t ON t.id = m.talk_id LEFT JOIN public.rental_listings h ON h.id = t.listing_id WHERE m.id = p_id;
    ELSE NULL;
  END CASE;
  IF v_seed IS TRUE THEN
    RETURN true;
  END IF;
  IF v_job IS NOT NULL THEN
    SELECT j.is_seed, v_people || j.customer_id INTO v_seed, v_people FROM public.jobs j WHERE j.id = v_job FOR KEY SHARE;
    IF v_seed IS TRUE THEN
      RETURN true;
    END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM unnest(v_people) AS u(id)
                  WHERE u.id IS NOT NULL AND (public.is_test_subject(u.id)
                    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = u.id AND p.is_seed IS TRUE)));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('warning', 'could not tell whether a report is about a test', jsonb_build_object('source', 'owner_report_is_test'),
          jsonb_build_object('type', p_type, 'sqlstate', SQLSTATE, 'error', SQLERRM));
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_report_is_test(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_report_is_test(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_owner_report_text()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.reporter_id IS NULL
     OR public.is_test_subject(NEW.reporter_id)
     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.reporter_id AND p.is_seed IS TRUE)
     OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = NEW.reporter_id AND r.role = 'admin')
     OR public.owner_report_is_test(NEW.reported_type, NEW.reported_id) THEN
    RETURN NULL;
  END IF;
  -- Counted by who reports, so one member reporting ten listings is one text.
  PERFORM public.owner_alert_text(CASE WHEN public.owner_text_is_safety(NEW.reason, NEW.description) THEN 'safety' ELSE 'report' END, NEW.reporter_id::text);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error', 'owner text could not be queued', jsonb_build_object('source', 'notify_owner_report_text'),
          jsonb_build_object('report_id', NEW.id::text, 'sqlstate', SQLSTATE, 'error', SQLERRM));
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_owner_report_text() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reports_zz_report_owner_text ON public.reports;
CREATE TRIGGER trg_reports_zz_report_owner_text
  AFTER INSERT ON public.reports
  FOR EACH ROW
  WHEN (NEW.reported_type <> 'support')
  EXECUTE FUNCTION public.notify_owner_report_text();

-- Restated from 20261031012518. It still texts at any hour. New: a message from someone in danger has its own key and skips the
-- 12 an hour, and neither those nor disputes use the 12 up.
CREATE OR REPLACE FUNCTION public.notify_owner_support_text()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_sender uuid;
  v_guest text;
  v_key text;
  v_claimed text;
  v_thread uuid;
  v_safety boolean;
BEGIN
  BEGIN
    IF TG_TABLE_NAME = 'reports' THEN
      v_sender := NEW.reporter_id;
      v_safety := public.owner_text_is_safety(NEW.reason, NEW.description);
      IF v_sender IS NULL THEN
        -- The last line of a guest's ticket (_shared/supportGuest.ts), always written after what the guest typed.
        v_guest := lower(substring(COALESCE(NEW.description, '') FROM '<([^[:space:]@<>]+@[^[:space:]@<>]+)>$'));
      END IF;
    ELSE
      v_sender := NEW.sender_id;
      v_thread := NEW.team_thread_user_id;
      v_safety := public.owner_text_is_safety(NULL, NEW.content);
    END IF;

    IF v_sender IS NOT NULL AND (
         public.is_test_subject(v_sender)
         OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = v_sender AND p.is_seed IS TRUE)
         OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = v_sender AND r.role = 'admin')
       ) THEN
      RETURN NULL;
    END IF;
    IF v_guest IS NOT NULL AND (
         public.is_fixture_email(v_guest)
         OR v_guest ~ '@(example\.(com|org|net)|[^@]*\.(test|invalid|example|localhost))$'
       ) THEN
      RETURN NULL;
    END IF;

    -- Only a hash of a guest's address is kept.
    v_key := CASE WHEN v_safety THEN 'safety:' ELSE '' END
      || CASE WHEN v_sender IS NOT NULL THEN 'member:' || v_sender::text ELSE 'guest:' || md5(COALESCE(v_guest, 'unknown')) END;

    DELETE FROM private.support_text_throttle WHERE last_sent_at < now() - interval '1 day';

    -- A guest can type any address, so guests' danger messages have 12 an hour of their own. A member's never wait.
    IF v_safety AND v_sender IS NULL
       AND (SELECT count(*) FROM private.support_text_throttle
             WHERE last_sent_at > now() - interval '1 hour' AND conversation_key LIKE 'safety:guest:%') >= 12 THEN
      IF NOT EXISTS (SELECT 1 FROM public.error_logs e
                      WHERE e.tags->>'source' = 'notify_owner_support_text' AND e.message = 'guest danger text cap reached'
                        AND coalesce(e.tags->>'origin', '') <> 'client'
                        AND e.created_at > now() - interval '1 hour') THEN
        INSERT INTO public.error_logs (severity, message, tags, context)
        VALUES ('warning', 'guest danger text cap reached', jsonb_build_object('source', 'notify_owner_support_text'), '{}'::jsonb);
      END IF;
      RETURN NULL;
    END IF;
    IF v_safety IS NOT TRUE
       AND (SELECT count(*) FROM private.support_text_throttle
             WHERE last_sent_at > now() - interval '1 hour' AND conversation_key NOT LIKE 'dispute:%' AND conversation_key NOT LIKE 'safety:%') >= 12 THEN
      IF NOT EXISTS (SELECT 1 FROM public.error_logs e
                      WHERE e.tags->>'source' = 'notify_owner_support_text' AND e.message = 'support text cap reached'
                        AND coalesce(e.tags->>'origin', '') <> 'client'
                        AND e.created_at > now() - interval '1 hour') THEN
        INSERT INTO public.error_logs (severity, message, tags, context)
        VALUES ('warning', 'support text cap reached', jsonb_build_object('source', 'notify_owner_support_text'), '{}'::jsonb);
      END IF;
      RETURN NULL;
    END IF;

    INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
    VALUES (v_key, now())
    ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
      WHERE t.last_sent_at <= now() - interval '15 minutes'
    RETURNING t.conversation_key INTO v_claimed;
    IF v_claimed IS NULL THEN
      RETURN NULL;
    END IF;

    PERFORM public.sms_post_to_edge(jsonb_strip_nulls(jsonb_build_object('owner_support_text', true, 'team_thread_user_id', v_thread)));
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'support text could not be queued',
            jsonb_build_object('source', 'notify_owner_support_text'),
            jsonb_build_object('sqlstate', SQLSTATE, 'error', SQLERRM));
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_owner_support_text() FROM PUBLIC, anon, authenticated;

-- Restated from 20261030150104 with one line added.
CREATE OR REPLACE FUNCTION public.notify_ops_dispute_filed(
  _job_id uuid,
  _job_title text,
  _reason text,
  _opener_id uuid,
  _refiled boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_url text;
  v_key text;
  v_seed boolean;
  v_title text;
  v_message text;
  v_fields jsonb;
  v_link text := 'https://www.louisianahelpr.com/admin?view=disputes';
BEGIN
  v_title := CASE WHEN _refiled THEN 'Job re-disputed — escrow re-frozen'
                  ELSE 'Job disputed' END;
  v_message := '*' || COALESCE(_job_title, 'a job') || '* — ' || COALESCE(_reason, 'no reason given')
               || '. Payment is on hold pending admin review.';
  v_fields := jsonb_build_object(
    'Job ID',      _job_id::text,
    'Reason',      COALESCE(_reason, '—'),
    'Disputed by', _opener_id::text,
    'Re-filed',    CASE WHEN _refiled THEN 'yes' ELSE 'no' END
  );

  -- A test account's dispute goes to the digest too (owner 2026-10-30: test
  -- stuff never reaches the owner): the job's poster or Helpr, or the opener.
  -- Read in the same locked row read.
  SELECT j.is_seed OR public.is_test_subject(j.customer_id) OR public.is_test_subject(j.helper_id)
    INTO v_seed FROM public.jobs j WHERE j.id = _job_id FOR KEY SHARE;
  v_seed := coalesce(v_seed, false)
    OR public.is_test_subject(_opener_id);
  IF coalesce(v_seed, false) THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES (
      'info',
      left(v_title || ' — ' || v_message, 1000),
      jsonb_build_object('source', 'ops-alert-seed', 'kind', 'dispute_filed',
                         'seed', true, 'would_have_been', 'critical'),
      jsonb_build_object('fields', v_fields, 'link', v_link)
    );
    RETURN;
  END IF;

  -- CHANGED (ADM-05): a real dispute also texts the owner, once, as a support message does.
  PERFORM public.owner_alert_text('dispute', _job_id::text);

  v_url := public.get_supabase_url();
  v_key := public.get_service_role_key();

  IF v_url IS NULL OR v_key IS NULL THEN
    RAISE WARNING 'notify_ops_dispute_filed: vault secrets missing — Slack alert skipped for job %', _job_id;
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_url || '/functions/v1/slack-ops-alert',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type',  'application/json'
    ),
    body := jsonb_build_object(
      'kind',     'dispute_filed',
      'severity', 'critical',
      'title',    v_title,
      'message',  v_message,
      'fields',   v_fields,
      -- `?view=`, not `?tab=`: Admin.tsx reads searchParams.get("view").
      'link',     v_link
    )
  );
EXCEPTION WHEN OTHERS THEN
  -- pg_net absent, http_post signature changed, vault unreadable — none of
  -- these are worth failing a dispute over.
  RAISE WARNING 'notify_ops_dispute_filed: alert not posted for job %: %', _job_id, SQLERRM;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_ops_dispute_filed(uuid, text, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_ops_dispute_filed(uuid, text, text, uuid, boolean) TO service_role;
