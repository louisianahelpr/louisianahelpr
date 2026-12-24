/**
 * Audit lane ftu-03 (12-16): small wiring fixes, read from the source with comments blanked.
 *
 * FTU-0335: a withdraw that worked closed the sheet with nothing said, and the sheet never said the poster is told.
 * On the merged jobs train the toast is JOB-227's (confirmConsequential naming the job) and the sheet's line is
 * JOB-138's, which names the poster by first name when the card knows it.
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |     if (title) confirmConsequential(wordInLang("jw.withdrawnFrom", `Withdrawn from ${title}.`, { title })); |     void title;
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |             {withdrawTarget?.posterFirst\n              ? | {false\n              ?
 * FTU-0340: a declined direct offer showed no toast (an application decline toasts "Offer declined"). The jobs
 * train's JOB-189 toast says it in words: "Offer declined. No strike."
 * @mutate src/components/job-card/activityActions/useOfferHandlers.ts |       toast("Offer declined. No strike."); | 
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));

describe("FTU-0335: withdrawing says it worked and who is told", () => {
  it("the success path toasts the job's title, after the delete is confirmed", () => {
    const tab = src("src/pages/jobs/AppliedJobsTab.tsx");
    const confirm = tab.slice(tab.indexOf("const confirmWithdraw"), tab.indexOf("const handleAddAttachment"));
    const failure = confirm.indexOf("Couldn’t withdraw that one");
    const success = confirm.indexOf('confirmConsequential(wordInLang("jw.withdrawnFrom", `Withdrawn from ${title}.`, { title }))');
    expect(failure).toBeGreaterThan(0);
    expect(success).toBeGreaterThan(failure);
  });

  it("the sheet says the poster will see it, by first name when known", () => {
    const tab = src("src/pages/jobs/AppliedJobsTab.tsx");
    expect(tab).toContain('wordInLang("jw.withdrawWhatNamed", `${withdrawTarget.posterFirst} gets a notice that you withdrew. You can apply again while the job is open.`, { name: withdrawTarget.posterFirst })');
    expect(tab).toContain('wordInLang("jw.withdrawWhat", "The person who posted it gets a notice that you withdrew.');
    // The named line shows whenever the name is known; the other line is only the fallback.
    expect(tab.replace(/\s+/g, " ")).toContain('{withdrawTarget?.posterFirst ? wordInLang("jw.withdrawWhatNamed",');
    expect(src("src/pages/jobs/appliedJobCard/HelperPendingActions.tsx")).toContain('posterFirst: (app.posterName ?? "").split(" ")[0] || null');
  });
});

describe("FTU-0340: a declined direct offer is confirmed with a toast", () => {
  it("respondToDirectOffer's decline branch toasts Offer declined", () => {
    const h = src("src/components/job-card/activityActions/useOfferHandlers.ts");
    const fn = h.slice(h.indexOf("const respondToDirectOffer"), h.indexOf("const afterAccepted"));
    const elseBranch = fn.slice(fn.lastIndexOf("} else {"));
    expect(elseBranch).toContain('toast("Offer declined. No strike.")');
  });
});

// FTU-0334: the "Seen Dec 2" chip was text-ds-10, below the app's 11px chip tier.
// @mutate src/pages/jobs/appliedJobCard/HelperPendingActions.tsx | className="flex items-center gap-1 text-ds-11 font-medium" | className="flex items-center gap-1 text-ds-10 font-medium"
describe("FTU-0334: the Seen chip is at the chip tier", () => {
  it("uses text-ds-11", () => {
    const s = src("src/pages/jobs/appliedJobCard/HelperPendingActions.tsx");
    const chip = s.slice(s.indexOf("viewedApp.poster_viewed_at && ("), s.indexOf("Seen {formatShortDate"));
    expect(chip).toContain("text-ds-11");
    expect(chip).not.toContain("text-ds-10");
  });
});

// FTU-0360: the bare figure on a series or crew job had no unit anywhere near it. The crew tile's unit is the jobs
// train's JOB-519 "Pay is split" (JobStatTiles.test.tsx); this lane keeps the series' "pay is per visit".
// @mutate src/components/dashboard/JobDetailDialog.tsx |                 {` · ${wordInLang("jw.payPerVisit", "pay is per visit")}`} |
// @mutate src/pages/jobs/jobPage/JobPage.tsx | {`${seriesSummary(job)} · ${t("jw.payPerVisit")}`} | {seriesSummary(job)}
describe("FTU-0360: series pay says its unit", () => {
  it("the sheet's series chip and the page's Visits row say pay is per visit", () => {
    expect(src("src/components/dashboard/JobDetailDialog.tsx")).toContain('{` · ${wordInLang("jw.payPerVisit", "pay is per visit")}`}');
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain('{`${seriesSummary(job)} · ${t("jw.payPerVisit")}`}');
  });
});

// FTU-0331: the hired ID notice never said what happens if the check isn't done in time.
// @mutate supabase/functions/_shared/payoutSetupReminder.ts |  If it isn't done 24 hours ahead of the start, the person who posted it is told and can book someone else.` | `
describe("FTU-0331: the hired ID notice says the 24-hour deadline", () => {
  it("hired and before-start notices name the consequence; the money notice does not", async () => {
    const { identityReminderCopy } = await import("../../supabase/functions/_shared/payoutSetupReminder");
    expect(new Set((["hired", "day1", "money"] as const).map((stage) => identityReminderCopy(stage, "Rake leaves").message)).size).toBeGreaterThan(1);
    for (const stage of ["hired", "day1"] as const) {
      expect(identityReminderCopy(stage, "Rake leaves").message).toContain("If it isn't done 24 hours ahead of the start, the person who posted it is told and can book someone else.");
    }
    expect(identityReminderCopy("money", "Rake leaves").message).not.toContain("24 hours");
  });
});
