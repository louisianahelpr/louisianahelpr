/**
 * JOB-310: create-payment's release and fix notices carried no job_id, so they never grouped with or retired on
 * their job ("review needed" stayed live after the job was approved).
 *
 * @mutate supabase/migrations/20261221202009_request_fix_in_one_call.sql |     '/jobs/' \|\| p_job_id::text, |     '/jobs/' \|\| p_job_id::text, NULL); --
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { newestFunction } from "./helpers/parityReaders";

const src = readFileSync("supabase/functions/create-payment/index.ts", "utf8");

function blockWith(title: string): string {
  const at = src.indexOf(title);
  expect(at, title).toBeGreaterThan(-1);
  const start = src.lastIndexOf("insertNotifications(supabaseAdmin, {", at);
  const end = src.indexOf("});", at);
  return src.slice(start, end);
}

describe("JOB-310", () => {
  it.each(['title: "Job marked complete"', 'title: forPoster ? "Helpr support approved your job" : "Job complete"', "sent the fix`"])(
    "%s carries job_id",
    (title) => {
      expect(blockWith(title)).toContain("job_id: job.id");
    },
  );

  // 2026-12-22: the fix notice is written with the request now (20261221202009), not by create-payment.
  it("the notice that the poster asked for a fix carries the job id", () => {
    // 10 since MSG-09 (12-26) took out a second "Job cancelled" notice to the Helpr.
    expect((src.match(/insertNotifications\(supabaseAdmin, \{/g) ?? []).length).toBeGreaterThan(9);
    const { body } = newestFunction("rpc_request_fix");
    const at = body.indexOf("INSERT INTO public.notifications (user_id, title, message, type, link, job_id)");
    expect(at).toBeGreaterThan(-1);
    const insert = body.slice(at, body.indexOf(");", at));
    expect(insert).toContain("v_who || ' asked for a fix',");
    expect(insert.trimEnd()).toMatch(/,\s*p_job_id$/);
  });
});
