/**
 * JOB-289: asking for a fix is one server call, and a job party's own UPDATE cannot touch the fix clock or the fix
 * status. Behaviour on real Postgres: src/test/pglite/job289FixRequestOneCall.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221202009_request_fix_in_one_call.sql | WHERE id = p_job_id FOR UPDATE; | WHERE id = p_job_id;
 * @mutate supabase/migrations/20261221202009_request_fix_in_one_call.sql |   BEFORE UPDATE ON public.jobs |   AFTER UPDATE ON public.jobs
 * @mutate supabase/migrations/20261221202009_request_fix_in_one_call.sql |   IF (NEW.revision_deadline, NEW.revision_acceptance_deadline, |   IF (NEW.revision_deadline, NEW.revision_deadline,
 * @mutate src/pages/posts/CompletionChoiceSheet.tsx | await supabase.rpc("rpc_request_fix", { | await supabase.rpc("rpc_other", {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs("supabase/migrations");
const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");

describe("JOB-289 a fix request is one transaction", () => {
  it("the call locks the job, then writes the request, the status and the notice", () => {
    const b = body("rpc_request_fix");
    const at = ["FOR UPDATE", "INSERT INTO public.job_revisions", "UPDATE public.jobs", "INSERT INTO public.notifications"].map((s) => b.indexOf(s));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
  });

  it("a party's own update cannot move the fix clock, the count, the release notices or the fix status", () => {
    const b = body("enforce_revision_columns_client_lock");
    expect(b).not.toContain("SECURITY DEFINER");
    for (const col of ["revision_deadline", "revision_acceptance_deadline", "revision_completed_at", "revision_requested_at",
      "revision_count", "payment_confirm_notif_sent", "release_last_chance_notif_sent_at"]) {
      expect(b, col).toMatch(new RegExp(`NEW\\.${col}\\b`));
      expect(b, col).toMatch(new RegExp(`OLD\\.${col}\\b`));
    }
    expect(b).toMatch(/NEW\.status::text = 'revision_requested' OR OLD\.status::text = 'revision_requested'/);
    const sql = readFileSync("supabase/migrations/20261221202009_request_fix_in_one_call.sql", "utf8");
    expect(sql).toMatch(/BEFORE UPDATE ON public\.jobs\s+FOR EACH ROW\s+EXECUTE FUNCTION public\.enforce_revision_columns_client_lock/);
  });

  it("the sheet asks through the call; the separate writes only stand in while the call is missing", () => {
    const src = blankComments(readFileSync("src/pages/posts/CompletionChoiceSheet.tsx", "utf8"));
    expect(src).toContain('supabase.rpc("rpc_request_fix", {');
    expect(src).toMatch(/isMissingRpcNamed\(askErr, "rpc_request_fix"\)\) \{\s*await requestFixBeforeRpc\(/);
    expect(src.match(/requestFixBeforeRpc\(/g)).toHaveLength(2);
  });
});
