-- DEC-194 (Declutter deep audit 12-03; owner decision Q2151 (d), 10-21: remove the old handoff-code data).
-- Declutter has had no handover code since 2026-10-18, yet declutter_handovers.code and helpr_tasks.dropoff_code were
-- still NOT NULL, drawn on every insert (eleven functions, read live 12-13 with pg_proc) and read by nothing:
-- declutter_my_handover returns no code, and export_my_data strips both keys.
--
-- This migration:
--   1. drops NOT NULL on both columns,
--   2. adds a BEFORE INSERT OR UPDATE trigger on each table that blanks the column, so a code an existing function
--      still draws is never stored (one trigger here instead of restating eleven functions, money ones among them),
--   3. blanks every code already stored (18 handover rows, 0 Helpr tasks on 12-13).
-- Dropping the columns waits for the restatement of those eleven INSERTs (an INSERT naming a dropped column fails).
--
-- declutter_my_handover is NOT dropped: the finding said it had no caller, but src/lib/declutter/handover.ts calls it
-- (the order card's handover read).

DO $$
BEGIN
  IF to_regclass('public.declutter_handovers') IS NOT NULL THEN
    ALTER TABLE public.declutter_handovers ALTER COLUMN code DROP NOT NULL;
  END IF;
  IF to_regclass('public.helpr_tasks') IS NOT NULL THEN
    ALTER TABLE public.helpr_tasks ALTER COLUMN dropoff_code DROP NOT NULL;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.declutter_handover_code_not_kept()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'helpr_tasks' THEN
    NEW.dropoff_code := NULL;
  ELSE
    NEW.code := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_handover_code_not_kept() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_handovers_code_not_kept ON public.declutter_handovers;
CREATE TRIGGER trg_declutter_handovers_code_not_kept BEFORE INSERT OR UPDATE OF code ON public.declutter_handovers
  FOR EACH ROW EXECUTE FUNCTION public.declutter_handover_code_not_kept();
DROP TRIGGER IF EXISTS trg_helpr_tasks_code_not_kept ON public.helpr_tasks;
CREATE TRIGGER trg_helpr_tasks_code_not_kept BEFORE INSERT OR UPDATE OF dropoff_code ON public.helpr_tasks
  FOR EACH ROW EXECUTE FUNCTION public.declutter_handover_code_not_kept();

UPDATE public.declutter_handovers SET code = NULL WHERE code IS NOT NULL;
UPDATE public.helpr_tasks SET dropoff_code = NULL WHERE dropoff_code IS NOT NULL;
