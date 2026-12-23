-- JOB-211 follow-up: public.job_card_hidden (20261221202005) shipped without a ban gate, so the DB deploy's
-- ban-gate check stops on it. Same shape as saved_addresses: a banned account can't add a row; it can still
-- remove its own (scripts/ci/ban-gate-coverage.sql). There is no UPDATE grant or policy on this table.
DROP TRIGGER IF EXISTS trg_ban_gate_job_card_hidden_insert ON public.job_card_hidden;
CREATE TRIGGER trg_ban_gate_job_card_hidden_insert BEFORE INSERT ON public.job_card_hidden
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();
