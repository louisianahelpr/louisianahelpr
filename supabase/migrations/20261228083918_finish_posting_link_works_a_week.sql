-- JPO-20 (audit 2026-12-27): the "Finish posting your job" email stopped working about a day after it was sent.
--
-- The link opens the unpaid job itself, and this sweep deletes a never-paid job 24 hours after its last change (owner
-- 2026-11-11), whether or not its poster had just been emailed. Now a job whose poster was sent that notice
-- (job_checkout_nudges) is kept for 7 days from the notice, the same 7 days a draft is kept; every other unpaid job
-- still goes after 24 hours. Nothing else about the sweep changes: base text 20261111160809, the only definition.
--
-- Replay-safe: CREATE OR REPLACE, grants restated. Proof: src/test/pglite/sweepUnpaidJobDrafts.pglite.mjs.

CREATE OR REPLACE FUNCTION public.sweep_unpaid_job_drafts(p_now timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  v_id uuid;
  v_deleted integer := 0;
  v_skipped integer := 0;
BEGIN
  FOR v_id IN
    SELECT j.id
      FROM public.jobs j
     WHERE j.payment_status IN ('unpaid', 'abandoned', 'failed')
       AND j.stripe_payment_intent_id IS NULL
       AND (j.stripe_session_id IS NULL OR j.payment_status = 'abandoned')
       AND j.updated_at < v_now - interval '24 hours'
       AND j.created_at < v_now - interval '24 hours'
       AND j.helper_id IS NULL
       AND j.offered_to_helper_id IS NULL
       AND j.parent_job_id IS NULL
       AND j.is_recurring IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.jobs c WHERE c.parent_job_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM public.job_card_holds h WHERE h.job_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM public.gift_cards g WHERE g.job_id = j.id)
       -- JPO-20: "Finish posting your job" was sent for it: the link opens this row for a week.
       AND NOT EXISTS (SELECT 1 FROM public.job_checkout_nudges n
                        WHERE n.job_id = j.id AND n.created_at > v_now - interval '7 days')
     ORDER BY j.created_at
     LIMIT 500
  LOOP
    BEGIN
      -- Re-check at delete time: a payment or a new checkout that landed since the SELECT keeps the row.
      DELETE FROM public.jobs j
       WHERE j.id = v_id
         AND j.payment_status IN ('unpaid', 'abandoned', 'failed')
         AND j.stripe_payment_intent_id IS NULL
         AND (j.stripe_session_id IS NULL OR j.payment_status = 'abandoned')
         AND NOT EXISTS (SELECT 1 FROM public.job_checkout_nudges n
                          WHERE n.job_id = j.id AND n.created_at > v_now - interval '7 days');
      IF FOUND THEN v_deleted := v_deleted + 1; END IF;
    EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
      v_skipped := v_skipped + 1;
    END;
  END LOOP;
  RETURN jsonb_build_object('deleted', v_deleted, 'skipped', v_skipped);
END
$fn$;

COMMENT ON FUNCTION public.sweep_unpaid_job_drafts(timestamptz) IS
  'F300 (owner 2026-11-11): deletes never-paid jobs (unpaid/abandoned/failed, no payment intent, no live checkout session, no gift card, nobody hired, not repeating) untouched for 24 hours; one whose poster was sent "Finish posting your job" is kept 7 days from that notice (JPO-20). Cron unpaid-job-draft-sweep, hourly at :38.';

REVOKE ALL ON FUNCTION public.sweep_unpaid_job_drafts(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_unpaid_job_drafts(timestamptz) TO service_role;

-- Review F6: a kept post can be paid for on day 3, and this daily notice read only jobs CREATED in the last 24 hours, so
-- it never counted one. A job whose poster was sent "Finish posting your job" counts from the day its money came (its
-- card hold, or with none its last change). Nothing else changes: base text 20261204004751, the newest definition.
CREATE OR REPLACE FUNCTION public.sweep_daily_job_digest()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  total_sent integer := 0;
BEGIN
  FOR rec IN
    WITH new_jobs AS (
      SELECT j AS job, j.id, j.parish, j.budget, j.created_at, COALESCE(j.is_seed, false) AS is_seed
      FROM public.jobs j
      WHERE j.status = 'open'
        AND (j.created_at > NOW() - INTERVAL '24 hours'
             OR (j.created_at > NOW() - INTERVAL '9 days'
                 AND EXISTS (SELECT 1 FROM public.job_checkout_nudges c WHERE c.job_id = j.id)
                 AND COALESCE((SELECT max(h.created_at) FROM public.job_card_holds h WHERE h.job_id = j.id), j.updated_at)
                     > NOW() - INTERVAL '24 hours'))
        AND j.parish IS NOT NULL
        AND (NOT j.is_seed OR NOT public.seed_jobs_hidden_publicly())
    )
    SELECT
      p.user_id,
      p.parish,
      pc.cnt,
      pc.min_budget,
      pc.max_budget
    FROM public.profiles p
    LEFT JOIN public.notification_preferences np ON np.user_id = p.user_id
    CROSS JOIN LATERAL (
      SELECT
        COUNT(*)        AS cnt,
        MIN(nj.budget)  AS min_budget,
        MAX(nj.budget)  AS max_budget
      FROM new_jobs nj
      WHERE nj.parish = p.parish
        -- Q392: the browse gate (funded, living poster not the recipient, no
        -- live offer, credential tier) and the early-access clock.
        AND public.job_announceable_to(nj.job, p.user_id)
        AND public.early_access_visible_at(p.user_id, nj.created_at) <= now()
        -- Q137: a seed job is news only to a seed account.
        AND (NOT nj.is_seed OR COALESCE(p.is_seed, false))
        -- Q1585: every member is told about every new job one by one now, so
        -- the daily list counts only jobs no per-job alert covered (never
        -- notified, not waiting in either queue, not in the ledger). Without
        -- this a member heard about the same job twice.
        AND NOT EXISTS (
          SELECT 1 FROM public.notifications n
           WHERE n.user_id = p.user_id AND n.job_id = nj.id AND n.type = 'job_match'
        )  -- Q1585 no double notify
        AND NOT EXISTS (
          SELECT 1 FROM public.parish_match_alert_queue q
           WHERE q.user_id = p.user_id AND q.job_id = nj.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.job_match_queue l
           WHERE l.user_id = p.user_id AND l.job_id = nj.id
             AND NOT (l.status = 'dropped' AND COALESCE(l.drop_reason, '') LIKE 'error:%')
        )
    ) pc
    WHERE p.parish IS NOT NULL
      AND pc.cnt > 0
      AND p.email_verified
      AND (p.ban_status IS NULL OR p.ban_status NOT IN ('banned', 'temp_banned', 'permanently_banned'))
      AND (np.user_id IS NULL OR COALESCE(np.job_matches, true) IS TRUE)
      AND EXISTS (
        SELECT 1 FROM public.applications WHERE helper_id = p.user_id
        UNION ALL
        SELECT 1 FROM public.jobs WHERE customer_id = p.user_id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = p.user_id
          AND n.title LIKE 'New jobs in%'
          AND n.created_at > NOW() - INTERVAL '23 hours'
      )
  LOOP
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, message, link, read)
      VALUES (
        rec.user_id,
        'job_match',
        format('New jobs in %s', rec.parish),
        -- JOB-010: only the count. The posted price is not what a Helpr takes home, and Browse shows the take-home.
        format(
          '%s new %s posted in the last 24 hours.',
          rec.cnt,
          CASE WHEN rec.cnt = 1 THEN 'job' ELSE 'jobs' END
        ),
        -- JOB-011: open Jobs > Browse. A bare '/home' is the Home dashboard (feedLinkTarget forwards only feed params).
        '/jobs?tab=browse',
        false
      );
      total_sent := total_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_daily_job_digest', rec.user_id::text, SQLERRM,
        jsonb_build_object('user_id', rec.user_id, 'parish', rec.parish));
      RAISE NOTICE 'sweep_daily_job_digest: user % failed: %', rec.user_id, SQLERRM;
    END;
  END LOOP;
  RETURN total_sent;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_daily_job_digest', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'sent_before_failure', total_sent));
  RETURN total_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_daily_job_digest() FROM PUBLIC, anon, authenticated;
