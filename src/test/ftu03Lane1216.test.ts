/**
 * Audit lane ftu-03 (12-16): small wiring fixes, read from the source with comments blanked.
 *
 * FTU-0335: a withdraw that worked closed the sheet with nothing said, and the sheet never said the poster is told.
 * @mutate src/pages/jobs/AppliedJobsTab.tsx |     confirmConsequential(`Withdrawn from "${jobTitle}"`); |     void jobTitle;
 * @mutate src/pages/jobs/AppliedJobsTab.tsx | {`${withdrawTarget?.posterFirst \|\| "The person who posted it"} will see that you withdrew.`} |
 * FTU-0340: a declined direct offer showed no toast (an application decline toasts "Offer declined").
 * @mutate src/components/job-card/activityActions/useOfferHandlers.ts |       toast("Offer declined");\n      await refresh(); |       await refresh();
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
    const failure = confirm.indexOf("Couldn't withdraw that one");
    const success = confirm.indexOf('confirmConsequential(`Withdrawn from "${jobTitle}"`)');
    expect(failure).toBeGreaterThan(0);
    expect(success).toBeGreaterThan(failure);
  });

  it("the sheet says the poster will see it, by first name when known", () => {
    expect(src("src/pages/jobs/AppliedJobsTab.tsx")).toContain('<p data-withdraw-tells-poster="" className="mt-2 text-ds-14 text-muted-foreground">{`${withdrawTarget?.posterFirst || "The person who posted it"} will see that you withdrew.`}</p>');
    expect(src("src/pages/jobs/appliedJobCard/HelperPendingActions.tsx")).toContain('posterFirst: (app.posterName ?? "").split(" ")[0] || null');
  });
});

describe("FTU-0340: a declined direct offer is confirmed with a toast", () => {
  it("respondToDirectOffer's decline branch toasts Offer declined", () => {
    const h = src("src/components/job-card/activityActions/useOfferHandlers.ts");
    const fn = h.slice(h.indexOf("const respondToDirectOffer"), h.indexOf("const afterAccepted"));
    const elseBranch = fn.slice(fn.lastIndexOf("} else {"));
    expect(elseBranch).toContain('toast("Offer declined")');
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

// FTU-0360: the bare figure on a series or crew job had no unit anywhere near it.
// @mutate src/components/dashboard/JobDetailDialog.tsx |                 {` · ${wordInLang("jw.payPerVisit", "pay is per visit")}`} |
// @mutate src/pages/jobs/jobPage/JobPage.tsx | {`${seriesSummary(job)} · ${t("jw.payPerVisit")}`} | {seriesSummary(job)}
// @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx |                 sub: wordInLang("jw.payPerPerson", "pay is per person"), |                 sub: null,
describe("FTU-0360: series and crew pay say their unit", () => {
  it("the sheet's series chip and the page's Visits row say pay is per visit; the crew tile says per person", () => {
    expect(src("src/components/dashboard/JobDetailDialog.tsx")).toContain('{` · ${wordInLang("jw.payPerVisit", "pay is per visit")}`}');
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain('{`${seriesSummary(job)} · ${t("jw.payPerVisit")}`}');
    expect(src("src/components/dashboard/jobDetailDialog/JobStatTiles.tsx")).toContain('sub: wordInLang("jw.payPerPerson", "pay is per person"),');
  });
});

// FTU-0331: the hired ID notice never said what happens if the check isn't done in time.
// @mutate supabase/functions/_shared/payoutSetupReminder.ts |  If it isn't done 24 hours ahead of the start, the person who posted it is told and can book someone else.` | `
describe("FTU-0331: the hired ID notice says the 24-hour deadline", () => {
  it("hired and before-start notices name the consequence; the money notice does not", async () => {
    const { identityReminderCopy } = await import("../../supabase/functions/_shared/payoutSetupReminder");
    for (const stage of ["hired", "day1"] as const) {
      expect(identityReminderCopy(stage, "Rake leaves").message).toContain("If it isn't done 24 hours ahead of the start, the person who posted it is told and can book someone else.");
    }
    expect(identityReminderCopy("money", "Rake leaves").message).not.toContain("24 hours");
  });
});
