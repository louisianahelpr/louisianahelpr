/**
 * Train audit-highs-1215, lh-money-escrow review MUST-FIX: the combined sweep (20261216002531, JOB-236 owner Q1
 * answer A + FTU-1728) never reposts a Helpr hired inside the last 2.5 hours before the start; it asks them to confirm
 * every 30 minutes instead. The app's confirm deadline (confirmDeadlineMs) only knew FTU-1728's hour, so a Helpr hired
 * 2h20m before the start read "Confirm by <start - 1h20m>, or it's reposted to other Helprs", then "being reposted",
 * while the server kept them booked: a Helpr who believed the card might not go (a real no-show).
 *
 * Now the shared module knows the same 2.5 hours (CONFIRM_NO_REPOST_INSIDE_MINUTES, pinned to the SQL below): a spared
 * hire's deadline is the start (never reposted), and no line promises a repost the sweep never makes.
 *
 * @mutate supabase/functions/_shared/confirmDeadline.ts | export const CONFIRM_NO_REPOST_INSIDE_MINUTES = 150; | export const CONFIRM_NO_REPOST_INSIDE_MINUTES = 120;
 * @mutate supabase/functions/_shared/confirmDeadline.ts |   if (hiredMs > startMs - CONFIRM_NO_REPOST_INSIDE_MINUTES * 60_000) return startMs; |
 * @mutate src/components/jobConfirmationWords.ts |   if (!confirmReposts(deadlineMs, dateNeeded, startTime ?? null)) { |   if (false) {
 * @mutate src/components/job-card/jobStatusLine.ts |   const reposted = job.is_group_job !== true && job.parent_job_id === null && confirmJobReposts(job); |   const reposted = job.is_group_job !== true && job.parent_job_id === null;
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | > s.starts_at - interval '2 hours 30 minutes', false) AS late | > s.starts_at - interval '2 hours', false) AS late
 */
import { describe, expect, it } from "vitest";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { jobLocalStartMs } from "../../supabase/functions/_shared/cancellationFee";
import { CONFIRM_NO_REPOST_INSIDE_MINUTES, confirmDeadlineMs } from "../../supabase/functions/_shared/confirmDeadline";
import { confirmDeadlineSentence } from "@/components/jobConfirmationWords";
import { confirmWindowPassedLine } from "@/components/job-card/jobStatusLine";

const ROOT = resolve(__dirname, "..", "..");
const DAY = "2026-01-15";
const START = "10:00";
const startMs = jobLocalStartMs(DAY, START);
const hiredBefore = (min: number) => ({ accepted_at: new Date(startMs - min * 60_000).toISOString() });

describe("a Helpr hired inside the last 2.5 hours is never told the job is reposted", () => {
  it("the 2.5 hours is the SQL sweep's own number", () => {
    // The sweep asks job_confirm_rule (20261228154117; confirmDeadlineOneRule.test.ts holds that), so the number is there.
    const rule = effectiveDefs(join(ROOT, "supabase", "migrations")).get("job_confirm_rule_at");
    expect(rule, "no migration defines job_confirm_rule_at").toBeTruthy();
    const body = blankSqlComments(rule!.stmt);
    const m = [...body.matchAll(/COALESCE\(\s*s\.settled_at\s*>\s*s\.starts_at\s*-\s*interval\s*'(\d+) hours?(?: (\d+) minutes?)?',\s*false\)\s*AS late/gi)];
    expect(m, "exactly one late-hire test in the rule").toHaveLength(1);
    expect(Number(m[0][1]) * 60 + Number(m[0][2] ?? 0)).toBe(CONFIRM_NO_REPOST_INSIDE_MINUTES);
    expect(body.match(/AND\s+NOT\s+d\.late/g)).toHaveLength(2);
  });

  it("a spared hire's deadline is the start; a hire just outside keeps FTU-1728's hour", () => {
    expect(confirmDeadlineMs(DAY, START, hiredBefore(140))).toBe(startMs);
    expect(confirmDeadlineMs(DAY, START, hiredBefore(CONFIRM_NO_REPOST_INSIDE_MINUTES - 1))).toBe(startMs);
    expect(confirmDeadlineMs(DAY, START, hiredBefore(170))).toBe(startMs - 110 * 60_000);
    expect(confirmDeadlineMs(DAY, START, hiredBefore(3 * 24 * 60))).toBe(startMs - 120 * 60_000);
  });

  it("the Helpr's deadline sentence names no repost for a spared hire, and keeps it otherwise", () => {
    const now = startMs - 130 * 60_000;
    const spared = confirmDeadlineSentence(DAY, START, now, hiredBefore(140));
    expect(spared).not.toMatch(/repost/i);
    expect(spared).toMatch(/Confirm/);
    expect(confirmDeadlineSentence(DAY, START, now, hiredBefore(3 * 24 * 60))).toMatch(/reposted to other Helprs/);
  });

  it("the window-passed line says 'being reposted' only where the sweep reposts", () => {
    const job = { is_group_job: false, parent_job_id: null, date_needed: DAY, start_time: START };
    expect(confirmWindowPassedLine("Sam", { ...job, ...hiredBefore(140) })).not.toMatch(/repost/i);
    expect(confirmWindowPassedLine("Sam", { ...job, ...hiredBefore(3 * 24 * 60) })).toMatch(/being reposted/);
    // A row without the hire time keeps today's words (the rule before FTU-1728).
    expect(confirmWindowPassedLine(null, { is_group_job: false, parent_job_id: null })).toMatch(/reposted/);
  });
});
