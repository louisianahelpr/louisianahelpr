/**
 * Jobs deep audit 12-03, lane job-14 (audit-ml-1216). One guard per fixed finding; each fails on the code before the
 * fix and passes after.
 *
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |   { key: "applied", label: "Applied" },\n  { key: "offered" |   { key: "offered"
 * @mutate src/components/admin/adminDisputes/unsettled.ts |   if (count <= 0) return null; |   if (count <= 1) return null;
 * @mutate src/components/posterConfirmWarning.ts |     ? wordInLang("jw.cf.warnPoster", `If you cancel within 24 hours of the start, part of the price goes to ${helpr} for holding the time.`, |     ? wordInLang("jw.cf.warnPoster", "If you cancel late, your Helpr is paid for their trouble.",
 * @mutate src/components/schedule/scheduleChangeCopy.ts |   if (viewer === "helper") return wordInLang("jw.sc.clashMe", |   if ((viewer as string) === "nobody") return wordInLang("jw.sc.clashMe",
 * @mutate src/components/jobConfirmationWords.ts |   if (!reposts) { |   if (false) {
 * @mutate src/components/job-card/confirmationOpensClock.ts |       : !reposts |       : false
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PREVIEW_STAGES } from "@/pages/admin/preview/jobPreviewSamples";
import { unsettledSummary } from "@/components/admin/adminDisputes/unsettled";
import { posterConfirmWarning } from "@/components/posterConfirmWarning";
import { askChangeDescription, askedByMeLine, clashWarning } from "@/components/schedule/scheduleChangeCopy";
import { confirmDeadlineSentence, repostsOnMissedConfirm } from "@/components/jobConfirmationWords";
import { confirmationOpensClock } from "@/components/job-card/confirmationOpensClock";
import { helprConfirmDetail } from "@/components/job-card/PaymentHeldDialog";
import { scheduleClashText } from "@/lib/scheduleClashes";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("JOB-596: the job preview's pill row", () => {
  it("Applied is step 2, between Posted and Offered", () => {
    const keys = PREVIEW_STAGES.map((s) => s.key);
    expect(keys.slice(0, 3)).toEqual(["posted", "applied", "offered"]);
  });
  it("Leave and back go to Stage previews", () => {
    const src = read("src/pages/admin/preview/JobPreviewPage.tsx");
    expect(src).not.toMatch(/\/admin\?view=jobs/);
  });
});

describe("JOB-597: stuck dispute money is named on Disputes, not on the ID Exception queue", () => {
  it("the Exception queue no longer mounts the money card", () => {
    expect(read("src/components/admin/AdminExceptionQueue.tsx")).not.toMatch(/<UnsettledSettlements/);
  });
  it("Disputes leads with one line", () => {
    expect(unsettledSummary(0)).toBeNull();
    expect(unsettledSummary(1)).toBe("1 decided dispute hasn't moved money. It's in Open with an Unsettled badge.");
    expect(unsettledSummary(2)).toBe("2 decided disputes haven't moved money. They're in Open with an Unsettled badge.");
    expect(read("src/components/admin/AdminDisputes.tsx")).toMatch(/<UnsettledSummaryLine disputes=\{disputes\} disputeRecords=\{disputeRecords\} \/>/);
  });
});

describe("JOB-599: admin job actions put money first and Remove last", () => {
  it("Refund Poster, then Manual Override, then Remove Job (outline, not solid destructive)", () => {
    const src = read("src/components/admin/adminJobs/JobDetailDialog.tsx");
    const refund = src.indexOf("Refund Poster");
    const override = src.indexOf("Manual Override");
    const remove = src.indexOf("Remove Job");
    expect(refund).toBeGreaterThan(-1);
    expect(override).toBeGreaterThan(refund);
    expect(remove).toBeGreaterThan(override);
    const removeButton = src.slice(src.lastIndexOf("<Button", remove), remove);
    expect(removeButton).toMatch(/variant="outline"/);
    expect(removeButton).not.toMatch(/variant="destructive"/);
  });
});

describe("JOB-602: Instant book is parked as switched off", () => {
  it("NOT-LAUNCHED.md names it", () => {
    expect(read("docs/NOT-LAUNCHED.md")).toMatch(/\*\*Instant book\.\*\* The instant_book switch is off/);
  });
});

describe("JOB-618: asking for a new time says the old time still stands", () => {
  const now = "Thu, Dec 4 at 9:00 AM";
  it("the Helpr is told to keep confirming the current time", () => {
    expect(askChangeDescription("helper", "Sam Jones", now)).toBe(
      "Sam has to say yes before anything changes. Until then, the job is still Thu, Dec 4 at 9:00 AM: confirm that time as usual, or the job can be reposted. Pay stays the same.",
    );
  });
  it("the poster's words, and no jargon", () => {
    const poster = askChangeDescription("poster", "Lexi", now);
    expect(poster).toBe("Lexi has to say yes before anything changes. Until then, the job is still Thu, Dec 4 at 9:00 AM. Pay stays the same.");
    expect(askChangeDescription(undefined, null, now)).toMatch(/^The other person has to say yes/);
    for (const t of [poster, askedByMeLine("Fri, Dec 5 at 2:00 PM", "Sam", now)]) {
      expect(t).not.toMatch(/lapses|usual cancellation rules/);
    }
    expect(askedByMeLine("Fri, Dec 5 at 2:00 PM", "Sam", now)).toBe(
      "You asked to move this to Fri, Dec 5 at 2:00 PM. Until Sam says yes, the job is still Thu, Dec 4 at 9:00 AM.",
    );
  });
  it("the dialog and the pending line use these words", () => {
    const src = read("src/components/schedule/ScheduleChangeControl.tsx");
    expect(src).toContain("description={askChangeDescription(viewer, otherFirst, when(dateNeeded, startTime))}");
    expect(src).toContain("askedByMeLine(");
  });
});

describe("JOB-625: a clash never calls the reader 'the Helpr'", () => {
  it("the accept warning, by who reads it", () => {
    expect(clashWarning("helper", "Lexi")).toBe("You're already booked for another job at that time, so this change couldn't go through. The original date and time stay.");
    expect(clashWarning("poster", "Sam Jones")).toBe("Sam is already booked at that time, so this change couldn't go through. The original date and time stay.");
  });
  it("the ask's error names nobody", () => {
    expect(RPC_ERROR_COPY.request_job_schedule_change.schedule_change_clash).toBe(
      "That time overlaps another booked job. Pick a different time.",
    );
  });
});

describe("JOB-619: the hired sheet names the confirm deadline", () => {
  it("before the window: when it opens and the deadline with the repost", () => {
    const now = new Date("2030-03-01T15:00:00Z");
    const t = helprConfirmDetail({ name: "Sam", dateNeeded: "2030-03-10", startTime: "09:00:00" }, now);
    expect(t).toMatch(/^It opens on the job card the day before\. Confirm by Sun, Mar 10, 7:00 AM, or it's reposted to other Helprs\.$/);
  });
  it("no date: the plain rule", () => {
    expect(helprConfirmDetail({ name: null, dateNeeded: null })).toMatch(/If you don't confirm, the job is offered to other Helprs\./);
  });
});

describe("JOB-626: the 2-hour reminder setting promises no tap-for-directions", () => {
  it("says where Directions is", () => {
    expect(enNotifPrefs["np.jr.d.two_hours"]).toBe("2 hours before, with the address. Open the job, then More, then Directions.");
  });
});

describe("JOB-629: confirm sheet warnings in plain, true words", () => {
  it("the Helpr's: strike rule as the server has it, no legal wording", () => {
    const t = posterConfirmWarning(false, "2030-01-01T00:00:00Z", "Sam Jones");
    expect(t).toBe("Sam is counting on you. If something comes up, tap Cancel job as early as you can. Not showing up, or cancelling within 24 hours of the start, counts as a strike.");
    expect(t).not.toMatch(/may result in|after confirming/);
  });
  it("the poster's: late means within 24 hours, by name", () => {
    expect(posterConfirmWarning(true, "2030-01-01T00:00:00Z", "Yusef")).toBe("If you cancel within 24 hours of the start, part of the price goes to Yusef for holding the time.");
    expect(posterConfirmWarning(true, "2030-01-01T00:00:00Z", null)).toMatch(/goes to your Helpr for holding the time\.$/);
  });
});

describe("JOB-630: the no-show sheet's order and the strike sentence", () => {
  it("what reporting does comes before the refund line, and the ladder reads as a sentence", () => {
    const src = read("src/components/job-card/NoShowDialog.tsx");
    expect(src.indexOf('data-testid="no-show-next"')).toBeLessThan(src.indexOf('data-testid="no-show-outcome"'));
    expect(src).toContain("NO_SHOW_LADDER_SENTENCE.charAt(0).toUpperCase() + NO_SHOW_LADDER_SENTENCE.slice(1)}.");
  });
});

describe("JOB-631: the double-booking line says how to fix it", () => {
  it("names the button", () => {
    const t = scheduleClashText({ otherJobId: "o", otherTitle: "Fence", otherDate: "2030-11-03", otherStartTime: "09:00:00" });
    expect(t).toMatch(/Open either job and tap "Ask for a new date or time"\.$/);
    expect(t).not.toMatch(/Please get one of these jobs rescheduled/);
  });
});

describe("JOB-633: a series visit or a crew job promises no repost", () => {
  it("the predicate follows the sweep (solo, not a visit)", () => {
    expect(repostsOnMissedConfirm({ is_group_job: false, parent_job_id: null })).toBe(true);
    expect(repostsOnMissedConfirm({ is_group_job: false, parent_job_id: "p" })).toBe(false);
    expect(repostsOnMissedConfirm({ is_group_job: true, parent_job_id: null })).toBe(false);
  });
  it("the deadline line and the opens note drop the repost", () => {
    const visit = confirmDeadlineSentence("2030-03-10", "09:00:00", undefined, null, false);
    // JOB-249 (same train): more than 6 days out the deadline names the date too.
    expect(visit).toBe("Confirm by Sun, Mar 10, 7:00 AM.");
    expect(confirmDeadlineSentence("2030-03-10", "09:00:00", undefined, null)).toMatch(/reposted to other Helprs/);
    const note = confirmationOpensClock("2030-03-10", "accepted", false, new Date("2030-03-01T15:00:00Z"), "09:00:00", false)?.note;
    expect(note).toBe("Confirm by Sun, Mar 10, 7:00 AM.");
  });
  it("the Helpr's card passes it", () => {
    expect(read("src/pages/jobs/appliedJobCard/HelperTrackerPanel.tsx")).toContain("reposts={repostsOnMissedConfirm(job)}");
  });
});

// @mutate supabase/functions/send-push-notification/index.ts |       quietOperatorAlert = isOperatorNotification(payload.thread_id) |       quietOperatorAlert = false
describe("JOB-622: an admin's quiet hours never drop an operator alert's Slack fallback", () => {
  const sender = read("supabase/functions/send-push-notification/index.ts").replace(/\/\/.*$/gm, "");
  it("an operator alert in quiet hours is not returned early: it is held only after the no-device fallback", () => {
    expect(sender).toMatch(/quietOperatorAlert = isOperatorNotification\(payload\.thread_id\)/);
    const fallback = sender.indexOf("await logOutcome('skipped', 'no_registered_devices')");
    const held = sender.indexOf("if (quietOperatorAlert) return await holdForQuietHours()");
    expect(fallback).toBeGreaterThan(0);
    expect(held).toBeGreaterThan(fallback);
    expect(sender.indexOf("postSlackOpsAlert({")).toBeLessThan(fallback);
  });
});
