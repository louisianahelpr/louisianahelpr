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
 * @mutate src/pages/posts/PostedJobSeriesControls.tsx |   const visitTotal = seriesVisitTotal(job); |   const visitTotal = budget;
 * @mutate src/lib/seriesMoneyCopy.ts |   const taxCents = stampedCents(job.sales_tax_amount) ?? 0; |   const taxCents = 0;
 * @mutate src/components/job-card/jobStatusLine.ts |   const firstVisitDone = job.status === "completed" && bucket === "scheduled" && !copy.eyebrow; |   const firstVisitDone = false;
 * @mutate src/components/job-card/ActivityEmptyState.tsx |           bucketEmpty && workingDoneCount > 0 ? ( |           bucketEmpty && appliedAppsCount > 0 ? (
 * @mutate src/components/job-card/jobStatusLine.ts | suffix: id === "cancelled" ? cancelledSuffix(job, progress?.refund) : overdueAge(id, job, now), | suffix: id === "cancelled" ? cancelledSuffix(job, progress?.refund) : null,
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
// FTU-0398: the posted card's strip is captured, not drawn (it reads the network); the visit dates likewise.
const stripProps = vi.hoisted(() => ({ last: null as null | { paidByHand?: boolean } }));
vi.mock("@/pages/posts/SeriesStrip", () => ({ SeriesStrip: (p: { paidByHand?: boolean }) => { stripProps.last = p; return null; } }));
/** The strip's last props, read through a call so TypeScript does not narrow it to the null set just before render. */
const lastStrip = () => stripProps.last;
vi.mock("@/components/series/JobSeriesCardControls", () => ({ SeriesDatesForJob: () => null }));

import { seriesMoneySentence, seriesVisitPaidByHand, seriesVisitTotal } from "@/lib/seriesMoneyCopy";
import { posterCardCostFeeCents } from "@/lib/posterFees";
import { PostedJobSeriesControls } from "@/pages/posts/PostedJobSeriesControls";
import { posterStatusLine } from "@/components/job-card/jobStatusLine";
import type { Job } from "@/components/job-card/activityConstants";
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
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2037-12-03T15:00:00Z")); });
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
    expect(read("src/pages/posts/PostedJobSeriesControls.tsx")).toMatch(/paidByHand=\{seriesVisitPaidByHand\(visitTotal\)\}/);
    expect(read("src/pages/posts/SeriesStrip.tsx")).toMatch(/paidByHand\s*\?\s*wordInLang\("jw\.seriesNeedsOkLine"/);
    // JPO-12: one total for the price line and the save-card row.
    expect(read("src/components/postjob/CheckoutStep.tsx")).toContain("const visitTotal = budgetNum + customerFeeAmount + (salesTax ?? 0);");
    expect(read("src/components/postjob/CheckoutStep.tsx")).toContain("visitTotal={visitTotal}");
  });

  it("FTU-0398: the posted card decides pay-by-hand on budget + fee + tax, as Review and the cron do", () => {
    // A $280 budget whose stamped fee and tax take the visit past $300: the cron parks it, so the card says tap Pay.
    const job = {
      id: "s1", title: "Clean the house", status: "open", parent_job_id: null, recurrence_days: [1], recurrence_weeks: 4,
      date_needed: "2037-12-07", series_ended_on: null, budget: 280, customer_fee_amount: 9.06, sales_tax_amount: 26.6,
      recurring_helper_id: "h1", category: "cleaning",
    };
    stripProps.last = null;
    const { unmount } = render(<PostedJobSeriesControls job={job} userId="p1" />);
    const said = document.querySelector("[data-series-money]")?.textContent ?? "";
    expect(said).toContain("tap Pay");
    expect(said).not.toContain("charged to your saved card");
    expect(lastStrip()?.paidByHand).toBe(true);
    unmount();
    // The same budget with a small stamped total keeps the saved-card words, and the strip its "next funds".
    stripProps.last = null;
    const small = render(<PostedJobSeriesControls job={{ ...job, customer_fee_amount: 8.42, sales_tax_amount: 0 }} userId="p1" />);
    expect(document.querySelector("[data-series-money]")?.textContent ?? "").toContain("charged to your saved card");
    expect(lastStrip()?.paidByHand).toBe(false);
    small.unmount();
    // No stamp on the row: the cron's own fee rule (card cost on budget + tax; flat model 0).
    expect(seriesVisitTotal({ budget: 295 })).toBe((29500 + posterCardCostFeeCents(29500, 0)) / 100);
    expect(seriesVisitPaidByHand(seriesVisitTotal({ budget: 295 }))).toBe(true);
    expect(seriesVisitTotal({ budget: 295, helper_fee_flat_cents: 70 })).toBe(295);
    expect(seriesVisitTotal({ budget: 280, customer_fee_amount: 9.06, sales_tax_amount: 26.6 })).toBe(315.66);
    // The poster's job page reads the same total, and selects the columns it needs.
    expect(read("src/pages/jobs/jobPage/HiredSeriesSection.tsx")).toMatch(/seriesMoneySentence\(job\.budget, visits, hasTaxableLine\(job\.category\), seriesVisitTotal\(job\)\)/);
    expect(read("src/pages/jobs/jobPage/useJobPage.ts")).toMatch(/const PARTY_COLUMNS =[^;]*customer_fee_amount, sales_tax_amount, platform_fee_percent/);
  });

  it("JOB-517: a Mon/Wed/Fri series names its days, not \"Weekly\", and the post stops writing the interval word", () => {
    // Mon Dec 7 2037 start, Mon/Wed/Fri for 4 weeks.
    expect(seriesSummary({ date_needed: "2037-12-07", recurrence_interval: "weekly", recurrence_days: [1, 3, 5], recurrence_weeks: 4 }))
      .toBe("Mon, Wed, Fri · 12 visits until Jan 1, 2038");
    expect(read("src/components/series/JobSeriesCardControls.tsx")).toMatch(/\{seriesSummary\(job\) \?\?/);
    const base: BuildJobInsertPayloadInput = {
      userId: "u1", businessId: null, title: "Clean", description: "x", category: "cleaning", streetAddress: "1 Main St",
      city: "Baton Rouge", addrState: "LA", zipCode: "70801", parish: "East Baton Rouge", dateNeeded: "2037-12-07",
      startTime: "09:00", isFlexibleSchedule: false, estimatedHours: "2", budget: "100", materialsNote: null,
      isRecurring: true, recurrenceInterval: "weekly", recurrenceEndDate: "", recurrenceDays: [1, 3, 5], recurrenceWeeks: 4,
      isGroupJob: false, helpersNeeded: "2", isUrgent: false, urgentFee: "5", salesTaxRate: 0, offerToHelperId: null,
    };
    expect((buildJobInsertPayload(base) as Record<string, unknown>).recurrence_interval).toBeNull();
  });

  it("JOB-265: SOS is offered from \"I'm on my way\", and Talk to Helpr names the job", () => {
    expect(sosOffered({ helper_on_the_way_at: "2037-12-03T14:00:00Z" })).toBe(true);
    expect(sosOffered({ helper_arrived_at: "2037-12-03T14:00:00Z" })).toBe(true);
    expect(sosOffered({ helper_on_the_way_at: "2037-12-03T14:00:00Z", helper_completed_at: "2037-12-03T15:00:00Z" })).toBe(false);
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
      status: "completed", parent_job_id: null, date_needed: "2037-11-30", recurrence_days: [1], recurrence_weeks: 4,
      series_ended_on: null, helper_id: "h1", helper_completed_at: "2037-11-30T18:00:00Z", poster_completed_at: "2037-11-30T19:00:00Z",
    };
    const now = new Date("2037-12-03T15:00:00Z");
    expect(seriesHasFutureVisit(parent, now)).toBe(true);
    expect(postedActivityBucket(parent, 0, now)).toBe("scheduled");
    expect(postedActivityBucket({ ...parent, series_ended_on: "2037-12-01" }, 0, now)).toBe("done");
    expect(postedActivityBucket({ ...parent, recurrence_days: null }, 0, now)).toBe("done");
    // Past the last visit (Dec 21), it is done.
    expect(postedActivityBucket(parent, 0, new Date("2037-12-22T15:00:00Z"))).toBe("done");
    expect(read("src/pages/posts/PostedJobSeriesControls.tsx")).toMatch(/const running = !job\.series_ended_on && job\.status !== "cancelled" && seriesHasFutureVisit\(job\);/);
    const page = read("src/pages/jobs/jobPage/HiredSeriesSection.tsx");
    expect(page).toMatch(/<EndSeriesControl[^>]*mode="end"/);
    expect(page).toMatch(/seriesMoneySentence\(job\.budget, visits/);
    // The card's eyebrow says the first visit is done, not "Scheduled" over a "Done" line.
    const row = { ...parent, id: "p1", title: "Mow", customer_id: "c1", payment_status: "released", budget: 40 } as unknown as Job;
    const running = posterStatusLine(row, 0, now);
    expect(running.eyebrow).toBe("First visit done");
    expect(running.detail).toMatch(/^Done/);
    expect(posterStatusLine({ ...row, series_ended_on: "2037-12-01" } as Job, 0, now).eyebrow).toBe("Done");
    expect(enCardLines["cl.firstVisitDone"]).toBe("First visit done");
    expect(esCardLines["cl.firstVisitDone"]).toBeTruthy();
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
    // Applications that were never hired are no done jobs: no button that opens an empty Working > Done.
    expect(screen.queryByRole("button", { name: "See jobs you've done" })).toBeNull();
    unmount();
    const done = render(
      <ActivityEmptyState tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={3} statusFilter="done"
        hasSearch={false} onRetry={() => {}} onNavigate={go} workingDoneCount={2} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "See jobs you've done" }));
    expect(go).toHaveBeenCalledWith("/jobs?tab=working&filter=done");
    done.unmount();
    expect(read("src/components/job-card/JobListPage.tsx")).toMatch(/workingDoneCount=\{appliedCounts\.done \?\? 0\}/);
  });

  it("V-132: no posts and no quote requests draw ONE empty state, not two", () => {
    const { unmount } = render(
      <ActivityEmptyState tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all"
        hasSearch={false} onRetry={() => {}} onNavigate={() => {}} noQuoteRequests />,
    );
    // Q3-30 review (V-124 / V-131): the one empty state names quotes and explains them, with no "Budget step" words.
    expect(screen.getByText("No quote requests yet")).toBeTruthy();
    expect(screen.getByText(/Not sure what to pay\? Ask for quotes\. Describe the job/)).toBeTruthy();
    expect(screen.queryAllByText(/Your quote requests/)).toHaveLength(0);
    unmount();
    expect(read("src/components/quotes/JobListQuotes.tsx")).toMatch(/if \(!focus\) return null;\s*if \(postedEmpty\) return null;/);
    expect(read("src/components/job-card/JobListPage.tsx")).toMatch(/postedEmpty=\{tab === "posted" && postedCounts\.all === 0\}/);
    expect(enJobWorking["jw.quotesEmptyNoneTitle"]).toBe("No quote requests yet");
    expect(esJobWorking["jw.quotesEmptyNoneTitle"]).toBeTruthy();
  });
});

// V-128: an overdue poster line says how long ago its day was. Thu Dec 3 2026, local noon.
const v128Now = new Date(2026, 11, 3, 12, 0, 0); // Thu Dec 3 2026, local noon

function v128NoShow(dateNeeded: string): Job {
  return {
    id: "j1",
    status: "in_progress",
    date_needed: dateNeeded,
    start_time: "09:00",
    is_group_job: false,
    helper_arrived_at: null,
    helper_confirmed_at: "2026-11-01T12:00:00Z",
    helper_on_the_way_at: null,
  } as unknown as Job;
}

describe("V-128 overdue jobs say how long ago their day was", () => {
  it("V-128 a no-show from Mon 11/9 says 3 weeks ago", () => {
    const line = posterStatusLine(v128NoShow("2026-11-09"), 0, v128Now, undefined, false, "Hallie Smith");
    expect(line.id).toBe("overdue_no_show");
    expect(line.suffix).toBe("3 weeks ago");
  });

  it("V-128 a no-show from Fri 11/27 says 6 days ago", () => {
    const line = posterStatusLine(v128NoShow("2026-11-27"), 0, v128Now, undefined, false, "Hallie Smith");
    expect(line.id).toBe("overdue_no_show");
    expect(line.suffix).toBe("6 days ago");
  });

  it("V-128 control: yesterday's no-show adds no age (the date says it)", () => {
    const line = posterStatusLine(v128NoShow("2026-12-02"), 0, v128Now, undefined, false, "Hallie Smith");
    expect(line.id).toBe("overdue_no_show");
    expect(line.suffix ?? null).toBeNull();
  });

  it("V-128 the age words exist in English and Spanish, with no em dash", () => {
    for (const k of ["cl.ageDays", "cl.ageWeeks"] as const) {
      expect(enCardLines[k]).toMatch(/\{n\}/);
      expect(esCardLines[k]).toMatch(/\{n\}/);
      expect(`${enCardLines[k]} ${esCardLines[k]}`).not.toMatch(/—/);
    }
  });
});
