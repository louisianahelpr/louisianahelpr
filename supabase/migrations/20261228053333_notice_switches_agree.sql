-- SET-06, SET-07, SET-08, SET-12, SET-14, SET-15 (settings audit 12-27): what each notification switch says and what it
-- does did not agree.
--
-- WHAT WAS WRONG
--   SET-08  "<name> started work" and "Arrival confirmed" are written as 'info' and 'success', which the type map files
--           under "Account and safety alerts". So "Helpr's progress" did not turn them off, and the other switch did.
--   SET-14  "<name> updated availability" (Saved Helpr openings) is 'info' too: a member who asked for it got no push
--           when "Account and safety alerts" was off.
--   SET-15  How a dispute was decided is 'info' or 'warning': its email follows "Changes to my jobs", its push did not.
--   SET-07  Three always-on job reminders had no email at all, though the page says email brings them. Three payout
--           reminders were not recognised as reminders any more: their notices were reworded and the rows were not.
--   SET-12  Five job_reminder_types rows kept their old words, so the page showed those, in English, to Spanish readers.
--
-- FIX: one function answers "which switch is this notice under?" for push and for texts (notification_pref_column). It
-- reads the type map: a whole title first, then a title pattern (a key with '%', for titles that start with a name),
-- then the type's own switch. The rows below name the titles. The same titles email under the same switch
-- (jobs_notice_email_type). always_on_job_reminder lets send-notification-email know a reminder a job can't work
-- without, which it then sends even with "Changes to my jobs" email off.
--
-- No row, title or type of any notice changes. Nobody's saved switch changes.
-- MONEY: none. AUTHZ: two new read-only functions, service role only. REPLAY-SAFE: a replay finds its own text.
-- Proof: src/test/pglite/set08NoticeSwitchesAgree.pglite.mjs. Guard: src/test/set08NoticeSwitchesAgree.test.ts.

CREATE OR REPLACE FUNCTION public.notification_pref_column(p_type text, p_title text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT COALESCE(
           m.title_pref_columns ->> p_title,
           (SELECT t.value FROM jsonb_each_text(COALESCE(m.title_pref_columns, '{}'::jsonb)) AS t(key, value)
             WHERE position('%' in t.key) > 0 AND p_title LIKE t.key
             ORDER BY length(t.key) DESC, t.key LIMIT 1),
           m.pref_column)
    FROM public.notification_type_pref_map m
   WHERE m.type = p_type;
$fn$;
REVOKE ALL ON FUNCTION public.notification_pref_column(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_pref_column(text, text) TO service_role;

UPDATE public.notification_type_pref_map
   SET title_pref_columns = COALESCE(title_pref_columns, '{}'::jsonb) || jsonb_build_object(
         '% started work', 'work_status',
         '% updated availability', 'saved_helper_availability')
 WHERE type = 'info';
UPDATE public.notification_type_pref_map
   SET title_pref_columns = COALESCE(title_pref_columns, '{}'::jsonb) || jsonb_build_object('Arrival confirmed', 'work_status')
 WHERE type = 'success';
UPDATE public.notification_type_pref_map
   SET title_pref_columns = COALESCE(title_pref_columns, '{}'::jsonb) || jsonb_build_object(
         'Dispute decided', 'job_updates',
         'Our team will decide this dispute', 'job_updates',
         'Dispute resolved%', 'job_updates',
         'Dispute settled%', 'job_updates',
         'Dispute closed%', 'job_updates',
         'Settled as agreed%', 'job_updates')
 WHERE type IN ('info', 'warning');

-- A reminder a job can't work without, by its title and words. The email's own type is not the notice's type (it names
-- the email switch), so the type is not asked for.
CREATE OR REPLACE FUNCTION public.always_on_job_reminder(p_title text, p_message text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.job_reminder_types r
     WHERE r.always_on
       AND r.match_title = p_title
       AND (r.match_message_like IS NULL OR COALESCE(p_message, '') LIKE r.match_message_like));
$fn$;
REVOKE ALL ON FUNCTION public.always_on_job_reminder(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.always_on_job_reminder(text, text) TO service_role;

-- SET-12: the words the page and the Spanish list already have (src/lib/i18n/enNotifPrefs.ts, np.jr.*).
UPDATE public.job_reminder_types t
   SET label = v.label, description = v.description
  FROM (VALUES
    ('payout_hired', 'You''re hired: add your bank', 'Right after you''re hired, if your payout account isn''t ready.'),
    ('payout_followups', 'Reminders to add your bank', 'A day, 3 days and a week after you''re hired, until you add your bank.'),
    ('morning_of', 'You have a job today', 'At 8 AM on the day of a job that starts at 10 AM or later.'),
    ('two_hours', 'Your job starts in 2 hours', '2 hours before, with the address. Open the job, then More, then Directions.'),
    ('head_out', 'Time to head out', 'Tells you when to leave, based on your drive time (or 30 minutes before if we can''t tell). Not sent once you tap On my way.')
  ) AS v(kind, label, description)
 WHERE t.kind = v.kind
   AND (t.label, t.description) IS DISTINCT FROM (v.label, v.description);

-- SET-07: a notice is matched to its reminder by title, and the payout notices were reworded (_shared/payoutSetupReminder.ts)
-- while these rows kept the old titles. So the two always-on ones followed the member's switches like any other notice.
UPDATE public.job_reminder_types t
   SET match_title = v.match_title
  FROM (VALUES
    ('payout_hired', 'You''re hired. Add your bank to get paid.'),
    ('payout_money', 'Add your bank to get paid'),
    ('payout_followups', 'Add your bank to get paid')
  ) AS v(kind, match_title)
 WHERE t.kind = v.kind
   AND t.match_title IS DISTINCT FROM v.match_title;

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
      -- Push: the shared answer, not its own lookup.
      (10, 'fan_out_push_on_notification',
           $p$    SELECT COALESCE\(title_pref_columns ->> NEW\.title, pref_column\) INTO pref_col
      FROM public\.notification_type_pref_map
      WHERE type = NEW\.type;
$p$,
           $q$    -- CHANGED 20261228053333 (SET-08, SET-14, SET-15): notification_pref_column reads that rule, title patterns too.
    pref_col := public.notification_pref_column(NEW.type, NEW.title);
$q$, 'g'),
      -- Texts: the same switch as the push. They read the type's switch and never the title's.
      (20, 'sms_claim_due',
           $p$        SELECT pref_column INTO v_pref_col FROM public\.notification_type_pref_map WHERE type = n\.type;
$p$,
           $q$        -- CHANGED 20261228053333 (SET-08, SET-15): the same answer as the push, by title too.
        v_pref_col := public.notification_pref_column(n.type, n.title);
$q$, 'g'),
      (30, 'jobs_notice_email_type',
           $p$    WHEN p_type = 'success' AND p_title = 'Arrival confirmed' THEN p_type
    WHEN p_type = 'info' AND p_title LIKE '% started work' THEN p_type
$p$,
           $q$    -- CHANGED 20261228053333 (SET-08): under Helpr's progress, like their push.
    WHEN p_type = 'success' AND p_title = 'Arrival confirmed' THEN 'work_status'
    WHEN p_type = 'info' AND p_title LIKE '% started work' THEN 'work_status'
    -- CHANGED 20261228053333 (SET-07): the always-on reminders that had no email. 'We''ve asked support to step in' is not
    -- one: the two functions that write it (stalled-completion-reminder, arrival-confirm-reminder) email it themselves.
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('Still on for today?', 'Your crew job is tomorrow',
      'Your crew comes tomorrow') THEN 'job_updates'
$q$, 'g')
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
         AND p.prokind IN ('f', 'p')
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
      RAISE WARNING 'notice switches %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'notice switches %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
