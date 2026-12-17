/**
 * JOB-310: create-payment's release and fix notices carried no job_id, so they never grouped with or retired on
 * their job ("review needed" stayed live after the job was approved).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("supabase/functions/create-payment/index.ts", "utf8");

function blockWith(title: string): string {
  const at = src.indexOf(title);
  expect(at, title).toBeGreaterThan(-1);
  const start = src.lastIndexOf("insertNotifications(supabaseAdmin, {", at);
  const end = src.indexOf("});", at);
  return src.slice(start, end);
}

describe("JOB-310", () => {
  it.each(['title: "Job marked complete"', 'title: "Revision requested"', 'title: forPoster ? "Helpr support approved your job" : "Job complete"', "sent the fix`"])(
    "%s carries job_id",
    (title) => {
      expect(blockWith(title)).toContain("job_id: job.id");
    },
  );
});
