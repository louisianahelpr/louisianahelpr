/**
 * Jobs audit 12-25: one check per finding fixed on the screens (the database halves are in backoutReopensApplicants
 * and the two PGlite proofs it names).
 *
 * JOBS-01 the offer names the ID check only while it is on. JOBS-02/14 the day rules. JOBS-03 the hire books one day.
 * JOBS-05 an unpaid post is not on the calendar. JOBS-06 Repeats needs a day. JOBS-07 a crew's price range.
 * JOBS-08/09 "Something's not right" once, and the approve line names real buttons. JOBS-10 a booked crew.
 * JOBS-11 the preview's fee and payout day. JOBS-13 after the start, one thing to do. JOBS-15/16 no news called a next
 * step. JOBS-19/20 the quote's time and pay. JOBS-24 the fix asks first. JOB-015 a chip per filter. JOB-269 an arrival
 * the phone proved. FTU-0346 one pop-up fewer. FTU-1717 "Send offer". FTU-1723 the tax question by the total.
 *
 * @mutate src/pages/jobs/appliedJobCard/OfferTermsLines.tsx | t(idCheckOn ? "jh.offer.next" : "jh.offer.nextNoId") | t("jh.offer.next")
 * @mutate src/hooks/useProfileTabData.ts | .or(PAID_OR_NO_CHECKOUT).order("date_needed"), // JOBS-05 | .order("date_needed"), // JOBS-05
 * @mutate src/pages/post-job/useJobDerived.ts | && !params.repeatNeedsDay && | &&
 * @mutate src/pages/posts/postedJobCard/steps/InProgressStep.tsx | openRevisionSheet && !onJobPage ? ( | openRevisionSheet ? (
 * @mutate src/components/tracker/crewPosterStep.ts |   if (!unconfirmed && !setOut && start && now < start.getTime()) { |   if (false) {
 * @mutate src/components/job-card/jobStatusLine.ts |   return !!start && now.getTime() < start.getTime() + RUNNING_LATE_HOURS * 3_600_000; |   return true;
 * @mutate src/components/job-card/jobStatusLine.ts | rung.action === "arrival" && !rung.optional) | rung.action === "arrival")
 * @mutate src/components/job-card/activityFilters.ts | !j.poster_confirmed_arrival_at && !j.helper_arrival_verified_at && ( | !j.poster_confirmed_arrival_at && (
 * @mutate src/components/tracker/jobNextStep.ts |     if (o.startPassed && gone) return { who: "you", text: t("ns.pickNewDate"), body: gone.text };\n |
 * @mutate src/lib/backoutBannerText.ts | nowMs + OFFER_MIN_LEAD_MINUTES * 60_000; | 0;
 * @mutate src/lib/backoutBannerText.ts |   if (state !== "open") { |   if (false) {
 * @mutate src/lib/backoutBannerText.ts | && !daysLeft(job, nowMs) ? "late" | ? "late"
 * @mutate src/components/job-card/BackoutBanner.tsx | state={j ? jobReopenState(j) : "open"} | state="open"
 * @mutate src/components/ResponseDeadlineDialog.tsx | t(hasDateWindow(postedJob) ? "jp.hire.windowComesBack" : "jp.hire.movesFrom" | t("jp.hire.movesFrom"
 * @mutate src/components/jobs/MarkFixDoneConfirm.tsx | onOpenChange(false); onConfirm(); | onOpenChange(false);
 * @mutate src/components/dashboard/JobActiveFilters.tsx |   if (filters) pills.push(...sheetPills(filters)); |
 * @mutate src/components/job-card/ActivityOfferDialogs.tsx |       {textsAsked && !actions.awardBlockReason |       {!actions.awardBlockReason
 * @mutate src/components/postjob/CheckoutStep.tsx |       {setTaxKind && asksTaxKind(category) && ( |       {false && (
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankComments } from "./helpers/blankNonCode";
import { crewPosterStep } from "@/components/tracker/crewPosterStep";
import { posterStatusLine, helperStatusLine } from "@/components/job-card/jobStatusLine";
import { postedActivityBucket } from "@/components/job-card/activityFilters";
import { noArrivalStep } from "@/pages/jobs/jobPage/noArrivalStep";
import { jobNextStep } from "@/components/tracker/jobNextStep";
import { backoutBannerText, jobReopenState, windowDaysLeftThrough } from "@/lib/backoutBannerText";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { BackoutBanner } from "@/components/job-card/BackoutBanner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { continueDayNextStep, continueDayToConfirm, type ContinueDay } from "@/lib/continueDayWords";
import { MarkFixDoneConfirm } from "@/components/jobs/MarkFixDoneConfirm";
import { JobActiveFilters, type JobFilterState } from "@/components/dashboard/JobActiveFilters";
import { OfferCommitNote } from "@/pages/jobs/appliedJobCard/OfferTermsLines";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { previewSample } from "@/pages/admin/preview/jobPreviewSamples";
import { enJobLines } from "@/lib/i18n/enJobLines";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import type { Job } from "@/components/job-card/activityConstants";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));
const ymd = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const job = (o: Partial<Job>) => ({ id: "j", title: "Rake the yard", customer_id: "p", helper_id: "h", status: "in_progress", payment_status: "escrow", helper_confirmed_at: "2026-01-01T00:00:00Z", ...o }) as unknown as Job;

describe("the poster's line after a back-out (JOBS-12, JOBS-13)", () => {
  const n = { backout_kind: "helper_cancelled" as const, actor_name: "Eli" };
  it("before the start it says who is still waiting, and only when someone is", () => {
    expect(backoutBannerText(n, false, "open", false, { waiting: 2 })).toBe("Eli cancelled and won't be coming. Your job is open to everyone again. 2 people who applied are still waiting for you to pick.");
    expect(backoutBannerText(n, false, "open", false, { waiting: 0 })).toBe("Eli cancelled and won't be coming. Your job is open to everyone again.");
  });
  it("after the start it never says the job is open again", () => {
    // With the deadline on the line below, that line is the one thing to do.
    expect(backoutBannerText(n, false, "late", true, { waiting: 2 })).toBe("Eli cancelled and won't be coming.");
    const progress = { stage: 0, waitingOnYou: false, tone: "progress", word: "Posted", next: "x", held: true } as never;
    const gone = { name: "Eli", at: "2026-12-25T18:00:00Z" };
    const late = jobNextStep(progress, { side: "poster", pendingApplicants: 0, helprCancelled: gone, startPassed: true });
    expect(late?.text).toBe("Pick a new date, or cancel for a full refund");
    expect(JSON.stringify(late)).not.toMatch(/open again/);
    expect(jobNextStep(progress, { side: "poster", pendingApplicants: 3, helprCancelled: gone, startPassed: true })?.text).toBe("Pick a new date, then choose a Helpr");
    expect(jobNextStep(progress, { side: "poster", pendingApplicants: 3, helprCancelled: gone })?.text).toMatch(/choose/i);
  });
});

describe("the banner for an offer nobody answered, or a no, once it is too late to hire (JOBS-13)", () => {
  const at = Date.parse("2032-12-28T15:00:00Z"); // 9:00 AM in Louisiana
  const day = { payment_status: "escrow", date_needed: "2032-12-28", start_time: "09:00:00" };
  const draw = (job: object, kind: string) => {
    const ui = render(
      <QueryClientProvider client={new QueryClient()}>
        <BackoutBanner job={{ ...day, ...job, backout_notice: { id: "n", job_id: "j", backout_kind: kind, actor_name: "Eli" } }} waiting={2} />
      </QueryClientProvider>,
    );
    const words = ui.container.querySelector("[data-backout-banner] p")?.textContent ?? "";
    ui.unmount();
    return words;
  };
  it("never says open to everyone, or that people are waiting, after the start", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    try {
      expect(draw({}, "offer_expired")).toBe("Your Helpr didn't answer in time. It's too late to hire someone else for that time. Pick a new date to keep it.");
      expect(draw({}, "offer_declined")).toBe("Eli declined your offer. It's too late to hire someone else for that time. Pick a new date to keep it.");
      expect(draw({ date_needed: "2032-12-30" }, "offer_expired")).toBe("Your offer expired without an answer. It's open to everyone again. 2 people who applied are still waiting for you to pick.");
    } finally {
      vi.useRealTimers();
    }
  });
  it("an any-day job with days left names them; on its last morning it is too late too", () => {
    const week = { ...day, date_window_end: "2033-01-03" };
    expect([jobReopenState(week, at), windowDaysLeftThrough(week, at)]).toEqual(["open", "Mon, Jan 3"]);
    expect([jobReopenState(day, at), windowDaysLeftThrough(day, at)]).toEqual(["late", null]);
    const lastDay = Date.parse("2033-01-03T13:30:00Z"); // 90 minutes before the last day's start
    expect([jobReopenState(week, lastDay), windowDaysLeftThrough(week, lastDay)]).toEqual(["late", null]);
    expect(backoutBannerText({ backout_kind: "offer_expired", actor_name: null }, false, "open", false, { waiting: 2, daysThrough: "Mon, Jan 3" }))
      .toBe("Your Helpr didn't answer in time. The days left, through Mon, Jan 3, are open to everyone again.");
  });
  it("JOBS-02: the hire sheet says the other days come back, not that the job keeps the new time", () => {
    const sheet = (job: object) => {
      const ui = render(<ResponseDeadlineDialog open helperName="Eli Adams" job={{ title: "Rake the yard", date_needed: "2032-12-28", start_time: "09:00:00", ...job }} suggestedTime={{ date: "2032-12-30", time: "10:15" }} onConfirm={() => {}} onClose={() => {}} />);
      const words = document.body.textContent ?? "";
      ui.unmount();
      return words;
    };
    expect(sheet({ date_window_end: "2033-01-03" })).toContain("Your job moves from Any day Dec 28-Jan 3 at 9:00 AM to this time when you send the offer. If they don't accept, your other days come back.");
    expect(sheet({ date_window_end: "2033-01-03" })).not.toContain("It keeps the new time");
    expect(sheet({})).toContain("It keeps the new time even if they don't accept.");
  });
});

describe("the agreed extra day (JOBS-14)", () => {
  const row = (new_date: string): ContinueDay => ({ id: "c", job_id: "j", proposed_by: "p", new_date, new_start_time: "09:00:00", note: null, status: "set", helper_confirmed_at: null });
  const at = (d: string, t: string) => new Date(`${d}T${t}-06:00`);
  it("asks for 'I'll be there' until 2 hours before the start, then never", () => {
    expect(continueDayToConfirm(row("2026-12-28"), at("2026-12-28", "06:59:00"))).toBe(true);
    expect(continueDayToConfirm(row("2026-12-28"), at("2026-12-28", "07:01:00"))).toBe(false);
    expect(continueDayToConfirm(row("2026-12-28"), at("2027-01-30", "07:01:00"))).toBe(false);
    expect(continueDayNextStep(row("2026-12-28"), { side: "helpr", now: at("2026-12-28", "08:00:00") })?.text).toBe("You're set for Mon, Dec 28 at 9:00 AM");
  });
});

describe("what the poster reads on the day", () => {
  it("JOBS-10: a booked crew waits on the crew, never 'Next: booked: they accepted'", () => {
    const roster = [{ helper_id: "a", status: "accepted", helper_confirmed_at: "x" }, { helper_id: "b", status: "accepted", helper_confirmed_at: "x" }];
    const now = new Date("2037-12-28T13:00:00Z").getTime(); // 7:00 AM in Louisiana
    expect(crewPosterStep(roster, {}, { date_needed: "2037-12-28", start_time: "09:00:00" }, now)).toMatchObject({ who: "them", text: "Waiting on your crew to head out" });
    expect(crewPosterStep(roster, {}, { date_needed: "2037-12-30", start_time: "09:00:00" }, now)).toMatchObject({ who: "info", text: "Your crew is booked" });
    expect(crewPosterStep([{ ...roster[0], helper_on_the_way_at: "x" }, roster[1]], {}, { date_needed: "2037-12-28", start_time: "09:00:00" }, now)).toBeNull();
    expect(src("src/pages/jobs/jobPage/posterPageActions.tsx")).toMatch(/key: "cancel"[^}]*inMenu: !!job\.is_group_job && status === "accepted"/);
  });
  it("JOBS-15: an unreported no-show is a question with its two ways forward; weeks on it is never 'running late'", () => {
    const gone = job({ date_needed: ymd(-46), start_time: "09:00:00", helper_on_the_way_at: "2026-11-01T14:00:00Z" });
    const step = noArrivalStep(gone, 0, "Hallie");
    expect(step).toMatchObject({ who: "you", text: "Did Hallie show up?", by: "report a no-show, or message them" });
    expect(posterStatusLine(gone, 0, new Date(), undefined, false, "Hallie").detail).not.toMatch(/running late|didn't show/);
  });
  it("JOBS-16: a Helpr who has arrived is never asked if they are running late", () => {
    expect(readFileSync("src/lib/i18n/enCardLines.ts", "utf8")).toContain('"cl.h.overdue_start_working": "You\'re at the job. Tap Start working."');
    expect(src("src/components/job-card/jobStatusLine.ts")).not.toContain("Running late? Tap Start working.");
    void helperStatusLine;
  });
  it("JOB-269: an arrival the phone proved is not the poster's step", () => {
    const here = job({ date_needed: ymd(0), start_time: null, helper_on_the_way_at: "x", helper_arrived_at: new Date().toISOString() });
    expect(posterStatusLine(here, 0, new Date(), undefined, false, "Lexi")).toMatchObject({ id: "confirm_arrival", detail: "Confirm Lexi arrived so they can start" });
    expect(postedActivityBucket(here as never, 0)).toBe("needs_you");
    const proved = { ...here, helper_arrival_verified_at: new Date().toISOString() } as Job;
    expect(posterStatusLine(proved, 0, new Date(), undefined, false, "Lexi").id).not.toBe("confirm_arrival");
    expect(postedActivityBucket(proved as never, 0)).not.toBe("needs_you");
  });
  it("JOBS-08 / JOBS-09: the approve line names what is on the screen, and 'Something's not right' is listed once", () => {
    expect(enJobLines["jl.approveLeftV2"]).toMatch(/Tap Approve, or tap the three dots at the top if something's not right\. After that, Helpr support steps in\./);
    expect(enJobLines["jl.approveLeftV2"]).not.toMatch(/Approve and release/);
    const card = src("src/pages/posts/postedJobCard/steps/InProgressStep.tsx");
    expect(card).toContain("const onJobPage = useContext(JobStepMenuContext) !== null;");
    expect(card).toMatch(/openRevisionSheet && !onJobPage \? \(/);
    expect(src("src/pages/jobs/jobPage/JobPage.tsx").match(/key: "not-right"/g)).toHaveLength(1);
  });
});

describe("what the Helpr reads", () => {
  it("JOBS-01: the offer names the ID check only while it is on", () => {
    const j = { id: "j", date_needed: "2037-12-28", start_time: "09:00:00", recurrence_days: null, recurrence_weeks: null } as never;
    setIdentityCheckOn(false);
    const { container, unmount } = render(<OfferCommitNote job={j} />);
    expect(container.textContent).toContain("Next you add your bank, one time only.");
    expect(container.textContent).not.toMatch(/ID|Stripe/);
    unmount();
    setIdentityCheckOn(true);
    expect(render(<OfferCommitNote job={j} />).container.textContent).toContain("check your ID");
    setIdentityCheckOn(false);
  });
  it("JOBS-24: the fix is sent from the yes, never from the first tap", () => {
    const sent = vi.fn();
    render(<MarkFixDoneConfirm open onOpenChange={() => {}} posterFirst="Lexi" busy={false} onConfirm={sent} />);
    expect(screen.getByText(/Lexi will be asked to check it/)).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mark fix done" }));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(src("src/pages/jobs/jobPage/JobPage.tsx")).toContain("markFixDone: () => fixDone.setAsking(true)");
    expect(src("src/pages/jobs/appliedJobCard/ActiveJobSection.tsx")).toContain("onMarkFixed={() => setFixAsk(true)}");
  });
  it("FTU-0346: the phone ask is a row in 'You're hired'; its sheet opens only from a tap", () => {
    const s = src("src/components/job-card/ActivityOfferDialogs.tsx");
    expect(s).toMatch(/texts=\{<Suspense fallback=\{null\}><SmsPhonePrompt moment="first_hire" onRowTap=/);
    expect(s).toMatch(/\{textsAsked && !actions\.awardBlockReason/);
  });
  it("JOBS-19 / JOBS-20: a quote answers the poster's day and time, and says when it pays", () => {
    const page = src("src/pages/quotes/SendQuotePage.tsx");
    expect(page).toContain("<ApplyTimeQuestion");
    expect(page).toContain("Needed {dayTimeLabel(request.date_needed, jobStartTimeLabel(request.start_time))}");
    expect(page).not.toContain("quote-when");
    const stepper = src("src/components/quotes/QuotePriceStepper.tsx").replace(/\s+/g, " ");
    expect(stepper).toContain("you're paid 3 days after the job is approved");
    expect(stepper).not.toMatch(/on its own/);
  });
});

describe("posting, hiring and browsing", () => {
  it("JOBS-03 / FTU-1717: the sheet offers one day, and says it is an offer", () => {
    const s = src("src/components/ResponseDeadlineDialog.tsx");
    expect(s).toMatch(/const when = job\?\.date_needed \? \[hasDateWindow\(job\) \? formatJobDate\(job\.date_needed\) : jobDayLabel\(job\)/);
    // JPO-09 (audit 12-27): the one day is the poster's pick, any day of the window still ahead.
    expect(s).toContain('data-hire-pick-day=""');
    expect(enJobPoster["jp.hire.title"]).toBe("Offer the job to {name}");
    expect(enJobPoster["jp.hire.send"]).toBe("Send offer");
  });
  it("JOBS-05: Schedule leaves out a post that was never paid for", () => {
    expect(src("src/hooks/useProfileTabData.ts")).toContain('.in("status", SCHEDULE_POSTED_STATUSES).or(PAID_OR_NO_CHECKOUT)');
  });
  it("JOBS-06: Repeats with no day picked is not a finished step", () => {
    expect(src("src/pages/post-job/useJobDerived.ts")).toContain("&& !params.repeatNeedsDay &&");
    expect(src("src/pages/post-job/usePostJobForm.ts")).toContain("repeatNeedsDay: isRecurring && recurrenceDays.length === 0");
    expect(src("src/pages/post-job/usePostJobForm.ts")).toContain("setDateNeeded: pickDate,");
    expect(src("src/pages/post-job/FormStep.tsx")).toContain('logisticsBlock = t("postJob.pickRepeatDay")');
  });
  it("JOBS-11: the preview shows the fee and the payout day members get", () => {
    const done = previewSample("done", "helpr");
    expect(done.job.helper_fee_percent).toBe(10);
    const days = (Date.parse(String(done.job.payout_scheduled_at)) - Date.parse(String(done.job.poster_completed_at))) / 86_400_000;
    expect(Math.round(days)).toBe(3);
  });
  it("FTU-1723: the tax question is on Review, not beside the title", () => {
    expect(src("src/components/postjob/DetailsSection.tsx")).not.toContain("TaxKindQuestion");
    const review = src("src/components/postjob/CheckoutStep.tsx");
    expect(review.indexOf("<TaxKindQuestion")).toBeGreaterThan(0);
    expect(review.indexOf("<TaxKindQuestion")).toBeLessThan(review.indexOf("<QuoteAskButton"));
    expect(review).toContain("{setTaxKind && asksTaxKind(category) && (");
    expect(src("src/pages/post-job/CheckoutStepView.tsx")).toContain("setTaxKind={form.setTaxKind}");
  });
  it("JOB-015: every choice that narrows Browse has its own chip, and two or more offer Clear all", () => {
    const calls: string[] = [];
    const set = (k: string) => (v: unknown) => { calls.push(`${k}:${String(v)}`); };
    const filters = {
      minBudget: "50", maxBudget: "", setMinBudget: set("min"), setMaxBudget: set("max"), locationFilter: "nearby:10", setLocationFilter: set("loc"), nearbyApplied: true,
      jobWhen: "today", setJobWhen: set("when"), expiresWithin: "", setExpiresWithin: set("exp"), matchAvailability: false, setMatchAvailability: set("hours"),
      boostedOnly: false, setBoostedOnly: set("boost"), urgentOnly: true, setUrgentOnly: set("urgent"), clearFilters: () => calls.push("all"),
    } as unknown as JobFilterState;
    const ui = (f?: JobFilterState): ReactNode => <JobActiveFilters category={null} onClearCategory={() => {}} filters={f} />;
    const { container, rerender } = render(<>{ui(filters)}</>);
    expect([...container.querySelectorAll("[data-active-filter]")].map((e) => e.getAttribute("data-active-filter"))).toEqual(["price", "distance", "when", "urgent"]);
    expect(container.textContent).toContain("Within 10 mi");
    fireEvent.click(container.querySelector('[data-active-filter="distance"]')!);
    fireEvent.click(screen.getByText("Clear all"));
    expect(calls).toEqual(["loc:", "all"]);
    // A distance with no location behind it narrows nothing, so it is not named.
    rerender(<>{ui({ ...filters, nearbyApplied: false } as JobFilterState)}</>);
    expect(container.querySelector('[data-active-filter="distance"]')).toBeNull();
  });
});
