-- Fix queue 1203, packets Q5-112 and Q5-109 (Low findings).
--
-- 1. FTU-1662 / FTU-0660: review_credential RESTATED verbatim from
--    20260907195145_review_credential_clears_boolean_and_queue_reads_helper_credentials.sql (the newest definition)
--    except the rejection notice. It added "Please re-upload a clearer document." to every reason, so "Document is
--    blurry, please re-upload a clearer photo." read twice, and an expired or wrong-name document was told to send a
--    clearer copy. Now: "Your license wasn't approved: <reason>. Open Licenses & insurance to send a new one."
-- 2. SHO-501: declutter_notify_strict RESTATED verbatim from
--    20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql plus one check: a test-subject
--    counterpart (public.is_test_subject: is_seed, test_accounts, fixture or test-domain email) never notifies a real
--    member, as the follow alerts and the Shops admin alerts already do.
-- 3. SHO-491: the shops_updates row of notification_type_pref_map says what it carries (item and permit checks, items
--    taken down, strikes), as the settings row now does.
--
-- Replay-safe: CREATE OR REPLACE and an UPDATE to a fixed value. Grants are unchanged by CREATE OR REPLACE and are
-- restated as they stand. PGlite proof: src/test/pglite/q5112CredentialNoticeAndTestCounterpart.pglite.mjs.

CREATE OR REPLACE FUNCTION public.review_credential(
  _user_id uuid,
  _credential text,
  _decision text,
  _reason text DEFAULT NULL::text,
  _expires date DEFAULT NULL::date
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
SET "TimeZone" TO 'America/Chicago'
AS $function$
DECLARE
  v_rows int;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only admins may review credentials';
  END IF;
  IF _credential NOT IN ('license','insurance') THEN
    RAISE EXCEPTION 'Invalid credential type';
  END IF;
  IF _decision NOT IN ('verified','rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  -- The invariant that lets get_user_credential_tier() fail closed on a NULL
  -- expiry without ever stranding an approved helper: you cannot approve
  -- without recording when it lapses. The date is printed on the document the
  -- admin is already looking at.
  IF _decision = 'verified' AND _expires IS NULL THEN
    RAISE EXCEPTION 'An expiry date is required to verify a credential';
  END IF;
  IF _decision = 'verified' AND _expires <= current_date THEN
    RAISE EXCEPTION 'That credential already expired on %', _expires;
  END IF;

  IF _credential = 'license' THEN
    UPDATE public.profiles
       SET license_status = _decision,
           -- A rejected document is not a held licence. Leaving this TRUE is
           -- what made the column unsafe to read on its own.
           is_licensed = (_decision = 'verified'),
           license_reviewed_at = now(),
           license_reviewed_by = auth.uid(),
           license_expires_at = CASE WHEN _decision = 'verified' THEN _expires ELSE NULL END,
           license_rejection_reason = CASE WHEN _decision = 'rejected' THEN _reason ELSE NULL END
     WHERE user_id = _user_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  ELSE
    UPDATE public.profiles
       SET insurance_status = _decision,
           is_insured = (_decision = 'verified'),
           insurance_reviewed_at = now(),
           insurance_reviewed_by = auth.uid(),
           insurance_expires_at = CASE WHEN _decision = 'verified' THEN _expires ELSE NULL END,
           insurance_rejection_reason = CASE WHEN _decision = 'rejected' THEN _reason ELSE NULL END
     WHERE user_id = _user_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  END IF;

  -- A profile UPDATE matching zero rows returns no error (CLAUDE.md, "A null
  -- `error` does NOT mean the write happened"). Raise BEFORE the notification
  -- and the audit row, so a decision that changed nothing cannot produce a
  -- success toast, an email to the helper, and an audit entry claiming it
  -- happened. The original wrote all three unconditionally.
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'No profile found for user %', _user_id;
  END IF;

  -- Mirror the decision onto helper_credentials when a row exists. Without
  -- this, surfacing that store in the queue below would let an admin decide a
  -- credential and change nothing in the table it came from — a zero-row write
  -- dressed as a decision. No-op when the helper has no such row.
  UPDATE public.helper_credentials
     SET status = _decision,
         verified_at = CASE WHEN _decision = 'verified' THEN now() ELSE NULL END,
         expiration_date = CASE WHEN _decision = 'verified' THEN _expires ELSE expiration_date END,
         rejection_reason = CASE WHEN _decision = 'rejected' THEN _reason ELSE NULL END,
         updated_at = now()
   WHERE user_id = _user_id
     AND credential_type = CASE WHEN _credential = 'license' THEN 'trade_license' ELSE 'insurance' END
     AND status IN ('unverified', 'submitted');

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (
    _user_id,
    CASE WHEN _credential = 'license'
      THEN CASE WHEN _decision = 'verified' THEN 'License verified' ELSE 'License needs attention' END
      ELSE CASE WHEN _decision = 'verified' THEN 'Insurance verified' ELSE 'Insurance needs attention' END
    END,
    CASE WHEN _decision = 'verified' THEN
      CASE WHEN _credential = 'license'
        THEN 'Your professional license has been verified. The Licensed badge is live on your profile until ' || to_char(_expires, 'FMMonth FMDD, YYYY') || '.'
        ELSE 'Your Certificate of Insurance has been verified. The Insured badge is live on your profile until ' || to_char(_expires, 'FMMonth FMDD, YYYY') || '.'
      END
    ELSE
      -- FTU-1662 / FTU-0660: the reason is the admin's, written to the member; no fixed "clearer document" tail
      -- (the reason may be an expired date or a name that does not match), and a reason's own full stop is not doubled.
      CASE WHEN _credential = 'license' THEN 'Your license wasn''t approved' ELSE 'Your insurance document wasn''t approved' END
        || COALESCE(': ' || NULLIF(rtrim(btrim(_reason), '. '), ''), '') || '. Open Licenses & insurance to send a new one.'
    END,
    CASE WHEN _decision = 'verified' THEN 'success' ELSE 'warning' END,
    '/profile?tab=credentials'
  );

  INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
  VALUES (
    auth.uid(),
    'credential_' || _decision,
    _user_id::text,
    'profile',
    jsonb_build_object('credential', _credential, 'reason', _reason, 'expires', _expires)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.review_credential(uuid, text, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_credential(uuid, text, text, text, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_message text, p_link text,
  p_other uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  -- DC-17: one link format for the seller's and buyer's notices (?tab=selling / ?tab=buying).
  -- BUY-30: and the order it is about, when it is this member's order with this counterpart.
  v_link text := public.declutter_notice_order_link(p_user, p_other, public.declutter_notice_link(p_link));
  -- Q2659: set by declutter_notice_ref for the one notice that follows it; cleared below.
  v_ref text := NULLIF(current_setting('declutter.notice_ref', true), '');
BEGIN
  PERFORM set_config('declutter.notice_ref', '', true); -- Q2659: one notice only, whatever happens below
  IF p_user IS NULL THEN
    RETURN;
  END IF;
  -- Q137: a seed (test) counterpart never notifies a real member.
  IF p_other IS NOT NULL
     AND COALESCE((SELECT o.is_seed FROM public.profiles o WHERE o.user_id = p_other), false)
     AND NOT COALESCE((SELECT r.is_seed FROM public.profiles r WHERE r.user_id = p_user), false) THEN
    RETURN;
  END IF;
  -- SHO-501: is_seed alone missed a test account that is not is_seed (test_accounts, a fixture or @example / .test
  -- address), which the follow alerts and the Shops admin alerts already catch with is_test_subject.
  IF p_other IS NOT NULL AND public.is_test_subject(p_other) AND NOT public.is_test_subject(p_user) THEN
    RETURN;
  END IF;
  -- Prices read the way the app shows them (src/lib/declutter/distance.ts
  -- formatPrice): whole dollars drop ".00", so "$30.00" is "$30" and "$30.50"
  -- stays. Every Declutter notice passes here, so callers that still format
  -- with to_char(..., 'FM999990.00') read right without being restated.
  -- The item is named first (20261028191646), so two orders' notices differ.
  -- Q2659: the cart line, order or offer an actionable notice asks the member to act on (declutter_notice_ref), so
  -- the notice stops counting as unread once that thing moves on (declutter_retire_ref_notices).
  INSERT INTO public.notifications (user_id, type, title, declutter_ref, message, link)
  VALUES (p_user, public.declutter_notice_type(p_type, p_title, v_link), p_title,
          CASE WHEN v_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN v_ref::uuid END,
          public.declutter_price_words(public.declutter_notice_names_item(p_user, p_other, v_link, p_message)), v_link);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_notify_strict(uuid, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_notify_strict(uuid, text, text, text, text, uuid) TO service_role;

UPDATE public.notification_type_pref_map
   SET description = 'Shops: item and permit checks, items taken down, and Shops strikes.'
 WHERE type = 'shops_updates';
