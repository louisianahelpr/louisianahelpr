/**
 * FTU-1728 (first-time-user audit 12-03, High): a Helpr hired close to the start was reposted before they could
 * confirm. The deadline is now the later of 2 hours before the start and 1 hour after the hire (jobs.accepted_at),
 * never past the start: the SQL sweep (20261215233146, PGlite proof confirmRepostLateHireGrace.pglite.mjs) and
 * confirmDeadlineMs (the shared rule; confirmDeadlineOneRule.test.ts holds the two equal). This guard holds every card
 * that prints the Helpr's deadline to the hire-aware rule: each passes the job (JWO-03: the offer, the yes and the
 * server's own answer are all on it).
 *
 * @mutate src/components/job-card/jobStatusLine.ts |   const ms = confirmDeadlineMs(job.date_needed, job.start_time ?? null, job); // FTU-1728 |   const ms = confirmDeadlineMs(job.date_needed, job.start_time ?? null);
 * @mutate src/pages/jobs/appliedJobCard/HelperTrackerPanel.tsx |       hire={job} |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "../helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("FTU-1728: every Helpr deadline on a card counts the hire time", () => {
  it("job-object readers pass the job to confirmDeadlineMs", () => {
    const files = ["src/components/job-card/jobStatusLine.ts", "src/components/tracker/jobProgressState.ts"];
    let calls = 0;
    for (const f of files) {
      for (const m of code(f).matchAll(/confirmDeadlineMs\(([^;]*?)\)\s*[;)]/g)) {
        calls++;
        expect(m[1], `${f}: ${m[0]}`).toMatch(/, job(\)|$)/);
      }
    }
    expect(calls).toBeGreaterThan(3);
  });

  it("the confirm card takes the hire from each page that mounts it", () => {
    const card = code("src/components/JobConfirmation.tsx");
    expect(card).toMatch(/confirmDeadlineMs\(dateNeeded, startTime, hire\)/);
    expect([...card.matchAll(/confirmDeadlineSentence\(dateNeeded, startTime, [^,]+, hire, reposts\)/g)].length).toBe(2);
    for (const f of ["src/pages/jobs/appliedJobCard/HelperTrackerPanel.tsx", "src/pages/posts/postedJobCard/steps/ScheduledStep.tsx", "src/pages/jobs/jobPage/posterPageActions.tsx"]) {
      const c = code(f);
      const at = c.indexOf("<JobConfirmation");
      expect(at, f).toBeGreaterThan(0);
      expect(c.slice(at, c.indexOf("/>", at)), f).toMatch(/hire=\{job\}/);
    }
  });
});
