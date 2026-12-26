/**
 * JOB-248 (Jobs deep audit 12-03): the date-change and nudge lines named a role, not the person.
 *   - the collapsed card's request read "They asked to move this to …"; it names the Helpr now (the poster's card);
 *   - the Helpr's nudge line read "The person who posted it hasn't confirmed yet": HelperTrackerPanel passes the
 *     poster's first name, and JobConfirmation uses it for the Helpr too;
 *   - the request and withdraw notices name the person (first name, the role words only when there is none);
 *   - "New date or time accepted" says the next step: both confirm the new time (the move cleared the confirms).
 *
 * @mutate src/components/JobConfirmation.tsx | otherLabel={otherFirstName \|\| (isOwner | otherLabel={(isOwner
 * @mutate src/components/schedule/ScheduleChangeControl.tsx | {otherFirst ? wordInLang("jw.sc.askedNamed", `${otherFirst} asked to move this to`, { name: otherFirst }) : | {false ? wordInLang("jw.sc.askedNamed", `${otherFirst} asked to move this to`, { name: otherFirst ?? "" }) :
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const body = (n: string) => blankSqlComments(defs.get(n)!.stmt);

describe("JOB-248: the person, not the role", () => {
  it("cards", () => {
    expect(code("src/components/JobConfirmation.tsx")).toContain('otherLabel={otherFirstName || (isOwner ? wordInLang("jw.sc.yourHelprCap", "Your Helpr") : wordInLang("jw.cf.posterCap", "The person who posted it"))}');
    expect(code("src/pages/jobs/appliedJobCard/HelperTrackerPanel.tsx")).toMatch(/otherFirstName=\{posterFirstName\(/);
    expect(code("src/components/schedule/ScheduleChangeControl.tsx")).toContain('{otherFirst ? wordInLang("jw.sc.askedNamed", `${otherFirst} asked to move this to`, { name: otherFirst }) : wordInLang("jw.sc.askedAnon", "They asked to move this to")}');
    expect(code("src/pages/posts/PostedJobCard.tsx")).toMatch(/<ScheduleChangeForJob [^>]*otherFirst=\{arriveFirst \|\| null\}/);
  });

  it("notices", () => {
    for (const fn of ["request_job_schedule_change", "withdraw_job_schedule_change"]) {
      expect(body(fn), fn).toMatch(/COALESCE\(NULLIF\(split_part\(public\.member_display_name\(\(SELECT pr\.full_name FROM public\.profiles pr WHERE pr\.user_id = v_uid\), NULL\), ' ', 1\), ''\),\s+CASE WHEN v_uid = v_job\.customer_id THEN 'The person who posted it'/);
    }
    const respond = body("respond_job_schedule_change");
    expect(respond).toContain("Next: you''ll both confirm the new time the day before.");
    expect(respond).toContain("Next: confirm the new time on the job card.");
  });
});
