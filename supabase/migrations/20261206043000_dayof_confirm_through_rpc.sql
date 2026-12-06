-- Fix queue 1203 Q4-08, JOB-238 (deep audit 12-03, security): the day-before confirm was a direct client UPDATE.
--
-- JobConfirmation wrote jobs.helper_dayof_confirmed_at (Helpr) or jobs.poster_confirmed_at (poster) straight to
-- the table with the device clock. enforce_helper_jobs_column_whitelist lets the assigned Helpr write the day-of
-- stamp freely and no trigger checks its window, status or value. So a Helpr could stamp it the moment they
-- accepted, days before the window opens, or with any past or future time. That silences "Still on for tomorrow?",
-- the 3-hourly reminders, the poster's T-12h alert and the T-2h repost (every no-show safeguard).
--
-- Now:
--   1. confirm_job_still_on(p_job_id) is the one way to stamp either side's confirm. It runs as the caller
--      (auth.uid()), checks the caller is the job's poster or its booked Helpr, that the job is booked
--      (accepted or in_progress), and that the confirm window is open: from midnight the day before (America/
--      Chicago, the client's confirmOpensMs) until the poster's close (the start, or the end of the job day with
--      no start time; posterConfirmClosesMs) or the Helpr's (the end of the job day; helprConfirmClosed). It
--      stamps now() (server clock), never a client value. A second tap returns the stamp already there.
--   2. enforce_helper_jobs_column_whitelist (restated from 20261007113957, its newest definition) keeps
--      helper_dayof_confirmed_at on the allowed list, because helper_cancel_booking, helper_abort_job and the ban
--      settlements run as the Helpr and CLEAR it. A non-NULL stamp now needs app.confirm_rpc = '1', which only
--      confirm_job_still_on sets (transaction-local, cleared right after its one UPDATE).
--   3. enforce_poster_jobs_money_lock (restated from 20261106155941, its newest definition) does the same for
--      poster_confirmed_at: clears always pass (zz_jobs_schedule_move_clears_confirms and the poster-side reopen
--      paths clear it), a stamp needs the flag.
-- Writers of a NON-NULL helper_dayof_confirmed_at / poster_confirmed_at, read 2026-12-06 (scan of
-- supabase/migrations, supabase/functions, src): JobConfirmation (now the RPC); group_roster_departure's lead
-- hand-off, which runs after helper_id was set NULL, so the whitelist does not read it as the Helpr's own write;
-- 20261021074803's one-time backfill (a migration, server context). Server writes still pass (is_server_context).
-- The "confirmed" notice to the other side is now written by confirm_job_still_on itself, in the same transaction as
-- the stamp, with create-notification's job_confirmed words, type and link (so the Spanish shapes still match), and
-- emailed through public.send_notice_email (pg_net). The app no longer sends it as a second request.
-- MONEY: none. AUTHZ: tightened (two column stamps move behind an RPC). Replay-safe: CREATE OR REPLACE.
-- Proof: src/test/pglite/dayofConfirmThroughRpc.pglite.mjs; guard src/test/fixQueue1203/q4-08.test.tsx.

CREATE OR REPLACE FUNCTION public.enforce_helper_jobs_column_whitelist()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  changed_col text;
  allowed CONSTANT text[] := ARRAY[
    'status',
    'helper_confirmed_at',
    'helper_dayof_confirmed_at',
    'helper_on_the_way_at',
    'helper_completed_at',
    'proof_before_urls',
    'proof_after_urls',
    'dispute_reason',
    'dispute_evidence_urls',
    'disputed_at',
    -- Added 2026-09-05. Without this a helper cannot open a dispute at all:
    -- rpc_open_dispute stamps it in the same UPDATE as disputed_at/dispute_status.
    'disputed_by',
    'dispute_status',
    'dispute_helper_response',
    'cancelled_by',
    'cancelled_at',
    'cancellation_reason',
    'late_cancellation',
    'cancellation_fee',
    'cancellation_fee_status',
    'helper_id',
    'response_deadline',
    'updated_at'
  ];
BEGIN
  -- Only constrain the assigned helper acting on their own job. Everyone
  -- else (a server context; poster; admin) passes through — their
  -- access is governed by RLS as before. A NULL uid alone is not a server
  -- context: anon has one too (20260915051905).
  IF public.is_server_context()
     OR auth.uid() IS DISTINCT FROM OLD.helper_id
     OR auth.uid() = OLD.customer_id THEN
    RETURN NEW;
  END IF;

  FOR changed_col IN
    SELECT n.key
    FROM jsonb_each(to_jsonb(NEW)) AS n
    JOIN jsonb_each(to_jsonb(OLD)) AS o ON o.key = n.key
    WHERE n.value IS DISTINCT FROM o.value
  LOOP
    IF NOT (changed_col = ANY (allowed)) THEN
      -- BOTH arrival stamps are deliberately NOT in `allowed`: the only
      -- writer is public.mark_helper_arrival(), which computes the proximity
      -- verdict server-side, refuses (writing nothing) when the helper is not
      -- within 500ft, and sets this transaction-local flag. A direct PATCH
      -- from the client still hits the RAISE below. helper_arrived_at joined
      -- the verified stamp here in 20260915044137 (VN-33): while it was on the
      -- list, a helper 2000 miles away could mark themselves arrived with a
      -- plain PATCH and no location at all.
      IF changed_col IN ('helper_arrival_verified_at', 'helper_arrived_at',
                         'helper_arrival_near_miss_at', 'helper_arrival_near_miss_ft')
         AND current_setting('app.arrival_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- The dispute-resolution stamp, same pattern and for the same reason.
      -- Its only writer is public.rpc_withdraw_dispute(), which sets this flag
      -- transaction-locally only AFTER establishing that auth.uid() is the
      -- opener_id of a live dispute on this job. Listing the column in
      -- `allowed` instead would let a helper stamp their own job resolved with
      -- a plain PATCH and skip that check entirely — which is the whole reason
      -- the RPC exists.
      IF changed_col = 'dispute_resolved_at'
         AND current_setting('app.dispute_withdraw_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- The series end date, same pattern. Its only writer is
      -- public.end_recurring_series(), which sets this flag transaction-locally
      -- only after establishing that auth.uid() is the poster or the standing
      -- Helpr of the series. A direct PATCH is also refused by
      -- enforce_series_columns_client_lock.
      IF changed_col = 'series_ended_on'
         AND current_setting('app.series_end_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- A permanent ban handing back or cancelling the banned Helpr's own
      -- visits (end_series_for_banned_account, 20260927012808) may run inside
      -- that Helpr's own request (the consequence ladder). Its only writes of
      -- these columns are the server-owned ban marker and the day-of stamps a
      -- vacated visit resets; it sets app.series_end_rpc around them.
      IF changed_col IN ('series_ban_cancelled_at',
                         'dayof_confirm_reminder_sent_at', 'dayof_unanswered_poster_alert_sent_at',
                         'start_reminder_sent_at')
         AND current_setting('app.series_end_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- A new date / start time the OTHER party asked for and this Helpr
      -- accepted (Q407 (8)). Its only writer is
      -- public.respond_job_schedule_change(), which sets this flag
      -- transaction-locally only after checking the caller is the party the
      -- request is addressed to; the day-of stamps it resets go with it.
      IF changed_col IN ('date_needed', 'start_time', 'expires_at',
                         'dayof_confirm_reminder_sent_at', 'dayof_unanswered_poster_alert_sent_at',
                         'start_reminder_sent_at')
         AND current_setting('app.schedule_change_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- ADDED (Q1254): the place and details every booked Helpr agreed to.
      -- Its only writer is public.respond_job_detail_change(), which sets
      -- this flag transaction-locally only after checking the caller is a
      -- Helpr the request asked and still booked, and only once every booked
      -- Helpr has accepted; it clears it right after its one UPDATE. The map
      -- point travels with the address (Q1499).
      IF changed_col IN ('title', 'description', 'location', 'latitude', 'longitude', 'materials_note')
         AND current_setting('app.detail_change_rpc', true) = '1' THEN
        CONTINUE;
      END IF;
      -- A Helpr cancelling their own booking (Q402). Its only writer is
      -- public.helper_cancel_booking(), which sets this flag transaction-locally
      -- around its one reopen UPDATE, after checking auth.uid() holds the job,
      -- and resets the reminder sent-ats so the next Helpr's day-of machinery
      -- runs fresh. The flag only lets them be CLEARED, never stamped.
      IF changed_col IN ('dayof_confirm_reminder_sent_at', 'dayof_unanswered_poster_alert_sent_at',
                         'start_reminder_sent_at')
         AND current_setting('app.helper_cancel_rpc', true) = '1'
         AND to_jsonb(NEW) -> changed_col = 'null'::jsonb THEN
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Helpers may not modify jobs.% ', changed_col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- A helper may un-assign themselves (decline fallback sets helper_id NULL)
  -- but never reassign the job to another account.
  IF NEW.helper_id IS DISTINCT FROM OLD.helper_id AND NEW.helper_id IS NOT NULL THEN
    RAISE EXCEPTION 'Helpers may only clear jobs.helper_id, not reassign it'
      USING ERRCODE = '42501';
  END IF;

  -- Q1202: the offer's response window is the poster's (accept_application
  -- stamps it). The Helpr may only CLEAR it (the accept and the decline do,
  -- through definer RPCs that run as this Helpr), never move it: a Helpr who
  -- pushed it years out could hold an unconfirmed offer forever, because
  -- expire_unanswered_offers would never fire.
  IF NEW.response_deadline IS DISTINCT FROM OLD.response_deadline AND NEW.response_deadline IS NOT NULL THEN
    RAISE EXCEPTION 'Helpers may only clear jobs.response_deadline, not move it'
      USING ERRCODE = '42501';
  END IF;

  -- JOB-238 (20261206043000): the day-before confirm stamp. The Helpr may CLEAR it (helper_cancel_booking,
  -- helper_abort_job and the ban settlements run as this Helpr), but a stamp comes only from
  -- confirm_job_still_on, which checks the window and writes the server clock, and sets this flag around its
  -- one UPDATE. A direct PATCH could stamp it days early, or with any time, and silence every reminder and the
  -- repost.
  IF NEW.helper_dayof_confirmed_at IS DISTINCT FROM OLD.helper_dayof_confirmed_at
     AND NEW.helper_dayof_confirmed_at IS NOT NULL
     AND current_setting('app.confirm_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Helpers may only confirm through confirm_job_still_on, not set jobs.helper_dayof_confirmed_at'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_helper_jobs_column_whitelist() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_poster_jobs_money_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  changed_col text;
  locked_always CONSTANT text[] := ARRAY[
    'payment_status',
    'stripe_payment_intent_id',
    'boosted_at',
    'boost_expires_at',
    'boost_auto_extended',
    'is_urgent',
    'is_seed',
    -- Added 20260915044137 (VN-33). The Helpr arrival stamps are written
    -- only by mark_helper_arrival (helper) and reset by
    -- zz_jobs_arrival_integrity (which sorts after this trigger). A poster
    -- writing the GPS half would satisfy half of the arrival rule for them.
    'helper_arrived_at',
    'helper_arrival_verified_at',
    -- VN-33(b): server-owned near-miss record. A poster writing it would make
    -- their own confirmation count without the Helpr ever being near.
    'helper_arrival_near_miss_at',
    'helper_arrival_near_miss_ft',
    -- ADDED 20260925231810 (Q423). The Helpr's own acceptance and day-of
    -- confirmation. poster_cancel_job charges a late-cancel fee (and strikes
    -- the poster) only while helper_confirmed_at is set, so a poster who
    -- cleared it cancelled late for $0. No poster path writes either.
    'helper_confirmed_at',
    'helper_dayof_confirmed_at',
    -- ADDED 20261004165404 (Q1189). The row's birth time: browse freshness
    -- and the early-access cutoff read it, and no poster path writes it.
    'created_at',
    -- ADDED 20261007032429 (Q1366). The live Checkout Session. Only
    -- create-payment (service role) stamps it and stripe-webhook (service
    -- role) clears it; a poster rewriting it could point void-cancelled-
    -- payments' PaymentIntent lookup at another session, or clear it to make
    -- an open checkout read as "no checkout" to EditJobDialog and this lock.
    'stripe_session_id',
    -- ADDED 20261031051339 (owner's ID rule 2026-10-30). poster_cancel_job
    -- charges no fee and no strike for a hired Helpr with no verified ID only
    -- while this is NULL, so a poster who cleared it cancelled a Helpr who had
    -- already left for $0. The Helpr stamps it (helper_mark_on_the_way, or the
    -- tracker's own write as the assigned Helpr); no poster path writes it
    -- except the unassign below. Forging or moving it is refused too.
    'helper_on_the_way_at'
  ];
  locked_when_funded CONSTANT text[] := ARRAY[
    'budget',
    'urgent_fee',
    'platform_fee_amount',
    'platform_fee_percent',
    'helper_fee_percent',
    'customer_fee_amount',
    'commission_tax_amount',
    'sales_tax_amount',
    'protection_fee',
    'payment_status',
    'stripe_payment_intent_id',
    'helper_id',
    'poster_completed_at'
  ];
  -- ADDED 20260925231810 (Q423). The fee's clock: hours until
  -- date_needed + start_time. Moving it past 24h before cancelling took the
  -- fee to $0. Free to change while nobody is booked.
  locked_when_booked CONSTANT text[] := ARRAY[
    'date_needed',
    'start_time',
    -- ADDED 20261004165404 (Q1204, owner 2026-10-03): once a Helpr is booked
    -- the place and the details they agreed to are locked, like the schedule.
    -- PLACE: where the work is.
    'location',
    'parish',
    'zip_code',
    -- Coordinates are the place too: unlocked, a poster could move the pin
    -- with a PATCH and skip the location lock. The geocoder
    -- (backfill-job-geocode) writes them as service role, a server context.
    'latitude',
    'longitude',
    -- DETAILS: what the work is.
    'title',
    'description',
    'category',
    'special_requirements',
    'photos',
    'scope_video_url',
    'estimated_hours',
    -- With date_needed / start_time: "any time that day" vs a fixed time.
    'is_flexible_schedule',
    -- ADDED 20261004193548 (Q1245, lh-authz-rls review 2026-10-04): the
    -- terms the Helpr agreed to. TERMS: requires_w9 false -> true adds
    -- paperwork after the agreement (the require_photo_proof shape);
    -- credential_tier moves who qualifies; pricing_mode is how the price was
    -- set. SERIES: is_recurring and recurrence_interval are the series the
    -- Helpr signed up for (recurrence_days/weeks/end_date and series_split_ok
    -- are already locked by enforce_series_columns_client_lock).
    -- OWNERSHIP: department and business_id (the businesses feature was
    -- removed, 20260828011811). No SQL function, edge function or client
    -- update writes any of the seven (measured 2026-10-04), so the lock
    -- breaks no writer; the server keeps them (is_server_context passes).
    'requires_w9',
    'credential_tier',
    'pricing_mode',
    'is_recurring',
    'recurrence_interval',
    'department',
    'business_id',
    -- ADDED 20261006204113 (Q1461): what the poster said they will provide
    -- is part of the details the Helpr agreed to, like special_requirements.
    'materials_note',
    -- ADDED 20261106155941 (owner 2026-11-06, lead option A): the poster's
    -- taxed-kind answer (Q2083) decides whether the labor line is taxed, so it
    -- is part of the price the Helpr agreed to. No SQL function writes it on
    -- UPDATE and Edit job sends it only for an open job (measured 2026-11-06).
    'tax_kind'
  ];
BEGIN
  IF public.is_server_context()
     OR auth.uid() IS DISTINCT FROM OLD.customer_id THEN
    RETURN NEW;
  END IF;

  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'Posters may not reassign jobs.customer_id'
      USING ERRCODE = '42501';
  END IF;

  -- JOB-238 (20261206043000): the poster's day-before confirm. Clears always pass
  -- (zz_jobs_schedule_move_clears_confirms and the poster-side reopen paths clear it); a stamp comes only from
  -- confirm_job_still_on, which checks the window, writes the server clock and sets this flag.
  IF NEW.poster_confirmed_at IS DISTINCT FROM OLD.poster_confirmed_at
     AND NEW.poster_confirmed_at IS NOT NULL
     AND current_setting('app.confirm_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Posters may only confirm through confirm_job_still_on, not set jobs.poster_confirmed_at'
      USING ERRCODE = '42501';
  END IF;

  FOR changed_col IN
    SELECT n.key
    FROM jsonb_each(to_jsonb(NEW)) AS n
    JOIN jsonb_each(to_jsonb(OLD)) AS o ON o.key = n.key
    WHERE n.value IS DISTINCT FROM o.value
  LOOP
    IF changed_col = ANY (locked_always) THEN
      -- ADDED 20261003193541 (Q1180). report_helper_no_show's reopen clears
      -- the departed Helpr's acceptance stamps together with the unassign.
      -- Same flag and the same narrowness as the helper_id unassign below:
      -- the trusted ladder write, these two columns, cleared to NULL, in the
      -- UPDATE that sets helper_id NULL. A stamp left behind made the next
      -- Hire read as an already-accepted re-save (lh-authz-rls review F3).
      -- 20261031051339: helper_on_the_way_at goes the same way. Its one clear
      -- that can run as the poster is settle_one_off_jobs_for_banned_account's
      -- reopen, when the ban is settled inside the poster's own request.
      IF changed_col IN ('helper_confirmed_at', 'helper_dayof_confirmed_at', 'helper_on_the_way_at')
         AND (CASE changed_col WHEN 'helper_confirmed_at' THEN NEW.helper_confirmed_at
                               WHEN 'helper_on_the_way_at' THEN NEW.helper_on_the_way_at
                               ELSE NEW.helper_dayof_confirmed_at END) IS NULL
         AND NEW.helper_id IS NULL AND OLD.helper_id IS NOT NULL
         AND current_setting('app.trusted_ladder_write', true) = 'on' THEN
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Posters may not modify jobs.%', changed_col
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  IF OLD.payment_status IS DISTINCT FROM 'unpaid'
     OR OLD.stripe_session_id IS NOT NULL THEN
    FOR changed_col IN
      SELECT n.key
      FROM jsonb_each(to_jsonb(NEW)) AS n
      JOIN jsonb_each(to_jsonb(OLD)) AS o ON o.key = n.key
      WHERE n.value IS DISTINCT FROM o.value
    LOOP
      IF changed_col = ANY (locked_when_funded) THEN
        IF changed_col = 'helper_id'
           AND OLD.helper_id IS NULL
           AND NEW.helper_id IS NOT NULL
           AND OLD.status = 'open' THEN
          CONTINUE;
        END IF;
        -- ADDED 2026-09-05 — the server-owned UNASSIGN.
        -- `report_helper_no_show` reopens the job by clearing helper_id, and
        -- announces itself with the same transaction-local flag four other
        -- triggers already honour. Narrow on purpose: trusted ladder write,
        -- this column, and NULL specifically. Re-pointing helper_id at another
        -- person stays blocked even here.
        IF changed_col = 'helper_id'
           AND NEW.helper_id IS NULL
           AND current_setting('app.trusted_ladder_write', true) = 'on' THEN
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'Posters may not modify jobs.% once checkout has opened', changed_col
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  -- Q423: once a Helpr is booked (a single job's helper_id, or a crew roster
  -- row naming a Helpr) the schedule is the fee's clock.
  IF OLD.helper_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.group_job_helpers g
                 WHERE g.job_id = OLD.id AND g.helper_id IS NOT NULL) THEN
    -- require_photo_proof is NOT in the list: turning it OFF only relaxes the
    -- completion gate (enforce_helper_completion_gates reads it when the Helpr
    -- marks the job done), so the poster keeps that. Turning it ON adds work
    -- the Helpr did not agree to, so that direction is locked.
    IF OLD.require_photo_proof IS DISTINCT FROM TRUE
       AND NEW.require_photo_proof IS TRUE THEN
      RAISE EXCEPTION 'Posters may not change jobs.require_photo_proof once a Helpr is booked (job_id=%)', OLD.id
        USING ERRCODE = '42501',
              HINT = 'The place and details are locked once a Helpr is booked. Message them, or cancel and post the job again.';
    END IF;

    FOR changed_col IN
      SELECT n.key
      FROM jsonb_each(to_jsonb(NEW)) AS n
      JOIN jsonb_each(to_jsonb(OLD)) AS o ON o.key = n.key
      WHERE n.value IS DISTINCT FROM o.value
    LOOP
      IF changed_col = ANY (locked_when_booked) THEN
        -- ADDED 20260927012809 (Q407 (8)): a new date / start time the Helpr
        -- ASKED for and this poster ACCEPTED. Its only writer is
        -- respond_job_schedule_change (20260927012807), which sets this
        -- transaction-local flag only after checking that the caller is the
        -- party the request is addressed to and the request is still live,
        -- and clears it right after its one UPDATE. Only the schedule columns
        -- pass; locked_always and locked_when_funded above still apply.
        -- 20261004165404: the carve-out covers the two schedule columns only,
        -- so the flag cannot also unlock the place and details above.
        IF changed_col IN ('date_needed', 'start_time')
           AND current_setting('app.schedule_change_rpc', true) = '1' THEN
          CONTINUE;
        END IF;
        IF changed_col IN ('date_needed', 'start_time') THEN
          RAISE EXCEPTION 'Posters may not move jobs.% once a Helpr is booked (job_id=%)', changed_col, OLD.id
            USING ERRCODE = '42501',
                  HINT = 'A booked Helpr planned around this time. Message them, or cancel and post the job again for the new time.';
        END IF;
        RAISE EXCEPTION 'Posters may not change jobs.% once a Helpr is booked (job_id=%)', changed_col, OLD.id
          USING ERRCODE = '42501',
                HINT = 'The place and details are locked once a Helpr is booked. Message them, or cancel and post the job again.';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_poster_jobs_money_lock() FROM PUBLIC, anon, authenticated;

-- The one writer of a day-before confirm stamp (JOB-238).
CREATE OR REPLACE FUNCTION public.confirm_job_still_on(p_job_id uuid)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_poster boolean;
  v_now timestamptz := now();
  v_opens timestamptz;
  v_closes timestamptz;
  v_recipient uuid;
  v_who text;
  v_day text;
  v_job_title text;
  v_title text;
  v_message text;
  v_link text;
  v_notice_id uuid;
BEGIN
  IF p_job_id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status, j.date_needed, j.start_time,
         j.helper_dayof_confirmed_at, j.poster_confirmed_at
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;

  IF v_uid = v_job.customer_id THEN
    v_poster := true;
  ELSIF v_uid = v_job.helper_id THEN
    v_poster := false;
  ELSE
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;

  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_live' USING ERRCODE = 'P0001';
  END IF;

  -- Already confirmed: the stamp stands (a double tap, or two open tabs).
  IF v_poster AND v_job.poster_confirmed_at IS NOT NULL THEN
    RETURN v_job.poster_confirmed_at;
  ELSIF NOT v_poster AND v_job.helper_dayof_confirmed_at IS NOT NULL THEN
    RETURN v_job.helper_dayof_confirmed_at;
  END IF;

  -- The window the confirm card shows (supabase/functions/_shared/confirmDeadline.ts confirmOpensMs, and
  -- posterConfirmClosesMs / helprConfirmClosed in src/lib/jobDate.ts), in the job's zone.
  v_opens := ((v_job.date_needed - 1)::timestamp) AT TIME ZONE 'America/Chicago';
  IF v_poster AND v_job.start_time IS NOT NULL THEN
    v_closes := (v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago';
  ELSE
    v_closes := ((v_job.date_needed + 1)::timestamp) AT TIME ZONE 'America/Chicago';
  END IF;
  IF v_now < v_opens THEN
    RAISE EXCEPTION 'confirm_not_open' USING ERRCODE = 'P0001',
      HINT = 'You can confirm starting at midnight the day before.';
  END IF;
  IF v_now >= v_closes THEN
    RAISE EXCEPTION 'confirm_closed' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.confirm_rpc', '1', true);
  IF v_poster THEN
    UPDATE public.jobs SET poster_confirmed_at = v_now WHERE id = p_job_id;
  ELSE
    UPDATE public.jobs SET helper_dayof_confirmed_at = v_now WHERE id = p_job_id;
  END IF;
  PERFORM set_config('app.confirm_rpc', '', true);

  -- The other side's "confirmed" notice, in the same transaction as the stamp (JOB-238 review). The app used to send
  -- it with a second request after this RPC returned (create-notification 'job_confirmed'), so a closed app or a
  -- dropped connection in between stamped the confirm and told nobody. Only a real stamp gets here: the already-
  -- confirmed return above sends nothing. The words, type and link are exactly that template's
  -- (supabase/functions/_shared/notification-templates.ts job_confirmed), so the Spanish shapes in
  -- _shared/noticeEs.ts still match and an older app build's second call is dropped by
  -- suppress_exact_duplicate_notification (same user, type, title, message, link within 10 minutes). The sender's
  -- name is the first word of their profile name, as create-notification reads it.
  v_recipient := CASE WHEN v_poster THEN v_job.helper_id ELSE v_job.customer_id END;
  IF v_recipient IS NOT NULL THEN
    SELECT NULLIF((regexp_match(COALESCE(p.full_name, ''), '\S+'))[1], '')
      INTO v_who
      FROM public.profiles p
     WHERE p.user_id = v_uid;
    v_who := COALESCE(v_who, CASE WHEN v_poster THEN 'The person who posted this job' ELSE 'Your Helpr' END);
    v_day := CASE WHEN v_job.date_needed IS NULL THEN '' ELSE to_char(v_job.date_needed, 'Dy, Mon FMDD') END;
    v_job_title := COALESCE(NULLIF(btrim(v_job.title), ''), 'your job');
    v_link := '/jobs/' || p_job_id::text;
    IF (CASE WHEN v_poster THEN v_job.helper_dayof_confirmed_at ELSE v_job.poster_confirmed_at END) IS NOT NULL THEN
      v_title := 'You''re both confirmed';
      v_message := 'You''re both confirmed for "' || v_job_title || '"'
        || CASE WHEN v_day <> '' THEN ' on ' || v_day ELSE '' END || '.';
    ELSE
      v_title := v_who || ' confirmed the job';
      v_message := v_who || ' confirmed "' || v_job_title || '". Next: confirm your side'
        || CASE WHEN v_day <> '' THEN ' before ' || v_day ELSE '' END || '.';
    END IF;
    -- A BEFORE INSERT trigger may drop the row (a seed subject never notifies a real member, an exact duplicate):
    -- then there is no id and no email, as create-notification skips the email when its insert lands nothing.
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_recipient, v_title, v_message, 'info', v_link, p_job_id)
    RETURNING id INTO v_notice_id;
    IF v_notice_id IS NOT NULL THEN
      -- The email create-notification chained (send-notification-email, type 'info'), queued through pg_net by
      -- the shared helper, which never rolls back the stamp when the email cannot be queued.
      PERFORM public.send_notice_email(v_recipient, v_title, v_message, 'info', v_link, p_job_id);
    END IF;
  END IF;

  RETURN v_now;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_job_still_on(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_job_still_on(uuid) TO authenticated;
