-- JOB-603 (fix queue 12-03 Q1-22): everyday job talk was hidden as "objectionable" and counted as a contact-sharing
-- strike, while the sender's bubble looked delivered.
--
-- objectionable_reason (newest: 20261027194309, verbatim but for two changes) hid, measured on prod with the function
-- itself: "this heat is gonna kill you out there, bring water", "we have coons getting in the attic", "there are
-- chinks in the mortar by the chimney", "lifting that couch alone is going to kill your back".
--   * 'coons?' and 'chinks?' leave the slur list (raccoons in an attic and gaps in mortar are Louisiana job words).
--   * The threat rule needs a first-person subject and "you": "I'll / I will / I'm gonna / I'm going to / I am going
--     to kill you" still hides; "<anything> is gonna kill you" and "kill your back" do not.
-- apply_message_scan_consequence (newest: 20261109211412, verbatim but for the new first branch) filed every hidden
-- message as fraud_flags 'off_platform_contact' and ran message_violation_ladder, whose warning says the message
-- "looked like contact info" and whose third strike restricts the account for 7 days. An 'objectionable' hit now files
-- 'objectionable_language' and tells the sender "Message not delivered" instead, with no strike.
-- The messages_scan_consequence triggers (20260903014624) are unchanged.
--
-- Proof: src/test/pglite/jobTalkNotObjectionable.pglite.mjs.

CREATE OR REPLACE FUNCTION public.objectionable_reason(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN p_text IS NULL OR btrim(p_text) = '' THEN NULL
    -- Slurs (racial, ethnic, homophobic, ableist), whole words, with common plurals. JOB-603: not "coons" (a common
    -- Louisiana attic job: raccoons) or "chinks" (gaps in mortar), which hid ordinary job messages.
    WHEN lower(p_text) ~ '\m(nigg(a|er|az|ers)|faggots?|fags?|dykes?|trann(y|ies)|retards?|spics?|kikes?|wetbacks?|beaners?|gooks?)\M' THEN 'objectionable'
    -- Explicit sexual language.
    WHEN lower(p_text) ~ '\m(cunts?|pussy|pussies|blowjobs?|handjobs?|dick ?pics?|nudes|send nudes|sexting|cum(shot|ming)?|jizz|porn)\M' THEN 'objectionable'
    -- Direct threats of violence aimed at the reader: a first-person subject and "you" (JOB-603: not "your", not a
    -- bare "gonna", so "this heat is gonna kill you" and "that couch is going to kill your back" are job talk).
    WHEN lower(p_text) ~ '\m(i(''| wi)ll|i''m gonna|im gonna|i''m going to|im going to|i am going to|i am gonna) (kill|shoot|stab|rape|murder) (you|u|ya)\M' THEN 'objectionable'
    WHEN lower(p_text) ~ '\m(kill yourself|kys)\M' THEN 'objectionable'
    ELSE NULL
  END;
$fn$;

REVOKE ALL ON FUNCTION public.objectionable_reason(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.objectionable_reason(text) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_message_scan_consequence()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reason text := COALESCE(NEW.flag_reason, 'Off-platform contact detected');
  v_result jsonb;
  v_first text;
BEGIN
  -- JOB-603 (20261206162933): a message hidden for a threat or a slur is not a contact leak. It gets its own evidence
  -- row, never the off-platform strike ladder (whose warning says "it looked like contact info" and whose third strike
  -- restricts the account), and one plain notice to the sender that it was not delivered.
  IF NEW.flag_reason = 'objectionable' THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
    VALUES (NEW.sender_id, 'objectionable_language', 'objectionable — message: ' || left(NEW.content, 200), NEW.job_id);
    -- Same rule as the ladder below: only the sender's own write tells the sender anything.
    IF auth.uid() IS NULL OR auth.uid() <> NEW.sender_id THEN
      RETURN NULL;
    END IF;
    -- The reader's first word, through member_display_name (Q2292: never a raw full_name split, which a tab or a
    -- no-break space could leave the surname attached to), as the other first-name readers do.
    SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
      FROM public.profiles p WHERE p.user_id = NEW.receiver_id;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (NEW.sender_id, 'Message not delivered',
      'Your message to ' || COALESCE(v_first, 'the other person')
        || ' was hidden because it read like a threat or a slur. If we got that wrong, use Help on the job to tell us.',
      'warning',
      CASE WHEN NEW.job_id IS NOT NULL AND NEW.receiver_id IS NOT NULL
           THEN '/messages?jobId=' || NEW.job_id::text || '&userId=' || NEW.receiver_id::text
           ELSE '/messages' END,
      NEW.job_id);
    RETURN NULL;
  END IF;

  -- Evidence trail, unchanged in shape and column set so anything already
  -- reading fraud_flags keeps working.
  INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
  VALUES (NEW.sender_id, 'off_platform_contact',
    v_reason || ' — message: ' || left(NEW.content, 200),
    NEW.job_id);

  -- The ladder acts on auth.uid(), and the messages INSERT policy already
  -- guarantees auth.uid() = sender_id. Re-checked rather than assumed: a
  -- service-role or console write records the evidence and escalates NOBODY.
  IF auth.uid() IS NULL OR auth.uid() <> NEW.sender_id THEN
    RETURN NULL;
  END IF;

  v_result := public.message_violation_ladder(v_reason, NEW.content, true);

  -- The ladder speaks for itself on a first, second or third strike. It stays
  -- silent only on 'duplicate' (this exact message inside 24h), so cover that
  -- one case here. Exactly one notification per hidden message, either way.
  IF v_result->>'action' = 'duplicate' THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (NEW.sender_id, 'Message hidden',
      'Your message was hidden because it looked like a phone number, email or outside payment. Keep contact and payments in the app. Repeated attempts can lead to a temporary restriction.',
      'warning', '/profile?tab=warnings');
  END IF;

  RETURN NULL;  -- AFTER trigger: the return value is ignored.
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_message_scan_consequence() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_message_scan_consequence() TO service_role;
