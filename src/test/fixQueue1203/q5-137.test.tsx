/**
 * Fix queue 12-03, Q5-137 + Q5-134 (Jobs: SubmittedStep, PostedJobsTab, InProgressStep; enOffer, AiJobBuilder,
 * CheckoutGlanceCard). One test per finding, named by its id; copy-only findings share one.
 *
 * @mutate src/pages/jobs/appliedJobCard/steps/SubmittedStep.tsx |       primaryChipKey="message" |       primaryChipKey={undefined}
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx |     noShowReportOpen(job.date_needed, job.start_time); |     true;
 * @mutate src/pages/posts/postedJobCard/PostedJobActions.tsx |       setCompletionStartMode("revision"); setSheetOpen(true);\n    }, |     },
 * @mutate src/lib/cancelRefundCopy.ts |   if (typeof args.backToYouCents === "number" && args.backToYouCents > 0) { |   if (false) {
 * @mutate src/pages/home/Dashboard.tsx |     && isLockedOut(banStatus, |     && true \|\| isLockedOut(banStatus,
 * @mutate src/pages/post-job/EntryChoice.tsx |                   .then((clean) => form.addPrefillImages([clean])) |                   .then(() => undefined)
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { PostedJobDetails } from "@/pages/posts/postedJobCard/PostedJobDetails";
import { ApplicantPrivateNote } from "@/pages/posts/postedJobs/applicantsPanel/ApplicantPrivateNote";
import { notShownLine } from "@/pages/posts/postedJobCard/steps/YourReviewDialog";
import { titleFromSearch } from "@/components/postjob/JobCategoryGroups";
import { CREDENTIAL_TIER_CATEGORIES } from "@/components/postjob/detailsSection/detailsSectionConstants";
import { cancelRefundToast } from "@/lib/cancelRefundCopy";
import { jobShareContent } from "@/lib/jobShareContent";
import { offJobNotice } from "@/lib/offJobGate";
import { recipientRestrictedNotice } from "@/lib/recipientGate";
import { enOffer } from "@/lib/i18n/enOffer";
import { esOffer } from "@/lib/i18n/esOffer";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { es } from "@/lib/i18n/es";

afterEach(cleanup);

const code = (path: string) => blankComments(readFileSync(path, "utf8"));

describe("Q5-137", () => {
  it("FTU-0550: the submitted card's row leads with Message the poster, More beside it", () => {
    const src = code("src/pages/jobs/appliedJobCard/steps/SubmittedStep.tsx");
    expect(src).toMatch(/primary=\{\s*<JobStepPrimaryButton/);
    expect(src).toMatch(/primaryChipKey="message"/);
  });

  it("FTU-1754: the marked-done card names the 24-hour deadline once, with no second countdown", () => {
    const src = code("src/pages/jobs/appliedJobCard/steps/SubmittedStep.tsx");
    expect(src).not.toMatch(/<DeadlineCountdown/);
    expect(src).not.toMatch(/haven't answered within/);
    expect(src).toContain("If they don't answer by then, Helpr support steps in.");
  });

  it("FTU-0263 / FTU-0412: no dead 'No posts yet in this view' card, and no pointer to a filter button that is gone", () => {
    const src = code("src/pages/posts/PostedJobsTab.tsx");
    expect(src).not.toMatch(/No posts yet in this view/);
    expect(src).not.toMatch(/filter button/);
    expect(src).not.toMatch(/jobs\.length === 0/);
  });

  it("FTU-0264: the poster's own description reads at body size, not 11px grey", () => {
    render(<PostedJobDetails description="Mow the front and back" notes={null} photos={[]} />);
    const p = screen.getByText("Mow the front and back");
    expect(p.className).toMatch(/text-ds-14/);
    expect(p.className).toMatch(/text-foreground/);
    expect(p.className).not.toMatch(/text-ds-11|text-muted-foreground/);
  });

  it("FTU-0401: the open card keeps 'Something's not right' one tap away (More), opening the fix form", () => {
    const step = code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(step).toMatch(/showApprove && !job\.poster_completed_at && openRevisionSheet && !onJobPage \?/);
    expect(step).toMatch(/label=\{wordInLang\("jp\.notRight", "Something's not right"\)\}/);
    const actions = code("src/pages/posts/postedJobCard/PostedJobActions.tsx");
    // JOB-496: a crew goes to the problem report first; everyone else opens the fix form.
    expect(actions).toMatch(/openRevisionSheet: \(\) => \{[\s\S]{0,200}?setCompletionStartMode\("revision"\); setSheetOpen\(true\);\s*\},/);
  });

  it("FTU-0402: the no-show chip opens on the same clock as the report (start + 30 min)", () => {
    const step = code("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(step).toMatch(/noShowReportOpen\(job\.date_needed, job\.start_time\)/);
    expect(step).not.toMatch(/hasJobStarted\(/);
  });

  it("FTU-0437: 'Not shown yet' says when, and the Helpr can read the review they left", () => {
    expect(notShownLine("Andre", "2026-12-10T18:00:00Z")).toBe("Andre sees it once they review you, or on Thu, Dec 10.");
    expect(notShownLine("your Helpr", null)).toBe("Not shown to your Helpr yet.");
    const bands = code("src/pages/jobs/appliedJobCard/HelperDoneBands.tsx");
    expect(bands).toMatch(/label=\{wordInLang\("jw\.seeYourReview", "See your review"\)\}/);
    expect(bands).toMatch(/<YourReviewDialog/);
    expect(bands).not.toMatch(/label="Reviewed"/);
  });

  it("FTU-0262: the private note says it stays on this device", () => {
    render(<ApplicantPrivateNote editing note="" draft="" setDraft={() => {}} onSave={() => {}} onCancel={() => {}} onEdit={() => {}} />);
    expect(screen.getByLabelText("Private note: only you see this, on this device")).toBeTruthy();
  });

  it("FTU-0255: the desktop applicants table has no 'At your price' column", () => {
    const src = code("src/pages/posts/postedJobs/applicantsPanel/ApplicantsDesktopTable.tsx");
    expect(src).not.toMatch(/At your price/);
    expect(src).not.toMatch(/>Price</);
  });

  it("FTU-0253: the applicants empty state names the town, and reads right at 1", () => {
    const src = code("src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx");
    expect(src).toMatch(/const where = getCity\(selectedJob\.location \?\? ""\) \|\| "you";/);
    expect(src).toMatch(/daysUp === 1 \? "a day"/);
    expect(src).toMatch(/n === 1 \? "1 person has"/);
    expect(src).not.toMatch(/up \$\{daysUp\} days/);
    expect(src).not.toMatch(/\$\{views\} Helprs have opened/);
  });

  it("FTU-1718: the AI builder no longer writes 'The person who posted this job asks that'", () => {
    const src = readFileSync("supabase/functions/ai-job-builder/index.ts", "utf8");
    expect(src).not.toMatch(/the person who posted the job is "the person who posted this job"/);
    expect(src).toMatch(/write any request as a plain instruction\s+to the Helpr/);
  });
});

describe("Q5-134", () => {
  it("FTU-0315 / FTU-1720: the AI builder's photo lands in the job's photos, and the box fits its placeholder", () => {
    const builder = code("src/components/postjob/AiJobBuilder.tsx");
    expect(builder).toMatch(/onGenerated: \(job: AiGeneratedJob, photo\?: File\) => void/);
    expect(builder).toMatch(/if \(photo\) onGenerated\(data as AiGeneratedJob, photo\)/);
    expect(builder).toMatch(/rows=\{5\}/);
    const entry = code("src/pages/post-job/EntryChoice.tsx");
    expect(entry).toMatch(/onGenerated=\{\(job, photo\) =>/);
    expect(entry).toMatch(/compressImage\(photo, 1920, 0\.8\)\s*\.then\(\(clean\) => form\.addPrefillImages\(\[clean\]\)\)/);
  });

  it("FTU-0296: Review shows who can apply, photo proof, crew and pets when they are set", () => {
    const card = code("src/components/postjob/CheckoutGlanceCard.tsx");
    for (const k of ["postJob.f.row.whoApplies", "postJob.f.row.photoProof", "postJob.f.row.crew", "postJob.f.row.pets"]) expect(card).toContain(k);
    expect(code("src/components/postjob/CheckoutStep.tsx")).toMatch(/crewSize=\{isGroupJob \? helpersNeeded : 1\}/);
    expect(code("src/pages/post-job/CheckoutStepView.tsx")).toMatch(/credentialTier=\{form\.credentialTier\}/);
    expect(enPostJob["postJob.f.whoLicensedInsured"]).toBe("Licensed + Insured");
    expect(es["postJob.f.whoLicensedInsured"]).toBe("Con licencia y seguro");
  });

  it("FTU-0295: the photo picker leads the Details fold", () => {
    const src = code("src/components/postjob/DetailsSection.tsx");
    expect(src.indexOf("<PhotoUpload")).toBeGreaterThan(0);
    expect(src.indexOf("<PhotoUpload")).toBeLessThan(src.indexOf("<PhotoProofToggle"));
  });

  it("FTU-0294: what was typed in the search becomes the empty title", () => {
    expect(titleFromSearch("  wash my   driveway ")).toBe("Wash my driveway");
    expect(titleFromSearch("")).toBe("");
    const long = "pressure wash the whole driveway and the back patio and the side walk too please";
    const t = titleFromSearch(long);
    expect(t.endsWith(" ")).toBe(false);
    expect(long.toLowerCase().startsWith(t.toLowerCase())).toBe(true);
    const src = code("src/components/postjob/JobCategoryGroups.tsx");
    expect(src).toMatch(/matches\.map\(matchTile\)/);
    expect(code("src/pages/post-job/FormStep.tsx")).toMatch(/title=\{form\.title\}/);
  });

  it("FTU-0307: the photo grid says photos move and marks the cover", () => {
    const src = code("src/components/postjob/detailsSection/PhotoReorderGrid.tsx");
    expect(src).toMatch(/data-photo-reorder-hint/);
    expect(src).toMatch(/i === 0 \? \(\s*<span\s+data-photo-cover=""/);
    expect(enPostJob["postJob.photos.reorderHint"]).toBe("Hold and drag to reorder. The first photo is your cover.");
    expect(es["postJob.photos.cover"]).toBe("Portada");
  });

  it("FTU-0310: Assembly does not ask for a licence tier", () => {
    expect(CREDENTIAL_TIER_CATEGORIES.has("assembly")).toBe(false);
    expect(CREDENTIAL_TIER_CATEGORIES.has("electrical")).toBe(true);
  });

  it("FTU-0449: review sort icons are not alphabet icons", () => {
    const src = code("src/components/profile/ReviewsTab.tsx");
    expect(src).not.toMatch(/ArrowDownAZ|ArrowUpAZ/);
    expect(src).toMatch(/ArrowDownWideNarrow/);
  });

  it("FTU-0396: the cancel toast says the exact amount the dialog showed", () => {
    const base = { wasFunded: true, appliedFee: 12.5, flatModel: true, keptFeeSentence: "" };
    expect(cancelRefundToast({ ...base, backToYouCents: 4750 })).toBe("Job cancelled. $47.50 comes back to your card within the hour.");
    // Unknown amount: the old line stays.
    expect(cancelRefundToast({ ...base, backToYouCents: null })).toMatch(/most of the rest of your payment/);
    // A held card keeps its own line.
    expect(cancelRefundToast({ ...base, cardHeld: true, backToYouCents: 4750 })).toMatch(/hold on it is let go/);
    expect(code("src/components/CancellationDialog.tsx")).toMatch(/crew: !!crew, backToYouCents \}\)/);
  });

  it("FTU-1726: the shared job link says Louisiana Helpr", () => {
    expect(jobShareContent({ id: "j", title: "Help" }).text).toBe("Help · Louisiana\n\nApply on Louisiana Helpr:");
  });

  it("FTU-0483 / FTU-0787 / FTU-1068 / FTU-0792: plain notices and offer words, in English and Spanish", () => {
    expect(offJobNotice("self")).toBe("You're no longer on this job, so this chat is closed. You can still read it.");
    expect(recipientRestrictedNotice(false)).toBe("Only the person who posted this job can start chats with applicants. You can still read everything here.");
    expect(code("src/components/messages/chatView/ChatComposer.tsx")).toMatch(/offJobState === "self" && \(\s*<Link to="\/jobs"/);
    expect(esMessages["msg.offJob.browse"]).toBe("Ver trabajos");
    expect(enMessages["msg.offJob.browse"]).toBe("Browse jobs");
    expect(enOffer["offer.atMost"]).toMatch(/^That's the most you'd pay \{phrase\}\./);
    expect(enOffer["osw.answer"]).not.toMatch(/counter/);
    expect(enOffer["osw.letKnow"]).toMatch(/Declutter › Buying/);
    expect(esOffer["osw.letKnow"]).toMatch(/Declutter › Comprando/);
  });

  it("FTU-0365: Jobs' banned screen follows isLockedOut, with plain headings and a support link", () => {
    expect(code("src/pages/home/Dashboard.tsx")).toMatch(/&& isLockedOut\(banStatus,/);
    const screenSrc = code("src/components/dashboard/DashboardBlockedScreen.tsx");
    expect(screenSrc).toMatch(/"Account banned" : "Account suspended"/);
    expect(screenSrc).not.toMatch(/Permanently banned/);
    expect(screenSrc).toMatch(/<Link to="\/support"/);
  });
});
