/**
 * JOB-437 / JOB-438 / JOB-442 guard (the behaviour is proven in
 * src/test/pglite/backoutAcceptRehireAckAll.pglite.mjs, red on the old state):
 * the newest record_backout_notice cancel branch needs an accepted Helpr, close_moot_backout_notices closes the
 * "open again" kinds once the job has a Helpr (with a trigger on helper_id), and ack_backout_notice clears the job.
 *
 * @mutate supabase/migrations/20261217110520_backout_notices_accept_rehire_ack_all.sql | AND j.helper_id IS NOT NULL)); | ));
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const DIR = "supabase/migrations";
function newest(fn: string): string {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  for (let i = files.length - 1; i >= 0; i--) {
    const s = readFileSync(`${DIR}/${files[i]}`, "utf8");
    const at = s.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    if (at >= 0) return s.slice(at, s.indexOf("$fn$;", at));
  }
  throw new Error(`no ${fn}`);
}

describe("back-out notices (JOB-437, JOB-438, JOB-442)", () => {
  it("JOB-437: the poster-cancel branch needs the Helpr's accept", () => {
    expect(newest("record_backout_notice")).toMatch(/NEW\.cancelled_by IS DISTINCT FROM OLD\.helper_id\s+--[^\n]*\n[^\n]*\n\s+AND OLD\.helper_confirmed_at IS NOT NULL THEN/);
  });
  it("JOB-438: a rehire closes the open-again kinds", () => {
    expect(newest("close_moot_backout_notices")).toContain("AND j.helper_id IS NOT NULL");
    const all = readdirSync(DIR).map((f) => readFileSync(`${DIR}/${f}`, "utf8")).join("\n");
    expect(all).toContain("AFTER UPDATE OF helper_id ON public.jobs");
  });
  it("JOB-442: Got It clears every open notice on the job", () => {
    expect(newest("ack_backout_notice")).toContain("n.job_id = (SELECT o.job_id FROM public.backout_notices o WHERE o.id = p_id AND o.user_id = auth.uid())");
  });
});
