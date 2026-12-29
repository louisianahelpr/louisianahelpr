-- What somebody writes about a missed return is for them and our team, never for the person it is about.
--
-- "Didn't come back" and "Can't come back" (20261108214605) keep a note, and the poster's photos, on job_missed_returns and
-- again in job_continue_events.detail. Both sides of the job may read both tables, so a direct call, and Download My Data,
-- handed "The poster pulled a gun on me" to the poster.
--
--   1. missed_return_words: the note and the photos, read by whoever wrote them and by admins. What is there already moves in.
--   2. job_missed_returns and its event keep who reported it and when, which both sides' screens show. The note and photos
--      columns stay, empty: an app version that names them still gets its row.
--   3. report_continue_day_missed writes to the new table. The danger alert (20261228154153) reads the note as before.
--   4. Download My Data: the writer's own words, in a section of their own.
--   5. Slack, for a danger in a changed answer: at most one post in 15 minutes for each person on each job, as her text
--      already is. An answer changed back and forth used to post every time.
--
-- REPLAY-SAFE: IF NOT EXISTS, a move that finds nothing left, and rewrites that find their own text on a replay.
-- Proof: src/test/pglite/missedReturnWordsArePrivate.pglite.mjs. Guard: src/test/missedReturnWordsArePrivate.test.tsx.

-- ── 1. THE WORDS ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.missed_return_words (
  report_id   uuid PRIMARY KEY REFERENCES public.job_missed_returns(id) ON DELETE CASCADE,
  -- The writer. NULL once they delete their account: the case keeps the words, with nobody's name on them.
  reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  note        text CHECK (note IS NULL OR char_length(note) <= 1000),
  photos      text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(photos) <= 5),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS missed_return_words_reported_by ON public.missed_return_words (reported_by);

ALTER TABLE public.missed_return_words ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.missed_return_words FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.missed_return_words TO authenticated;
GRANT ALL ON public.missed_return_words TO service_role;

DROP POLICY IF EXISTS "missed return words: the writer, admins" ON public.missed_return_words;
CREATE POLICY "missed return words: the writer, admins" ON public.missed_return_words
  FOR SELECT TO authenticated
  USING (
    reported_by = (SELECT auth.uid())
    OR public.has_role((SELECT auth.uid()), 'admin'::app_role)
  );

DROP TRIGGER IF EXISTS trg_ban_gate_missed_return_words_insert ON public.missed_return_words;
CREATE TRIGGER trg_ban_gate_missed_return_words_insert BEFORE INSERT ON public.missed_return_words
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();

-- Q807: writes from an unconfirmed email are refused on every public table.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

COMMENT ON TABLE public.missed_return_words IS
  'What was written about a missed return, and its photos (20261229014615). Read by the writer and admins, never by the other side.';

-- ── 2. THE SERVER WRITES THEM THERE ─────────────────────────────────────────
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
      (1, 'report_continue_day_missed',
           $p$          jsonb_build_object\('note', v_note, 'photos', to_jsonb\(v_photos\)\)\);$p$,
           $q$          '{}'::jsonb); -- CHANGED 20261229014615: both sides read this row, so it holds no words$q$, ''),
      (2, 'report_continue_day_missed',
           $p$  INSERT INTO public\.job_missed_returns \(job_id, continue_id, reported_by, reporter_side, note, photos\)
  VALUES \(v_job\.id, v_row\.id, v_uid, v_side, v_note, v_photos\)
  RETURNING id INTO v_report;$p$,
           $q$  INSERT INTO public.job_missed_returns (job_id, continue_id, reported_by, reporter_side)
  VALUES (v_job.id, v_row.id, v_uid, v_side)
  RETURNING id INTO v_report;
  -- ADDED 20261229014615: the words and the photos are for whoever wrote them and our team, never the other side.
  IF v_note IS NOT NULL OR cardinality(v_photos) > 0 THEN
    INSERT INTO public.missed_return_words (report_id, reported_by, note, photos)
    VALUES (v_report, v_uid, v_note, v_photos);
  END IF;$q$, ''),
      (3, 'export_my_data',
           $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('job_missed_returns',$p$,
           $q$v_out := v_out || v_t; v_t := jsonb_build_object('missed_return_words', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at), '[]'::jsonb) FROM public.missed_return_words t
      WHERE t.reported_by = v_uid));
  v_out := v_out || v_t; v_t := jsonb_build_object('job_missed_returns',$q$, ''),
      (4, 'notify_ops_dispute_answer_safety',
           $p$  v_stalled boolean := _where IS NOT DISTINCT FROM 'stalled';$p$,
           $q$  v_stalled boolean := _where IS NOT DISTINCT FROM 'stalled';
  v_slack text; -- ADDED 20261229014615$q$, ''),
      (5, 'notify_ops_dispute_answer_safety',
           $p$      RAISE WARNING 'notify_ops_dispute_answer_safety: vault secrets missing, Slack alert skipped for job %', _job_id;
      RETURN;
    END IF;$p$,
           $q$      RAISE WARNING 'notify_ops_dispute_answer_safety: vault secrets missing, Slack alert skipped for job %', _job_id;
      RETURN;
    END IF;
    -- ADDED 20261229014615: at most one post in 15 minutes for each person on each job. A key of its own, so a text that
    -- was not sent never costs her the post; a post that fails gives the key back, and a limit that can't be read posts.
    BEGIN
      INSERT INTO private.support_text_throttle AS t (conversation_key, last_sent_at)
      VALUES ('safety:slack:' || CASE WHEN v_stalled THEN 'stalled' ELSE 'dispute' END || ':' || _job_id::text || ':answer:' || _uid::text, now())
      ON CONFLICT (conversation_key) DO UPDATE SET last_sent_at = now()
        WHERE t.last_sent_at <= now() - interval '15 minutes'
      RETURNING t.conversation_key INTO v_slack;
    EXCEPTION WHEN OTHERS THEN
      v_slack := 'unread';
    END;
    IF v_slack IS NULL THEN
      RETURN;
    END IF;$q$, '')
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
      RAISE WARNING 'missed return words %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'missed return words %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;

-- ── 3. WHAT IS ALREADY THERE MOVES ──────────────────────────────────────────
INSERT INTO public.missed_return_words (report_id, reported_by, note, photos, created_at)
SELECT m.id, m.reported_by, m.note, m.photos, m.created_at
  FROM public.job_missed_returns m
 WHERE m.note IS NOT NULL OR cardinality(m.photos) > 0
ON CONFLICT (report_id) DO NOTHING;
UPDATE public.job_missed_returns SET note = NULL, photos = '{}'::text[]
 WHERE note IS NOT NULL OR cardinality(photos) > 0;
-- The event was written in the same step as its report, with the same words. The notes on the other actions are messages
-- to the other side and stay.
UPDATE public.job_continue_events SET detail = detail - 'note' - 'photos'
 WHERE action IN ('missed_poster', 'cant_come_back') AND detail ?| ARRAY['note', 'photos'];
