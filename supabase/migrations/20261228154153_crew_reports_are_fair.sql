-- JWO-23, second half (review of 8858d68e05: F1, F3, F4): the poster can report ONE crew member's part (20261228095932).
-- That report has to be fair to the member, to the rest of the crew, and someone has to be able to settle it.
--
-- WHAT WAS WRONG
--   F1  Nobody could settle it: the admin screen had no way to decide a crew, and rpc_decide_crew_dispute, which no screen
--       called, paid everyone it was not told about, a member who never came included. While it was open, nobody else on
--       the crew could check in or mark their part done.
--   F3  A report taken back kept the crew from being approved and paid on their own days: jobs.disputed_at says "there was
--       a report once" and is never cleared, and three places read it as "there is one".
--   F4  The whole crew could read "Poor quality work: About Eli R.: ...", and what Eli wrote back was saved nowhere.
--
-- NOW
--   1. crew_dispute_sides: the poster's words about one member, and what each member wrote back. Read by that member, the
--      poster and the admins. Written only by the functions below.
--   2. The report itself says only that one person's part has a problem. The name and the words go to 1.
--   3. rpc_answer_dispute takes a crew member's side too.
--   4. rpc_decide_crew_dispute takes BOTH lists, who is paid and whose share goes back, and refuses a decision that leaves
--      a member out or names one twice. No fee changes: a share is still the one frozen at the hire, and the payout run
--      still moves the money, 24 hours later.
--   5. While a report is open the rest of the crew still sets out, checks in and marks their parts done. Nothing is
--      approved or paid until it is settled, and the poster's notice says so.
--   6. A report taken back leaves the crew as if it was never made: a finished crew is marked finished, and early approval
--      and early pay read an open report, not an old one (the condition process-scheduled-payouts already used).
--   7. "... finished their part" names the button as it reads on the job: Confirm work.
--
-- REPLAY-SAFE: IF NOT EXISTS, CREATE OR REPLACE, and rewrites that find their own text on a replay.
-- Proof: src/test/pglite/crewReportsAreFair.pglite.mjs. Guard: src/test/crewReportsAreFair.test.ts.

-- ── 1. WHO SAID WHAT ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.crew_dispute_sides (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id   uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  job_id       uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  -- The member. NULL once they delete their account: the case keeps the words, with nobody's name on them.
  helper_id    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- The poster's words, on the member the report is about. NULL on everyone else's row.
  report_words text CHECK (char_length(report_words) <= 2000),
  answer       text CHECK (char_length(answer) <= 1000),
  answered_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dispute_id, helper_id)
);
CREATE INDEX IF NOT EXISTS crew_dispute_sides_job_idx ON public.crew_dispute_sides (job_id);
CREATE INDEX IF NOT EXISTS crew_dispute_sides_helper_idx ON public.crew_dispute_sides (helper_id);

ALTER TABLE public.crew_dispute_sides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crew_dispute_sides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crew_dispute_sides TO authenticated;
GRANT ALL ON public.crew_dispute_sides TO service_role;

DROP POLICY IF EXISTS "crew dispute sides: the member, the poster, admins" ON public.crew_dispute_sides;
CREATE POLICY "crew dispute sides: the member, the poster, admins" ON public.crew_dispute_sides
  FOR SELECT TO authenticated
  USING (
    helper_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.jobs j
                WHERE j.id = crew_dispute_sides.job_id
                  AND j.customer_id = (SELECT auth.uid()))
    OR public.has_role((SELECT auth.uid()), 'admin'::app_role)
  );

DROP TRIGGER IF EXISTS trg_ban_gate_crew_dispute_sides_insert ON public.crew_dispute_sides;
CREATE TRIGGER trg_ban_gate_crew_dispute_sides_insert BEFORE INSERT ON public.crew_dispute_sides
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();
DROP TRIGGER IF EXISTS trg_ban_gate_crew_dispute_sides_update ON public.crew_dispute_sides;
CREATE TRIGGER trg_ban_gate_crew_dispute_sides_update BEFORE UPDATE ON public.crew_dispute_sides
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();

COMMENT ON TABLE public.crew_dispute_sides IS
  'One row per crew member with a part in a dispute (20261228154153): the poster''s words about them, and their own. Read by that member, the poster and admins.';

-- ── 2. THE REPORT NAMES NOBODY TO THE REST OF THE CREW ──────────────────────
CREATE OR REPLACE FUNCTION public.rpc_report_crew_member_problem(
  _job_id uuid, _member_id uuid, _reason text, _evidence_urls text[] DEFAULT '{}'::text[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_slot record;
  v_reason text := btrim(COALESCE(_reason, ''));
  v_dispute uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- Lock order jobs -> roster slot -> disputes, as rpc_poster_approve_member and approve_early_crew_members: whichever
  -- of the report and the approval comes first, the other reads it.
  SELECT j.id, j.customer_id, j.is_group_job, j.status::text AS status
    INTO v_job
    FROM public.jobs j
   WHERE j.id = _job_id
   FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF v_job.is_group_job IS NOT TRUE THEN
    RAISE EXCEPTION 'not_a_crew_job'
      USING HINT = 'This job has one Helpr: report the job itself.';
  END IF;
  -- A report already open holds the whole crew's pay. A second one would only add photos to it and drop these words.
  IF v_job.status = 'disputed' OR EXISTS (
    SELECT 1 FROM public.disputes d WHERE d.job_id = _job_id AND d.status = 'open') THEN
    RAISE EXCEPTION 'dispute_already_open'
      USING HINT = 'A problem is already reported on this job, and the crew''s payment is on hold.';
  END IF;
  IF v_job.status <> 'in_progress' THEN
    RAISE EXCEPTION 'job_not_active'
      USING HINT = 'You can report a crew member''s work while the job is under way.';
  END IF;

  SELECT g.id, g.status, g.helper_confirmed_at, g.poster_confirmed_completion_at
    INTO v_slot
    FROM public.group_job_helpers g
   WHERE g.job_id = _job_id AND g.helper_id = _member_id
   FOR UPDATE;
  IF v_slot.id IS NULL OR v_slot.status IS DISTINCT FROM 'accepted' OR v_slot.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = '42501';
  END IF;
  IF v_slot.poster_confirmed_completion_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_approved'
      USING HINT = 'This crew member''s work is already confirmed.';
  END IF;

  -- open_dispute_as' own floor, on the poster's words alone: the line below must not make an empty report pass.
  IF v_reason = '' OR right(v_reason, 1) = ':' OR length(v_reason) < 15 THEN
    RAISE EXCEPTION 'dispute_needs_description'
      USING HINT = 'Describe what happened. Our team decides this from your words.';
  END IF;

  -- CHANGED 20261228154153 (F4): every crew member reads the dispute, so it names nobody. The app words this line in the
  -- reader's language (CREW_REPORT_REASON in src/components/job-card/crewSidesData.ts: keep the two the same).
  v_dispute := public.rpc_open_dispute(
    _job_id, 'A problem was reported with one person''s part of this job.', COALESCE(_evidence_urls, '{}'::text[]));
  INSERT INTO public.crew_dispute_sides (dispute_id, job_id, helper_id, report_words)
  VALUES (v_dispute, _job_id, _member_id, left(v_reason, 2000))
  ON CONFLICT (dispute_id, helper_id) DO UPDATE SET report_words = EXCLUDED.report_words;
  RETURN v_dispute;
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_report_crew_member_problem(uuid, uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_report_crew_member_problem(uuid, uuid, text, text[]) TO authenticated, service_role;

-- ── 4. A DECISION SAYS WHAT HAPPENS TO EVERY MEMBER ─────────────────────────
-- Restated from 20261101044659. New: _pay_helper_ids, and the check marked F1. The three-argument one paid whoever it was
-- not told about, so it goes: a call without the second list is refused in words.
DROP FUNCTION IF EXISTS public.rpc_decide_crew_dispute(uuid, text, uuid[]);
CREATE OR REPLACE FUNCTION public.rpc_decide_crew_dispute(
  _dispute_id uuid, _decision_text text, _refund_helper_ids uuid[], _pay_helper_ids uuid[] DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  _uid uuid := (SELECT auth.uid());
  _job_id uuid;
  _job record;
  _existing_status text;
  -- Deduplicated: a member named twice is still one member (the poster's
  -- notice counts them).
  _refund uuid[] := COALESCE((SELECT array_agg(DISTINCT r) FROM unnest(_refund_helper_ids) AS r), '{}'::uuid[]);
  _pay uuid[] := COALESCE((SELECT array_agg(DISTINCT p) FROM unnest(_pay_helper_ids) AS p), '{}'::uuid[]);
  _members integer;
  _pay_cents bigint;
  _refund_cents bigint;
  _budget_cents bigint;
  _m record;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT public.has_role(_uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  IF _decision_text IS NULL OR length(btrim(_decision_text)) = 0 THEN
    RAISE EXCEPTION 'decision_text required';
  END IF;

  SELECT job_id INTO _job_id FROM public.disputes WHERE id = _dispute_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dispute not found';
  END IF;

  -- Lock order jobs -> disputes, as every dispute RPC.
  SELECT id, customer_id, title, is_group_job, status::text AS status, payment_status, budget
    INTO _job
    FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job not found';
  END IF;

  SELECT status INTO _existing_status FROM public.disputes WHERE id = _dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dispute not found';
  END IF;
  IF _existing_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'dispute already %', COALESCE(_existing_status, 'gone');
  END IF;

  IF _job.is_group_job IS NOT TRUE THEN
    RAISE EXCEPTION 'not_a_crew_job'
      USING HINT = 'Decide a single-Helpr dispute with rpc_decide_dispute.';
  END IF;

  -- An admin who is the poster or on the crew does not rule on it.
  IF _uid IS NOT DISTINCT FROM _job.customer_id OR EXISTS (
       SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_id = _uid) THEN
    RAISE EXCEPTION 'admin_is_party'
      USING HINT = 'You are a party to this job, so another admin has to decide its dispute.';
  END IF;

  -- Not while a settlement holds (or a dead holder stamped) the escrow.
  IF EXISTS (
    SELECT 1 FROM public.dispute_settlement_claims c
     WHERE c.job_id = _job_id
       AND (c.claimed_at >= now() - public.dispute_settlement_claim_ttl()
            OR c.money_step_at IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'dispute_settlement_in_progress'
      USING HINT = 'This dispute''s payment is being settled right now, so it can''t be decided. Refresh in a few minutes.';
  END IF;

  IF _job.status IS DISTINCT FROM 'disputed' THEN
    RAISE EXCEPTION 'dispute_job_not_disputed';
  END IF;
  -- The escrow must still be held.
  IF COALESCE(_job.payment_status, '') NOT IN ('escrow', 'payout_pending') THEN
    RAISE EXCEPTION 'crew_dispute_escrow_not_held'
      USING HINT = 'This job''s escrow is no longer held, so there is nothing to decide.';
  END IF;

  -- JOBS-3 (a): a member the poster approved, or one whose pay has left
  -- (a live transfer), cannot be named in this per-member refund set. (An
  -- admin's separate Full refund can still refund a confirmed member who is
  -- not paid yet; that is the admin's call.) Checked before anything else
  -- about the refund set, so the admin hears why.
  IF EXISTS (
    SELECT 1 FROM unnest(_refund) AS r(id)
      JOIN public.group_job_helpers g ON g.job_id = _job_id AND g.helper_id = r.id
     WHERE g.poster_confirmed_completion_at IS NOT NULL
  ) OR EXISTS (
    SELECT 1 FROM unnest(_refund) AS r(id)
      JOIN public.payout_transfers t ON t.job_id = _job_id AND t.helper_id = r.id
     WHERE t.status IN ('pending', 'paid', 'reversed')
  ) THEN
    RAISE EXCEPTION 'crew_dispute_member_already_paid'
      USING HINT = 'A Helpr whose work was already confirmed is paid (or being paid); their share cannot be refunded.';
  END IF;

  -- JOBS-3 (b): money that moved refuses the decision, EXCEPT an early
  -- transfer to a member the poster approved who is still on the roster
  -- (crew_members_due_early_payout). Any refund still refuses.
  IF EXISTS (SELECT 1 FROM public.payout_transfers t
              WHERE t.job_id = _job_id AND t.status IN ('pending', 'paid', 'reversed')
                AND NOT EXISTS (
                  SELECT 1 FROM public.group_job_helpers g
                   WHERE g.job_id = _job_id AND g.helper_id = t.helper_id
                     AND g.poster_confirmed_completion_at IS NOT NULL))
     OR EXISTS (SELECT 1 FROM public.payment_refunds r WHERE r.job_id = _job_id) THEN
    RAISE EXCEPTION 'crew_dispute_money_moved'
      USING HINT = 'Money has already moved on this job; reconcile it by hand.';
  END IF;

  SELECT count(*) INTO _members
    FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_id IS NOT NULL;
  IF _members = 0 THEN
    RAISE EXCEPTION 'crew_dispute_no_members'
      USING HINT = 'Nobody is on this crew: use Full refund.';
  END IF;
  -- Every outcome is priced on the member's share FROZEN at hire (Q407). A
  -- member hired before the shares existed has none, and nothing here may
  -- re-derive one.
  IF EXISTS (SELECT 1 FROM public.group_job_helpers g
              WHERE g.job_id = _job_id AND g.helper_id IS NOT NULL
                AND (g.share_cents IS NULL OR g.slot_no IS NULL)) THEN
    RAISE EXCEPTION 'crew_share_not_frozen'
      USING HINT = 'A member of this crew has no frozen share: use Full refund, or settle it by hand.';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(_refund || _pay) AS r(id)
              WHERE r.id IS NULL OR NOT EXISTS (
                SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_id = r.id)) THEN
    RAISE EXCEPTION 'crew_dispute_unknown_member'
      USING HINT = 'Every member named must be on this crew.';
  END IF;
  -- ADDED 20261228154153 (F1): the admin says what happens to every member. One nobody mentioned was paid.
  IF _pay && _refund OR EXISTS (
    SELECT 1 FROM public.group_job_helpers g
     WHERE g.job_id = _job_id AND g.helper_id IS NOT NULL
       AND NOT (g.helper_id = ANY (_refund || _pay))) THEN
    RAISE EXCEPTION 'crew_decision_member_left_out'
      USING HINT = 'Choose pay or refund for every Helpr on this crew, one or the other.';
  END IF;
  IF cardinality(_pay) = 0 THEN
    RAISE EXCEPTION 'crew_dispute_all_refunded'
      USING HINT = 'Refunding every member is a full refund: use the Full refund action.';
  END IF;

  INSERT INTO public.crew_dispute_member_outcomes
    (dispute_id, job_id, helper_id, slot_no, share_cents, member_outcome, decided_by)
  SELECT _dispute_id, _job_id, g.helper_id, g.slot_no, g.share_cents,
         CASE WHEN g.helper_id = ANY (_refund) THEN 'refund' ELSE 'pay' END, _uid
    FROM public.group_job_helpers g
   WHERE g.job_id = _job_id AND g.helper_id IS NOT NULL;

  SELECT COALESCE(sum(share_cents) FILTER (WHERE member_outcome = 'pay'), 0),
         COALESCE(sum(share_cents) FILTER (WHERE member_outcome = 'refund'), 0)
    INTO _pay_cents, _refund_cents
    FROM public.crew_dispute_member_outcomes WHERE dispute_id = _dispute_id;
  _budget_cents := GREATEST(round(COALESCE(_job.budget, 0) * 100)::bigint, 1);

  UPDATE public.disputes
     SET status = 'decided',
         decided_at = now(),
         decided_by = _uid,
         decision_text = _decision_text,
         -- Fractions of the budget, for every reader of payout_split; the
         -- per-member truth is crew_dispute_member_outcomes.
         payout_split = jsonb_build_object(
           'poster', round((_budget_cents - _pay_cents)::numeric / _budget_cents, 6),
           'helper', round(_pay_cents::numeric / _budget_cents, 6),
           'crew', true,
           'pay_cents', _pay_cents,
           'refund_share_cents', _refund_cents),
         -- Settled by process-scheduled-payouts' crew fan-out, which pays each
         -- 'pay' member their frozen share, refunds the rest to the poster and
         -- only then stamps 'executed' (mark_crew_dispute_executed).
         execution_status = 'crew_fanout'
   WHERE id = _dispute_id;

  -- Completed and queued for the fan-out after the same 24h hold the dispute
  -- sweep uses (a chargeback buffer, and the window in which an admin may
  -- still supersede this decision).
  UPDATE public.jobs
     SET status = 'completed'::public.job_status,
         payment_status = 'payout_pending',
         payout_scheduled_at = now() + interval '24 hours',
         dispute_status = 'resolved',
         dispute_resolved_at = now()
   WHERE id = _job_id;

  IF _job.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, type, title, message, link, job_id)
    VALUES (
      _job.customer_id, 'info', 'Dispute decided',
      'A decision has been made on "' || COALESCE(_job.title, 'your job') || '": ' || _decision_text ||
        CASE WHEN _refund_cents > 0
             THEN ' The share of ' || cardinality(_refund)::text ||
                  CASE WHEN cardinality(_refund) = 1 THEN ' Helpr' ELSE ' Helprs' END ||
                  ' will be returned to you.'
             ELSE '' END ||
        ' The payment is still being processed; the job shows as settled once it has moved.',
      '/posts?job=' || _job_id::text, _job_id);
  END IF;
  FOR _m IN SELECT helper_id, member_outcome FROM public.crew_dispute_member_outcomes WHERE dispute_id = _dispute_id LOOP
    INSERT INTO public.notifications (user_id, type, title, message, link, job_id)
    VALUES (
      _m.helper_id, 'info', 'Dispute decided',
      'A decision has been made on "' || COALESCE(_job.title, 'a job you worked') || '": ' || _decision_text ||
        CASE WHEN _m.member_outcome = 'pay'
             THEN ' Your share will be paid out.'
             ELSE ' Your share goes back to the person who posted the job.' END ||
        ' The payment is still being processed; the job shows as settled once it has moved.',
      '/jobs?job=' || _job_id::text, _job_id);
  END LOOP;

  -- The decision is not wrapped: a crew money decision with no audit row is
  -- worse than a refused one.
  INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
  VALUES (_uid, 'decide_crew_dispute', _dispute_id, 'dispute',
    jsonb_build_object('job_id', _job_id, 'pay_cents', _pay_cents, 'refund_share_cents', _refund_cents,
                       'refund_helper_ids', to_jsonb(_refund), 'pay_helper_ids', to_jsonb(_pay),
                       'decision_preview', left(_decision_text, 200)));

  RETURN jsonb_build_object('pay_cents', _pay_cents, 'refund_share_cents', _refund_cents);
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_decide_crew_dispute(uuid, text, uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_decide_crew_dispute(uuid, text, uuid[], uuid[]) TO authenticated, service_role;

-- ── 6. A REPORT TAKEN BACK LEAVES A FINISHED CREW FINISHED ──────────────────
-- Parts marked done while the report was open did not finish the job (section 5 holds that back). Once it is taken back,
-- rpc_withdraw_dispute asks this: rpc_group_member_mark_done's own roll-up, with nobody's Done to start it. The approval
-- clock starts here, so the poster gets the whole 24 hours.
CREATE OR REPLACE FUNCTION public.crew_finish_after_hold(_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_job record;
  v_remaining integer;
  v_filled integer;
  v_done integer;
  v_gone uuid[];
  v_now timestamptz := now();
BEGIN
  SELECT j.id, j.title, j.customer_id, COALESCE(j.helpers_needed, 1) AS needed INTO v_job
    FROM public.jobs j
   WHERE j.id = _job_id AND j.is_group_job IS TRUE AND j.helper_completed_at IS NULL
     AND j.status::text IN ('accepted', 'in_progress', 'revision_requested')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  -- No slot lock: rpc_group_member_mark_done takes slot then job, so locking slots here could deadlock with it. A member
  -- whose Done is waiting on this job's row counts as unfinished here, and finishes the crew itself right after.
  SELECT count(*) FILTER (WHERE g.helper_completed_at IS NULL AND g.helper_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE g.helper_confirmed_at IS NOT NULL OR g.helper_completed_at IS NOT NULL),
         count(*) FILTER (WHERE g.helper_completed_at IS NOT NULL)
    INTO v_remaining, v_filled, v_done
    FROM public.group_job_helpers g
   WHERE g.job_id = _job_id;
  IF v_remaining > 0 OR v_done = 0
     OR NOT (v_filled >= v_job.needed OR public.crew_completes_when_hired_done()) THEN
    RETURN false;
  END IF;

  WITH gone AS (
    DELETE FROM public.group_job_helpers
     WHERE job_id = _job_id
       AND helper_confirmed_at IS NULL
       AND helper_completed_at IS NULL
    RETURNING helper_id
  )
  SELECT array_agg(helper_id) INTO v_gone FROM gone;
  -- Counted again after the DELETE, as the roll-up does: someone who took their spot meanwhile is still to work.
  IF EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_completed_at IS NULL) THEN
    RAISE EXCEPTION 'crew_changed_under_completion' USING ERRCODE = 'LHC01';
  END IF;
  UPDATE public.applications a
     SET status = 'rejected', closed_reason = 'offer_expired'
   WHERE a.job_id = _job_id
     AND a.helper_id = ANY (COALESCE(v_gone, '{}'::uuid[]))
     AND a.status IN ('accepted', 'rejected')
     AND a.closed_reason IS NULL;
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  SELECT m, 'Your offer closed',
         'The rest of the crew finished "' || COALESCE(v_job.title, 'the job')
           || '" before you confirmed your spot, so the offer closed. No strike.',
         'expired', '/jobs?job=' || _job_id::text, _job_id
    FROM unnest(COALESCE(v_gone, '{}'::uuid[])) AS m
   WHERE m IS NOT NULL;

  PERFORM set_config('app.group_rollup_rpc', '1', true);
  UPDATE public.jobs
     SET helper_completed_at = v_now
   WHERE id = _job_id
     AND helper_completed_at IS NULL
     AND status IN ('accepted', 'in_progress', 'revision_requested');
  PERFORM set_config('app.group_rollup_rpc', '0', true);

  IF v_job.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      'Your crew finished',
      'Your crew finished "' || COALESCE(v_job.title, 'your job') || '". Next: check the work and approve by '
        || to_char((v_now + interval '24 hours') AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM')
        || '. If you don''t, our team reviews it and tells you what happens next.',
      'work_status', '/posts?job=' || _job_id::text, _job_id);
  END IF;
  RETURN true;
EXCEPTION WHEN SQLSTATE 'LHC01' THEN
  -- Everything above is undone with this block; the crew finishes on that member's Done.
  RETURN false;
END;
$function$;
REVOKE ALL ON FUNCTION public.crew_finish_after_hold(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crew_finish_after_hold(uuid) TO service_role;

-- ── 3, 5, 6, 7. THE REST, CHANGED IN PLACE ──────────────────────────────────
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
      -- 3. A crew member's own side.
      (10, 'rpc_answer_dispute',
           $p$  _answer text := btrim\(COALESCE\(_text, ''\)\);$p$,
           $q$  _answer text := btrim(COALESCE(_text, ''));
  _member boolean; -- ADDED 20261228154153 (F4)
  _title text;
  _name text;
  _again boolean;$q$, ''),
      (11, 'rpc_answer_dispute',
           $p$  IF _uid IS DISTINCT FROM _customer THEN
    RAISE EXCEPTION 'not authorized for this job' USING ERRCODE = '42501';$p$,
           $q$  -- CHANGED 20261228154153 (F4): a crew has no one Helpr, so jobs.dispute_helper_response is nobody's to write. A hired
  -- member's words go on their own row, read by them, the poster and our team.
  _member := _uid IS DISTINCT FROM _customer AND EXISTS (
    SELECT 1 FROM public.jobs j JOIN public.group_job_helpers g ON g.job_id = j.id
     WHERE j.id = _job_id AND j.is_group_job IS TRUE AND g.helper_id = _uid AND g.helper_confirmed_at IS NOT NULL);
  IF _uid IS DISTINCT FROM _customer AND NOT _member THEN
    RAISE EXCEPTION 'not authorized for this job' USING ERRCODE = '42501';$q$, ''),
      (12, 'rpc_answer_dispute',
           $p$  UPDATE public\.disputes
     SET poster_answer = _answer, poster_answered_at = now\(\)$p$,
           $q$  IF _member THEN
    _again := EXISTS (SELECT 1 FROM public.crew_dispute_sides s WHERE s.dispute_id = _d.id AND s.helper_id = _uid AND s.answer IS NOT NULL);
    INSERT INTO public.crew_dispute_sides (dispute_id, job_id, helper_id, answer, answered_at)
    VALUES (_d.id, _job_id, _uid, _answer, now())
    ON CONFLICT (dispute_id, helper_id) DO UPDATE SET answer = EXCLUDED.answer, answered_at = EXCLUDED.answered_at;
    -- The poster hears it once, in the words a one-Helpr dispute uses (notification-templates.ts dispute_response).
    IF NOT _again AND _customer IS NOT NULL THEN
      SELECT j.title INTO _title FROM public.jobs j WHERE j.id = _job_id;
      SELECT public.member_display_name(p.full_name, 'A crew member') INTO _name FROM public.profiles p WHERE p.user_id = _uid;
      _name := COALESCE(_name, 'A crew member');
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (_customer, _name || ' added their side of the dispute',
              _name || ' added their side of the dispute on "' || COALESCE(_title, 'your job') || '". Next: our team decides; nothing for you to do.',
              'info', '/posts?job=' || _job_id::text, _job_id);
    END IF;
    RETURN _answer;
  END IF;

  UPDATE public.disputes
     SET poster_answer = _answer, poster_answered_at = now()$q$, ''),

      -- 5. The rest of the crew carries on while a report is open.
      (20, 'enforce_group_member_completion_gates',
           $p$  IF v_job\.status::text NOT IN \('accepted', 'in_progress', 'revision_requested'\) THEN$p$,
           $q$  -- CHANGED 20261228154153 (F1): 'disputed' too: a report on one part does not stop the others' work.
  IF v_job.status::text NOT IN ('accepted', 'in_progress', 'revision_requested', 'disputed') THEN$q$, ''),
      (21, 'rpc_group_member_on_the_way',
           $p$  IF v_status NOT IN \('accepted', 'in_progress'\) THEN$p$,
           $q$  IF v_status NOT IN ('accepted', 'in_progress', 'disputed') THEN -- CHANGED 20261228154153 (F1)$q$, ''),
      (22, 'rpc_group_member_mark_arrival',
           $p$  IF v_job\.status NOT IN \('accepted', 'in_progress'\) THEN$p$,
           $q$  IF v_job.status NOT IN ('accepted', 'in_progress', 'disputed') THEN -- CHANGED 20261228154153 (F1)$q$, ''),
      (23, 'rpc_poster_confirm_member_arrival',
           $p$  IF v_status NOT IN \('accepted', 'in_progress', 'revision_requested'\) THEN$p$,
           $q$  IF v_status NOT IN ('accepted', 'in_progress', 'revision_requested', 'disputed') THEN -- CHANGED 20261228154153 (F1)$q$, ''),
      (24, 'rpc_group_member_mark_done',
           $p$  v_name text;
BEGIN$p$,
           $q$  v_name text;
  v_held boolean; -- ADDED 20261228154153 (F1)
BEGIN$q$, ''),
      (25, 'rpc_group_member_mark_done',
           $p$  SELECT COALESCE\(j\.helpers_needed, 1\) INTO v_needed FROM public\.jobs j WHERE j\.id = _job_id;$p$,
           $q$  -- CHANGED 20261228154153 (F1): a part finished while a report is open stands, but the crew does not finish: our team
  -- decides first, or the report is taken back (crew_finish_after_hold).
  SELECT COALESCE(j.helpers_needed, 1), j.status::text = 'disputed' INTO v_needed, v_held FROM public.jobs j WHERE j.id = _job_id;$q$, ''),
      (26, 'rpc_group_member_mark_done',
           $p$  IF v_remaining = 0
     AND \(v_filled >= v_needed$p$,
           $q$  IF v_remaining = 0
     AND NOT v_held
     AND (v_filled >= v_needed$q$, ''),
      -- 7. The button as it reads (GroupJobHelpers), and nothing to tap while the pay is held.
      (27, 'rpc_group_member_mark_done',
           $p$COALESCE\(v_job\.title, 'your job'\) \|\| '"\. Next: confirm their work'
          \|\| CASE WHEN v_row\.share_cents IS NOT NULL$p$,
           $q$COALESCE(v_job.title, 'your job') || '". '
          || CASE WHEN v_held THEN 'The crew''s pay stays on hold until our team decides the dispute.' ELSE 'Next: tap Confirm work' END
          || CASE WHEN v_held THEN ''
                  WHEN v_row.share_cents IS NOT NULL$q$, ''),

      -- 6. An old report is not an open one.
      (30, 'approve_early_crew_members',
           $p$         AND j\.disputed_at IS NULL
         FOR UPDATE SKIP LOCKED;$p$,
           $q$         -- CHANGED 20261228154153 (F3): a report taken back or settled no longer holds the crew; an open one is refused
         -- just below. The same test as process-scheduled-payouts.
         AND (j.disputed_at IS NULL OR j.dispute_status IN ('resolved', 'auto_resolved'))
         FOR UPDATE SKIP LOCKED;$q$, ''),
      (31, 'crew_members_due_early_payout',
           $p$           AND j\.disputed_at IS NULL
$p$,
           $q$           AND (j.disputed_at IS NULL OR j.dispute_status IN ('resolved', 'auto_resolved')) -- CHANGED 20261228154153 (F3)
$q$, ''),
      (32, 'rpc_withdraw_dispute',
           $p$  PERFORM set_config\('app\.dispute_withdraw_rpc', '0', true\);$p$,
           $q$  PERFORM set_config('app.dispute_withdraw_rpc', '0', true);

  -- ADDED 20261228154153 (F1, F3): parts marked done meanwhile finish the crew now.
  PERFORM public.crew_finish_after_hold(_job_id);$q$, ''),

      -- Download My Data.
      (40, 'export_my_data',
           $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('crew_dispute_member_outcomes',$p$,
           $q$v_out := v_out || v_t; v_t := jsonb_build_object('crew_dispute_sides', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at), '[]'::jsonb) FROM public.crew_dispute_sides t
      WHERE t.helper_id = v_uid OR t.job_id IN (SELECT j.id FROM public.jobs j WHERE j.customer_id = v_uid)));
  v_out := v_out || v_t; v_t := jsonb_build_object('crew_dispute_member_outcomes',$q$, '')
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
      RAISE WARNING 'crew reports %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'crew reports %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
