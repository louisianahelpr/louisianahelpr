/**
 * Fix queue 12-03, unit Q4-12 (Jobs: crew jobs and repeating jobs). One test per finding, named by its id.
 *
 * @mutate src/lib/seriesMoneyCopy.ts |   if (seriesVisitPaidByHand(visitTotal)) return wordInLang("jw.seriesPaidByHand", SERIES_LATER_VISITS_PAID_BY_HAND); |   if (false) return SERIES_LATER_VISITS_PAID_BY_HAND;
 * @mutate src/lib/format.ts |   const label = days.map((d) => WEEKDAY_LABELS[d] ?? "").filter(Boolean).join(", ") \|\| formatRecurrenceInterval(job.recurrence_interval); |   const label = formatRecurrenceInterval(job.recurrence_interval);
 * @mutate src/components/SosShareButton.tsx |   return (!!job.helper_on_the_way_at \|\| !!job.helper_arrived_at) && | return !!job.helper_arrived_at &&
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |         if (shows) confirmConsequential(message); |         if (shows) toast.success(message);
 * @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx | wordInLang("jw.crewLeave", "Leave crew") | "Cancel job"
 * @mutate src/pages/jobs/jobPage/crewMemberFace.ts |       return take("Accept my spot", "crew_confirm"); |       return null;
 * @mutate src/components/job-card/primaryPhotoAsk.ts |   if (args.step === "on_site") return args.beforeCount === 0 ? "before" : null; |   if (args.step === "on_site") return null;
 * @mutate src/components/job-card/activityFilters.ts |   if (j.status === "completed") return seriesHasFutureVisit(j, now) ? "scheduled" : "done"; |   if (j.status === "completed") return "done";
 * @mutate src/index.css | [data-job-face-meta] .job-cat-label { padding: 0; } | [data-job-face-meta] .job-cat-label { }
 * @mutate src/components/job-card/ActivityEmptyState.tsx |   const bucketEmpty = isTrulyEmpty && isPosted && !hasSearch && statusFilter === "done"; |   const bucketEmpty = false;
 * @mutate src/components/job-card/ActivityEmptyState.tsx |   const quotesEmpty = isPosted && isTrulyEmpty && !hasSearch && noQuoteRequests; |   const quotesEmpty = false;
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));

import { seriesMoneySentence, seriesVisitPaidByHand } from "@/lib/seriesMoneyCopy";
import { CheckoutBudgetLine } from "@/components/postjob/CheckoutBudgetLine";
import { seriesSummary } from "@/lib/format";
import { buildJobInsertPayload, type BuildJobInsertPayloadInput } from "@/pages/post-job/jobSubmitHelpers";
import { sosOffered, sosSupportPath } from "@/components/SosShareButton";
import { crewMemberFace, takeCrewFaceRequest } from "@/pages/jobs/jobPage/crewMemberFace";
import { crewPrimaryPhotoAsk, primaryPhotoAsk } from "@/components/job-card/primaryPhotoAsk";
import { postedActivityBucket } from "@/components/job-card/activityFilters";
import { seriesHasFutureVisit } from "@/lib/recurringSchedule";
import { CREW_TODAY_LINE } from "@/lib/anyTimeThatDay";
import { ActivityEmptyState } from "@/components/job-card/ActivityEmptyState";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enCardLines } from "@/lib/i18n/enCardLines";
import { esCardLines } from "@/lib/i18n/esCardLines";
import type { CrewSlot } from "@/lib/crewLifecycle";

const ROOT = resolve(__dirname, "../../..");
const read = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

describe("Q4-12: crew jobs and repeating jobs", () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-03T15:00:00Z")); });
  afterAll(() => { vi.useRealTimers(); });

  it("JOB-506 / FTU-0398: a $300+ visit says it is paid by hand, a smaller one keeps the saved-card words", () => {
    expect(seriesMoneySentence(400, 4)).toBe(
      "$400 a visit · 4 visits. Visits this size are paid one at a time: we'll ask you to tap Pay a few days before each one.",
    );
    expect(seriesMoneySentence(40, 4)).toBe("$40 a visit · 4 visits. Each later visit is charged to your saved card about 3 days before it.");
    // The threshold is the charge cron's (THREE_D_SECURE_MIN_CENTS), on the visit's TOTAL, not its budget.
    expect(seriesVisitPaidByHand(299.99)).toBe(false);
    expect(seriesVisitPaidByHand(300)).toBe(true);
    expect(seriesMoneySentence(280, 4, false, 305)).toMatch(/tap Pay/);
    // Review's line reads the per-visit total it is handed.
    const { unmount } = render(
      <CheckoutBudgetLine budgetNum={280} totalWithTax={280} hasGift={false} giftAppliedAmount={0} isUrgent={false}
        urgentFeeNum={0} onboardingFeeAmount={0} visitCount={4} visitTotal={305} />,
    );
    expect(document.body.textContent).toContain("The total is for the first visit; visits this size are paid one at a time");
    expect(document.body.textContent).not.toContain("charged to your saved card");
    unmount();
    // The posted card's strip says the next visit needs their OK, never "next funds", at that size.
    expect(read("src/pages/posts/PostedJobSeriesControls.tsx")).toMatch(/paidByHand=\{seriesVisitPaidByHand\(budget\)\}/);
    expect(read("src/pages/posts/SeriesStrip.tsx")).toMatch(/paidByHand\s*\?\s*` · \$\{wordInLang\("jw\.seriesNeedsOk"/);
    expect(read("src/components/postjob/CheckoutStep.tsx")).toMatch(/visitTotal=\{budgetNum \+ customerFeeAmount \+ \(salesTax \?\? 0\)\}/);
  });

  it("JOB-517: a Mon/Wed/Fri series names its days, not \"Weekly\", and the post stops writing the interval word", () => {
    // Mon Dec 7 2026 start, Mon/Wed/Fri for 4 weeks.
    expect(seriesSummary({ date_needed: "2026-12-07", recurrence_interval: "weekly", recurrence_days: [1, 3, 5], recurrence_weeks: 4 }))
      .toBe("Mon, Wed, Fri · 12 visits until Jan 1, 2027");
    expect(read("src/components/series/JobSeriesCardControls.tsx")).toMatch(/\{seriesSummary\(job\) \?\?/);
    const base: BuildJobInsertPayloadInput = {
      userId: "u1", businessId: null, title: "Clean", description: "x", category: "cleaning", streetAddress: "1 Main St",
      city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge", dateNeeded: "2026-12-07",
      startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "100", materialsNote: null,
      isRecurring: true, recurrenceInterval: "weekly", recurrenceEndDate: "", recurrenceDays: [1, 3, 5], recurrenceWeeks: 4,
      isGroupJob: false, helpersNeeded: "2", isUrgent: false, urgentFee: "5", salesTaxRate: 0, offerToHelperId: null,
    };
    expect((buildJobInsertPayload(base) as Record<string, unknown>).recurrence_interval).toBeNull();
  });

  it("JOB-265: SOS is offered from \"I'm on my way\", and Talk to Helpr names the job", () => {
    expect(sosOffered({ helper_on_the_way_at: "2026-12-03T14:00:00Z" })).toBe(true);
    expect(sosOffered({ helper_arrived_at: "2026-12-03T14:00:00Z" })).toBe(true);
    expect(sosOffered({ helper_on_the_way_at: "2026-12-03T14:00:00Z", helper_completed_at: "2026-12-03T15:00:00Z" })).toBe(false);
    expect(sosOffered({})).toBe(false);
    const url = new URL(sosSupportPath("1a2b3c4d-0000-0000-0000-000000000000"), "https://x.test");
    expect(url.searchParams.get("topic")).toBe("message");
    expect(url.searchParams.get("subject")).toBe("Help with job #1a2b3c4d");
    // The on-the-way card carries the SOS chip (it sits in More with Report a problem).
    expect(read("src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx")).toMatch(/reportChip,\s*sosChip,/);
    expect(read("src/pages/jobs/jobPage/useHelprSos.tsx")).toMatch(/helper_on_the_way_at\?: string \| null/);
  });

  it("JOB-507: the arrival verdict and the Done result reach the screen (confirmConsequential), not the silenced toast.success", () => {
    const src = read("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(src).toMatch(/if \(shows\) confirmConsequential\(message\);/);
    expect(src).toMatch(/return arrivalVerdictMessage\(verdict\);\s*\}, true\);/);
    expect(src).toMatch(/: "Your part is done\.";\s*\}, true\);/);
  });

  it("JOB-514: an accepted crew member's leave chip says Leave crew, not Cancel job", () => {
    const src = read("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(src).toMatch(/label=\{step === "confirm" \? "Can't make it" : wordInLang\("jw\.crewLeave", "Leave crew"\)\}/);
    expect(src).not.toMatch(/: "Cancel job"\}/);
    expect(enJobWorking["jw.crewLeave"]).toBe("Leave crew");
    expect(esJobWorking["jw.crewLeave"]).toBeTruthy();
  });

  it("JOB-515: an offered seat's page button is Accept my spot, and the card takes it", () => {
    const slot: CrewSlot = {
      id: "s1", job_id: "j-515", helper_id: "h1", status: "offered", helper_confirmed_at: null, helper_on_the_way_at: null,
      helper_arrived_at: null, helper_arrival_verified_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null,
      helper_completed_at: null, proof_before_urls: null, proof_after_urls: null,
    };
    const open = vi.fn();
    const face = crewMemberFace("j-515", slot, { status: "open" }, open);
    expect(face?.label).toBe("Accept my spot");
    face!.onClick();
    expect(open).toHaveBeenCalled();
    expect(takeCrewFaceRequest("j-515", slot, { status: "open" })).toBe("crew_confirm");
    expect(read("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx")).toMatch(/if \(taken === "crew_confirm"\) void onConfirm\(\);/);
    expect(read("src/pages/jobs/jobPage/hiredHelprFace.ts")).toMatch(/wordInLang\("jw\.crewOpenCard", "Open your crew card"\)/);
    expect(CREW_TODAY_LINE).toBe("It's today. Open your crew card and tap I'm on my way when you leave");
    expect(enCardLines["cl.crewToday"]).toBe(CREW_TODAY_LINE);
    expect(esCardLines["cl.crewToday"]).not.toBe(CREW_TODAY_LINE);
    expect(read("src/components/job-card/jobStatusLine.ts")).toMatch(/inLang\("cl\.crewToday", CREW_TODAY_LINE\)/);
  });

  it("FTU-0537: a crew member's owed photo is the row's primary, read off their own photos", () => {
    expect(crewPrimaryPhotoAsk({ step: "on_site", beforeCount: 0, afterCount: 0 })).toBe("before");
    expect(crewPrimaryPhotoAsk({ step: "working", beforeCount: 1, afterCount: 0 })).toBe("after");
    expect(crewPrimaryPhotoAsk({ step: "working", beforeCount: 0, afterCount: 1 })).toBe("before");
    expect(crewPrimaryPhotoAsk({ step: "working", beforeCount: 1, afterCount: 1 })).toBeNull();
    // The single-Helpr rule is unchanged: a crew there is still null (the job's columns belong to nobody on a crew).
    expect(primaryPhotoAsk({ crew: true, step: "on_site", beforeCount: 0, afterCount: 0 })).toBeNull();
    const card = read("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(card).toMatch(/step === "awaiting_poster" \|\| \(step === "finish" && !proofOk\) \? \(\s*<HelperPhotoAsk[^>]*mode="primary"/);
    expect(read("src/pages/jobs/appliedJobCard/steps/HelperPhotoAsk.tsx")).toMatch(/crew\s*\?\s*crewPrimaryPhotoAsk\(/);
  });

  it("JOB-523: a running series parent stays under Scheduled after visit 1, keeps its money line, and the poster's page can end it", () => {
    const parent = {
      status: "completed", parent_job_id: null, date_needed: "2026-11-30", recurrence_days: [1], recurrence_weeks: 4,
      series_ended_on: null, helper_id: "h1", helper_completed_at: "2026-11-30T18:00:00Z", poster_completed_at: "2026-11-30T19:00:00Z",
    };
    const now = new Date("2026-12-03T15:00:00Z");
    expect(seriesHasFutureVisit(parent, now)).toBe(true);
    expect(postedActivityBucket(parent, 0, now)).toBe("scheduled");
    expect(postedActivityBucket({ ...parent, series_ended_on: "2026-12-01" }, 0, now)).toBe("done");
    expect(postedActivityBucket({ ...parent, recurrence_days: null }, 0, now)).toBe("done");
    // Past the last visit (Dec 21), it is done.
    expect(postedActivityBucket(parent, 0, new Date("2026-12-22T15:00:00Z"))).toBe("done");
    expect(read("src/pages/posts/PostedJobSeriesControls.tsx")).toMatch(/const running = !job\.series_ended_on && job\.status !== "cancelled" && seriesHasFutureVisit\(job\);/);
    const page = read("src/pages/jobs/jobPage/HiredSeriesSection.tsx");
    expect(page).toMatch(/<EndSeriesControl[^>]*mode="end"/);
    expect(page).toMatch(/seriesMoneySentence\(job\.budget, visits/);
  });

  it("V-126: the card face's category label has no indent or drop", () => {
    const css = readFileSync(resolve(ROOT, "src/index.css"), "utf8");
    const rules = [...css.matchAll(/\[data-job-face-meta\] \.job-cat-label \{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.some((r) => /padding:\s*0\s*;/.test(r))).toBe(true);
    expect(read("src/components/job/JobFaceMeta.tsx")).toMatch(/data-job-face-meta=""/);
  });

  it("V-130: an empty Done link names Done, says how jobs get there, and sends a Helpr to the jobs they did", () => {
    const go = vi.fn();
    const { unmount } = render(
      <ActivityEmptyState tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={3} statusFilter="done"
        hasSearch={false} onRetry={() => {}} onNavigate={go} />,
    );
    expect(screen.getByText("No finished jobs yet")).toBeTruthy();
    expect(screen.getByText("Jobs move here once they're marked done.")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Nothing posted yet");
    fireEvent.click(screen.getByRole("button", { name: "See jobs you've done" }));
    expect(go).toHaveBeenCalledWith("/jobs?tab=working&filter=done");
    unmount();
  });

  it("V-132: no posts and no quote requests draw ONE empty state, not two", () => {
    const { unmount } = render(
      <ActivityEmptyState tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all"
        hasSearch={false} onRetry={() => {}} onNavigate={() => {}} noQuoteRequests />,
    );
    expect(screen.getByText("Nothing here yet")).toBeTruthy();
    expect(screen.getByText(/Not sure what to pay\? Pick Get quotes on the Budget step\./)).toBeTruthy();
    unmount();
    expect(read("src/components/quotes/JobListQuotes.tsx")).toMatch(/if \(!focus\) return null;\s*if \(postedEmpty\) return null;/);
    expect(read("src/components/job-card/JobListPage.tsx")).toMatch(/postedEmpty=\{tab === "posted" && postedCounts\.all === 0\}/);
    expect(enJobWorking["jw.emptyQuotesTitle"]).toBe("Nothing here yet");
    expect(esJobWorking["jw.emptyQuotesTitle"]).toBeTruthy();
  });
});
