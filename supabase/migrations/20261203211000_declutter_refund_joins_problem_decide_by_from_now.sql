-- FTU-0820 review (fix queue Q4-02, 12-03): 20261203201500 gave every new declutter_problems row decide_by = open time
-- + 48 h (a column default). declutter_refund_seller_side_to_problem, which runs when a refund request goes to Louisiana
-- Helpr and joins an open problem, set decide_by = COALESCE(p.decide_by, now() + 48 h). Before the default a plain
-- problem had decide_by NULL, so the joined refund got "reached Louisiana Helpr + 48 h" (lead 11-01, 20261102041000).
-- With the default it kept the problem's own, older time, which can already be past: the refund card then said "This is
-- taking longer than usual" and the admin queue marked it Overdue the moment it arrived.
--
-- The fix keeps the lead 11-01 rule: a refund request that escalates sets decide_by to
-- GREATEST(COALESCE(p.decide_by, now()), now() + 48 h), so it is never earlier than reached + 48 h and never moves an
-- already later time back. A problem's own clock (no refund request) still starts when the problem opens.
--
-- Restated verbatim from the NEWEST CREATE of declutter_refund_seller_side_to_problem, 20261102041000 (measured
-- 2026-12-03 with git grep over the worktree, origin/main and origin/train/ftux-1203: none newer), with its REVOKE and
-- trigger. The ONLY change is the marked SET decide_by line. Display only: nothing happens on its own at decide_by.
-- MONEY: none. REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS then CREATE TRIGGER.
-- Proof: src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs ([fix] joined-refund check; NEW_MIGRATION=skip
-- of this file is red).

CREATE OR REPLACE FUNCTION public.declutter_refund_seller_side_to_problem()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_fill boolean;
BEGIN
  -- The seller's side fills the problem's other side only when the buyer reported it, nobody added one yet, and the
  -- seller gave words or photos on the request.
  SELECT p.reporter_side = 'buyer' AND p.other_side_note IS NULL AND NEW.seller_side_at IS NOT NULL INTO v_fill
    FROM public.declutter_problems p WHERE p.id = NEW.problem_id;
  UPDATE public.declutter_problems p
     -- CHANGED (FTU-0820 review, fix queue Q4-02): since 20261203201500 every problem has decide_by (open + 48 h), so
     -- COALESCE kept the problem's older time, which can already be past. A refund request that reaches Louisiana
     -- Helpr gets reached + 48 h again (lead 11-01), never an earlier time than the problem already had.
     SET decide_by = GREATEST(COALESCE(p.decide_by, now()), now() + interval '48 hours'),
         other_side_note = CASE WHEN v_fill THEN COALESCE(NEW.seller_note, 'The seller added photos.') ELSE p.other_side_note END,
         other_side_photo_paths = CASE WHEN v_fill THEN COALESCE(NEW.seller_photo_paths, '{}') ELSE p.other_side_photo_paths END,
         other_side_at = CASE WHEN v_fill THEN NEW.seller_side_at ELSE p.other_side_at END
   WHERE p.id = NEW.problem_id AND p.status = 'open';
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_refund_seller_side_to_problem() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_refund_seller_side_to_problem ON public.declutter_refund_requests;
CREATE TRIGGER trg_declutter_refund_seller_side_to_problem
  AFTER UPDATE OF status, problem_id ON public.declutter_refund_requests
  FOR EACH ROW
  WHEN (NEW.status = 'to_admin' AND NEW.problem_id IS NOT NULL
        AND (OLD.status IS DISTINCT FROM 'to_admin' OR OLD.problem_id IS DISTINCT FROM NEW.problem_id))
  EXECUTE FUNCTION public.declutter_refund_seller_side_to_problem();
