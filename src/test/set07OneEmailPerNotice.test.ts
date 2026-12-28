/**
 * SET-07 review (2026-12-28): 20261228053333 first put "We've asked support to step in" on the list the database emails
 * from, while the two functions that write that notice already post it to send-notification-email: two emails for one
 * notice, with every setting at its default.
 *
 * THE CLASS: a title a function emails itself is never on the database's list (public.jobs_notice_email_type). Read from
 * source: every function file that posts to send-notification-email, with the quoted sentences it and the shared copy
 * modules it imports hold. A file that asks the list before it sends (create-notification) can't email one twice.
 *
 * @mutate supabase/migrations/20261228053333_notice_switches_agree.sql |       'Your crew comes tomorrow') THEN 'job_updates' |       'Your crew comes tomorrow', 'We''ve asked support to step in') THEN 'job_updates'
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { walkSource } from "@/test/helpers/walkSource";
import { blankComments } from "@/test/helpers/blankNonCode";
import { noticeEmailBranches } from "@/test/helpers/noticeEmailList";

const read = (f: string) => blankComments(readFileSync(f, "utf8"));
const literals = (src: string) => [...src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g)]
  .map((m) => (m[1] ?? m[2]).replace(/\\(['"])/g, "$1")).filter((s) => / /.test(s) && s.length < 90);

/** Every file (shared ones too) that posts a notice's email itself. */
const senders = walkSource(["supabase/functions"])
  .filter((f) => /\.ts$/.test(f) && !/test|\/send-notification-email\//.test(f) && /functions\/v1\/send-notification-email/.test(read(f)));

function titlesOf(file: string): string[] {
  const src = read(file);
  const shared = [...src.matchAll(/from\s+["'](\.[^"']*_shared\/[^"']+\.ts)["']/g)].map((m) => normalize(join(dirname(file), m[1])))
    .filter((f) => existsSync(f) && /Copy|Reminder|stalled|Notice|notification-templates|Nudge/i.test(f) && !/noticeEs/.test(f));
  return [...new Set([src, ...shared.map(read)].flatMap(literals))];
}

/** It asks the database's own list first and leaves those titles to it. */
const asksTheList = (f: string) => /rpc\("jobs_notice_email_type"/.test(read(f)) && /if \(databaseEmails\)/.test(read(f));

const branches = noticeEmailBranches();
const onList = (t: string) => branches.some((b) => b.titles.includes(t) || b.likes.some((re) => re.test(t)));

describe("one notice, one email", () => {
  it("reads the functions that email their own notices", () => {
    expect(senders).toEqual(expect.arrayContaining([
      "supabase/functions/arrival-confirm-reminder/index.ts",
      "supabase/functions/payout-setup-reminders/index.ts",
      "supabase/functions/stalled-completion-reminder/index.ts",
    ]));
    expect(senders.filter(asksTheList)).toEqual(["supabase/functions/create-notification/index.ts"]);
    for (const f of senders) expect(titlesOf(f).length, f).toBeGreaterThan(0);
  });

  it("no title one of them emails is on the database's list too", () => {
    const twice = senders.filter((f) => !asksTheList(f)).flatMap((f) => titlesOf(f).filter(onList).map((t) => `${f}: ${t}`));
    expect(twice).toEqual([]);
  });
});
