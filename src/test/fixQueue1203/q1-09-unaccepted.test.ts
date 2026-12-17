/**
 * Fix queue 12-03, packet Q1-09, JOB-499 (Q1972), RPC part: cancel_job_after_failed_bank_payment counts as hired
 * (v_hired) a crew member with a helper_id but no helper_confirmed_at, a single job's unconfirmed Helpr and a pending
 * direct offeree, and cancels the job under them, but its notices went only to the confirmed (v_told). Each of them
 * now gets one "Job cancelled" notice, "This job was cancelled; nothing is owed.", deduped against v_told.
 *
 * Behaviour (real Postgres, base = 20261103010231): src/test/pglite/failedBankCancelTellsUnaccepted.pglite.mjs
 * (80 PASS; 9 FAIL on the base definition; nothing else the function writes moves).
 *
 * @mutate supabase/migrations/20261217010530_failed_bank_job_notices_off_warning.sql |   FOREACH v_helper IN ARRAY v_unaccepted LOOP |   FOREACH v_helper IN ARRAY ARRAY[]::uuid[] LOOP
 * @mutate supabase/migrations/20261217010530_failed_bank_job_notices_off_warning.sql |      AND NOT (x.uid = ANY (v_told)) |      AND true
 * @mutate supabase/migrations/20261217010530_failed_bank_job_notices_off_warning.sql |          AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NULL |          AND false
 * @mutate supabase/migrations/20261217010530_failed_bank_job_notices_off_warning.sql |        WHERE v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending' |        WHERE false
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const FN = "cancel_job_after_failed_bank_payment";

describe("JOB-499: a failed bank payment tells everyone it cancels the job under", () => {
  it("the newest definition tells hired-but-unconfirmed crew, the unconfirmed Helpr and a pending offeree, once each", () => {
    const d = effectiveDefs("supabase/migrations").get(FN);
    expect(d, `no live ${FN}`).toBeTruthy();
    const body = blankSqlComments(d!.stmt).replace(/\s+/g, " ");
    // Inventory floor: the real function, cancel write first, then both notice loops.
    const write = body.indexOf("UPDATE public.jobs SET status = 'cancelled'::job_status");
    const told = body.indexOf("FOREACH v_helper IN ARRAY v_told LOOP");
    const fill = body.indexOf("SELECT COALESCE(array_agg(DISTINCT x.uid), ARRAY[]::uuid[]) INTO v_unaccepted");
    const loop = body.indexOf("FOREACH v_helper IN ARRAY v_unaccepted LOOP");
    expect(write).toBeGreaterThan(-1);
    expect(told).toBeGreaterThan(write);
    expect(fill).toBeGreaterThan(write);
    expect(loop).toBeGreaterThan(fill);

    const pick = body.slice(fill, loop);
    // Every source v_hired counts, minus the confirmed (told already).
    expect(pick).toContain("g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NULL");
    expect(pick).toContain("v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NULL");
    expect(pick).toContain("v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending'");
    expect(pick).toContain("AND NOT (x.uid = ANY (v_told))");

    const notice = body.slice(loop, body.indexOf("END LOOP;", loop));
    expect(notice).toContain("'Job cancelled',");
    expect(notice).toContain("This job was cancelled; nothing is owed.");
    expect(notice).toContain("'/jobs?job=' || v_job.id::text");
  });

  it("the restatement keeps the grants: only service_role may call it", () => {
    const d = effectiveDefs("supabase/migrations").get(FN)!;
    // JOB-529 (20261217010530) restates it with the notice types moved off warning; grants restated as they were.
    expect(d.file).toContain("20261217010530_failed_bank_job_notices_off_warning.sql");
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${d.file.split("/").pop()}`, "utf8"));
    expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${FN}(uuid, text, uuid) FROM PUBLIC, anon, authenticated;`);
    expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${FN}(uuid, text, uuid) TO service_role;`);
  });
});
