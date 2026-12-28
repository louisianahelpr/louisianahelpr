-- PRO-10 (audit 2026-12-27), part 2: a license or insurance that is running out says so.
--
-- The Helpr hears it 30 days before, 7 days before and the day it ends. When it ends, anyone with a booked job that asked
-- for a licensed (or licensed and insured) Helpr hears it too, once per job.
-- credential_expiry_sends holds what was already sent, so three runs a day (a missed one heals itself) send each once.
--
-- REPLAY-SAFE: IF NOT EXISTS, CREATE OR REPLACE, cron.schedule by name. MONEY: none.
-- Proof: src/test/pglite/profileRules1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE TABLE IF NOT EXISTS public.credential_expiry_sends (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential text NOT NULL CHECK (credential IN ('license', 'insurance')),
  expires_on date NOT NULL,
  -- 'soon30', 'soon7', 'ended' to the Helpr; 'job:<id>' to the person who booked them.
  stage text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, credential, expires_on, stage)
);
COMMENT ON TABLE public.credential_expiry_sends IS 'PRO-10: which "your license or insurance is running out" notices went out, so each goes once. Written by sweep_credential_expiry.';
ALTER TABLE public.credential_expiry_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.credential_expiry_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.credential_expiry_sends TO service_role;

DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.sweep_credential_expiry()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
SET "TimeZone" TO 'America/Chicago'
AS $fn$
DECLARE
  rec record;
  v_job record;
  v_stage text;
  v_claimed integer;
  v_sent integer := 0;
  v_day text;
  v_dia text;
  v_what text;
  v_que text;
  v_who text;
BEGIN
  FOR rec IN
    SELECT c.user_id, c.credential, c.expires_on, public.member_display_name(p.full_name, NULL) AS who, coalesce(p.language::text = 'es', false) AS es,
           c.status = 'verified' AS checked
      FROM public.profiles p
      CROSS JOIN LATERAL (VALUES
        (p.user_id, 'license', p.license_expires_at, p.is_licensed, p.license_status),
        (p.user_id, 'insurance', p.insurance_expires_at, p.is_insured, p.insurance_status)
      ) AS c(user_id, credential, expires_on, held, status)
     -- 'pending' with a date is a new document being checked: the date is still the old one's (review_credential writes the
     -- new date, auto_pending_credentials leaves it). The Helpr has done their part and hears nothing; the person who
     -- booked them still hears that the old one ran out.
     WHERE c.held AND c.status IN ('verified', 'pending')
       AND c.expires_on BETWEEN current_date - 14 AND current_date + 30
       AND p.anonymized_at IS NULL
     ORDER BY c.expires_on, c.user_id
     LIMIT 500
  LOOP
    -- The day printed on the document no longer counts, as in get_user_credential_tier, the rule that opens licensed jobs.
    v_stage := CASE WHEN rec.expires_on <= current_date THEN 'ended' WHEN rec.expires_on <= current_date + 7 THEN 'soon7' ELSE 'soon30' END;
    v_day := to_char(rec.expires_on, 'FMMonth FMDD');
    v_dia := to_char(rec.expires_on, 'FMDD') || ' de ' || (ARRAY['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month FROM rec.expires_on)::int];
    v_what := CASE WHEN rec.credential = 'license' THEN 'license' ELSE 'insurance' END;
    v_que := CASE WHEN rec.credential = 'license' THEN 'licencia' ELSE 'seguro' END;

    INSERT INTO public.credential_expiry_sends (user_id, credential, expires_on, stage)
    SELECT rec.user_id, rec.credential, rec.expires_on, v_stage WHERE rec.checked
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
    IF v_claimed > 0 THEN
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (rec.user_id,
        CASE WHEN v_stage = 'ended'
             THEN CASE WHEN rec.es THEN format('Su %s venció', v_que) ELSE format('Your %s expired', v_what) END
             ELSE CASE WHEN rec.es THEN format('Su %s vence el %s', v_que, v_dia) ELSE format('Your %s expires %s', v_what, v_day) END END,
        CASE WHEN v_stage = 'ended'
             THEN CASE WHEN rec.es
                       THEN format('Venció el %s, así que la insignia ya no aparece en su página. Envíe la nueva y la pondremos de vuelta cuando la revisemos.', v_dia)
                       ELSE format('It ran out %s, so the badge is off your page. Send the new one and it goes back up once we''ve checked it.', v_day) END
             ELSE CASE WHEN rec.es
                       THEN 'Tenga lista la nueva. Su insignia sigue en su página hasta ese día; entonces envíenos la nueva aquí y la revisaremos.'
                       -- Not "send it now": a new document replaces the old one, so the badge would come off early.
                       ELSE 'Get the new one ready. Your badge stays on your page until that day; send us the new one here then and we''ll check it.' END END,
        'warning', '/profile?tab=credentials');
      v_sent := v_sent + 1;
    END IF;

    CONTINUE WHEN v_stage <> 'ended';
    -- The people who booked them for work that asks for this document. Nobody hears it when another checked document
    -- still covers the job (get_user_credential_tier reads both places a document can be).
    FOR v_job IN
      SELECT j.id, j.title, j.customer_id, coalesce(cp.language::text = 'es', false) AS es
        FROM public.jobs j
        LEFT JOIN public.profiles cp ON cp.user_id = j.customer_id
       WHERE j.status IN ('accepted', 'in_progress')
         AND j.customer_id IS NOT NULL
         -- A job whose day has passed needs no check before it.
         AND coalesce(j.date_window_end, j.date_needed, current_date) >= current_date
         AND coalesce(j.credential_tier, 0) >= CASE WHEN rec.credential = 'license' THEN 2 ELSE 3 END
         AND (j.helper_id = rec.user_id
              OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = rec.user_id))
         AND public.get_user_credential_tier(rec.user_id) < j.credential_tier
         FOR SHARE OF j SKIP LOCKED
    LOOP
      INSERT INTO public.credential_expiry_sends (user_id, credential, expires_on, stage)
      VALUES (rec.user_id, rec.credential, rec.expires_on, 'job:' || v_job.id::text)
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_claimed = ROW_COUNT;
      CONTINUE WHEN v_claimed = 0;
      v_who := coalesce(rec.who, CASE WHEN v_job.es THEN 'Su Helpr' ELSE 'Your Helpr' END);
      INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
      VALUES (v_job.customer_id, v_job.id,
        CASE WHEN v_job.es THEN format('El %s de su Helpr venció', CASE WHEN rec.credential = 'license' THEN 'documento de licencia' ELSE 'seguro' END)
             ELSE format('Your Helpr''s %s expired', v_what) END,
        CASE WHEN v_job.es
             THEN format('El documento de %s de %s venció el %s. %s Si lo necesita para "%s", pregúntele antes del trabajo.', v_que, v_who, v_dia,
                         CASE WHEN rec.checked THEN 'Ya le pedimos el nuevo.' ELSE 'Estamos revisando el nuevo.' END, coalesce(nullif(btrim(v_job.title), ''), 'su trabajo'))
             ELSE format('%s''s %s ran out %s. %s If you need it for "%s", check with them before the job.', v_who, v_what, v_day,
                         CASE WHEN rec.checked THEN 'We''ve asked for the new one.' ELSE 'We''re checking the new one now.' END, coalesce(nullif(btrim(v_job.title), ''), 'your job')) END,
        'job_updates', '/posts?job=' || v_job.id::text);
      v_sent := v_sent + 1;
    END LOOP;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_credential_expiry() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_credential_expiry() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('sweep-credential-expiry', interval '26 hours',
            'PRO-10: tells a Helpr their license or insurance is running out, and the person who booked them when it has.',
            'exempt', 'Most days no document is near its date: nothing to send is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('sweep-credential-expiry', '35 15-17 * * *',
      $c$SELECT public.cron_record_work('sweep-credential-expiry', to_jsonb(public.sweep_credential_expiry()));$c$);
  END IF;
END
$do$;
