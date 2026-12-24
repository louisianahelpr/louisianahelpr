/**
 * Nightly prod audit #2245 (12-23), leg 3: activity-tabs-visible.spec.ts dropped "cancelled" from Posted and gave Working
 * Posted's buckets, so all nine box tests were red on a screen drawn as the owner asked. The spec now reads the two lists
 * below; this holds them to what EmbeddedActivityHeader draws. The second half: a leg killed by its step limit must leave
 * each failure's reason in the log (Playwright's `list` prints them only at the end).
 */
// @mutate src/lib/activityBuckets.ts |   "done",\n  "cancelled",\n]; |   "done",\n];
// @mutate src/lib/i18n/enJobPoster.ts | "jp.g.scheduled": "Upcoming" | "jp.g.scheduled": "Scheduled"
// @mutate e2e/prod-audit/activity-tabs-visible.spec.ts | boxes: WORKING_CHIPS as readonly string[] | boxes: BUCKET_ORDER as readonly string[]
// @mutate e2e/reporters/skipReporter.ts |     if (note) console.log(note); |     void note;
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BUCKET_ORDER, POSTED_GROUP_LABEL } from "@/lib/activityBuckets";
import { BOX_BUCKETS } from "@/components/job-card/embeddedActivity";
import { postedGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import SkipReporter from "../../e2e/reporters/skipReporter";

describe("the prod audit's status boxes are the app's own", () => {
  it("Posted: the spec's list and words are the ones the header draws", () => {
    expect([...BUCKET_ORDER]).toEqual([...BOX_BUCKETS]);
    expect(postedGroupWords((k) => enJobPoster[k])).toEqual(POSTED_GROUP_LABEL);
  });

  it("each route of the spec reads its own list", () => {
    const spec = readFileSync(resolve(__dirname, "../../e2e/prod-audit/activity-tabs-visible.spec.ts"), "utf8");
    expect(spec).toMatch(/name: "posted".*boxes: BUCKET_ORDER .*labels: POSTED_GROUP_LABEL /);
    expect(spec).toMatch(/name: "working".*boxes: WORKING_CHIPS .*labels: WORKING_CHIP_LABEL /);
  });
});

describe("a failure's reason is in the log before the run ends", () => {
  afterEach(() => vi.restoreAllMocks());
  const run = (status: string, expectedStatus = "passed") => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    new SkipReporter().onTestEnd(
      { expectedStatus, titlePath: () => ["", "prod-audit", "a.spec.ts", "the row fits"] } as never,
      { status, retry: 0, errors: [{ message: "\u001b[31mexpected 4, got 5\u001b[39m" }] } as never,
    );
    return log.mock.calls.flat().join("\n");
  };

  it("prints the title and the reason, without colour codes", () => {
    expect(run("failed")).toBe("[failed now] prod-audit > a.spec.ts > the row fits\n    expected 4, got 5");
    expect(run("timedOut")).toContain("expected 4, got 5");
  });

  it("says nothing for a pass, a skip or an expected failure", () => {
    expect(run("passed")).toBe("");
    expect(run("skipped")).toBe("");
    expect(run("failed", "failed")).toBe("");
  });
});
