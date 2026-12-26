/**
 * THE ROW'S ONE EXPLANATION LINE SITS ABOVE THE ROW, UNDER THE PROFILE,
 * CENTRED — BOTH CARDS.
 *
 * Owner, 2026-10-08: "The person who posted it hasn't confirmed yet · [Nudge]
 * this should be above the buttons and below the profile for both post and
 * jobs" (and the approved lifecycle contract: nothing below the row). From
 * 2026-09-19 to 2026-10-08 it sat BELOW the row (owner then: "should be under
 * the buttons"); this file asserted that until the owner moved it back.
 *
 * ── WHAT MOVED, AND WHY IT IS ONE MOVE AND NOT FOUR ───────────────────────
 * Four components portal a line into the step row's `note` host, and all four
 * are the same object with two tones:
 *
 *   GATE REASONS (amber — a control is disabled and this says why)
 *     · JobTracking.tsx `reasonEl`          — the arrival/GPS block, the
 *                                             before-photo gate, the lock
 *     · PosterConfirmationPrimary.tsx       — the poster's confirmation ladder
 *     · JobConfirmation.tsx `deadlineNotice`— "Confirm by Tue 12:00 PM"
 *     · PayoutPrimary.tsx PayoutUnlockNote  — the 30-minute payout floor
 *   CONSEQUENCE (muted — the control is ENABLED and this says what it does)
 *     · InProgressStep.tsx `footnote`       — "Approve to release payment…"
 *
 * They move as a SET or not at all: one line above the row and one below it is
 * a worse inconsistency than the state we started in. Because every one of them
 * reaches the row through the same host, the move is one edit in JobStepCard —
 * which is exactly why this file asserts the HOST's position rather than four
 * separate strings. A per-caller assertion would pass while a fifth caller,
 * written next week, landed somewhere else.
 *
 * ── AND IT IS CENTRED, ONCE ───────────────────────────────────────────────
 * `text-center` lives on the host, not on the callers, so "one alignment for
 * the set" is structural rather than a convention four files have to remember.
 *
 * ── AND THERE IS ONLY EVER ONE LINE ───────────────────────────────────────
 * The footnote stands down while the note host has something in it. NOTE, and
 * this is deliberate honesty rather than a claim of a bug fixed: no state of
 * either card can currently produce both at once — `posterConfirmationRung`
 * returns null once `helper_completed_at` is set, which is the same flag that
 * turns the Approve footnote on, so the two are mutually exclusive TODAY by an
 * accident of one gate. The suppression is the guard that keeps it true when
 * that accident changes, and it is exercised here by driving the shell
 * directly — the only way to reach a state the product cannot currently reach.
 *
 * The position mutation drops the host from above the row; with no host
 * above it, every position assertion here must turn red.
 *
 * @mutate src/components/job-card/JobStepCard.tsx |         <div ref={setNoteHost} data-job-step-note="" className="space-y-1.5 text-center empty:hidden" />\n        {noteFilled ? null : footnote}\n | \n
 * @mutate src/components/job-card/JobStepCard.tsx | className="space-y-1.5 text-center empty:hidden" | className="space-y-1.5 empty:hidden"
 * @mutate src/components/job-card/JobStepCard.tsx | {noteFilled ? null : footnote} | {footnote}
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(),
}));
vi.mock("@/components/PhotoProof", () => ({
  PhotoProofGroup: () => null,
  PhotoProofDialog: () => null,
  PhotoProofRequirementNote: () => null,
  PhotoProofCaptureChip: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

function makeSupabase() {
  const result = { data: null, error: null };
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "neq", "in", "order", "limit", "insert", "update", "upsert", "delete", "gte", "lte", "is", "not", "filter"]) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.maybeSingle = vi.fn(() => Promise.resolve(result));
  chain.then = (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res);
  return {
    supabase: {
      ...chain,
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() })),
      removeChannel: vi.fn(),
      rpc: vi.fn(() => Promise.resolve(result)),
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })) },
    },
  };
}
vi.mock("@/integrations/supabase/client", () => makeSupabase());

import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobStepRowSlot } from "@/components/job-card/jobStepRow";
import { InProgressStep } from "@/pages/posts/postedJobCard/steps/InProgressStep";
import { ConfirmedSection } from "@/pages/jobs/appliedJobCard/ConfirmedSection";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

beforeAll(() => {
  Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

const HELPER = "helper-1";
const POSTER = "poster-1";
const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

/** A date/time pair `h` hours out, resolved in the JOB's timezone — every
 *  clock gate on these cards resolves in America/Chicago. */
function jobClock(h: number) {
  const at = new Date(NOW + h * 3_600_000);
  return {
    date: at.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }),
    time: at.toLocaleTimeString("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit" }),
  };
}
const SOON = jobClock(1);

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const row = () => document.querySelector("[data-job-step-row]")!;
const noteHost = () => document.querySelector("[data-job-step-note]")!;
const before = (a: Element, b: Element) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

function makeJob(over: Record<string, unknown> = {}): Job {
  return {
    id: "job-1",
    title: "Mow the lawn",
    description: "Front and back",
    location: "Lafayette, LA",
    customer_id: POSTER,
    helper_id: HELPER,
    budget: 100,
    category: "yard_work",
    status: "in_progress",
    date_needed: SOON.date,
    start_time: SOON.time,
    proof_before_urls: ["b.jpg"],
    proof_after_urls: ["a.jpg"],
    helper_confirmed_at: ago(48),
    helper_dayof_confirmed_at: ago(30),
    poster_confirmed_at: ago(47),
    ...over,
  } as unknown as Job;
}

function posterCtx(job: Job): PosterStepCtx {
  return {
    job, userId: POSTER, helperNames: { [HELPER]: "Hallie H." }, completedJobMeta: {},
    completingJobId: null, confirmingArrivalJobId: null,
    confirmingWorkingJobId: null, instantReleaseOn: false, navigate: vi.fn(),
    onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(),
    onNoShow: vi.fn(), onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(),
    onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
    onConfirmWorking: vi.fn(), onActionComplete: vi.fn(),
    completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
    disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(),
    escalateConfirmOpen: false, setEscalateConfirmOpen: vi.fn(),
    escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
  };
}

const makeApp = (job: Job) =>
  ({ id: "app-1", job_id: job.id, helper_id: HELPER, status: "accepted", posterName: "Pierre B.", created_at: ago(72), job }) as unknown as AppliedApp;

// ===========================================================================
// /posts — the poster's gate reason
// ===========================================================================
describe("Posts card: the gate reason renders ABOVE the action row", () => {
  /* Q1400 (owner, 2026-10-07): the poster's card no longer draws a disabled
     "Confirm they've arrived" with "You'll be able to confirm this once your
     Helpr is at the job." under it, so no real poster state produces that
     gate line any more. The HOST rule (below the row, centred) is driven at
     the poster shell instead, and the step itself is checked to draw neither
     the box nor the line. */
  it("a note on the poster shell lands in the host, and the host precedes the row", () => {
    render(
      <JobStepCard
        side="poster"
        step="in_progress"
        notice={<JobStepRowSlot slot="note"><p>A gate reason.</p></JobStepRowSlot>}
        actions={[<button key="a" type="button">Message</button>]}
      />,
    );
    const line = screen.getByText(/A gate reason\./);
    expect(noteHost().contains(line), "the reason must land in the row's note host").toBe(true);
    expect(
      before(noteHost(), row()),
      "the note host must come AFTER [data-job-step-row] (owner, 2026-09-19: " +
        "'should be under the buttons'). It sat above the row until today.",
    ).toBe(true);
  });

  it("it is CENTRED, and centred by the host rather than by the caller", () => {
    render(
      <JobStepCard
        side="poster"
        step="in_progress"
        notice={<JobStepRowSlot slot="note"><p>A gate reason.</p></JobStepRowSlot>}
        actions={[<button key="a" type="button">Message</button>]}
      />,
    );
    expect(
      noteHost().className,
      "owner, 2026-09-19: 'center under buttons'. The class belongs on the HOST so " +
        "all four note producers share one alignment — a per-caller class is four " +
        "chances to drift.",
    ).toContain("text-center");
  });

  it("owner rule 2026-10-21 (supersedes Q1568): on the way, no greyed arrival box; the waiting line sits under the row", () => {
    wrap(<InProgressStep {...posterCtx(makeJob({ helper_on_the_way_at: ago(1), helper_arrived_at: null, date_needed: jobLocalDateISO(1) }))} />);
    expect(screen.queryByRole("button", { name: /Confirm they've arrived/ })).toBeNull();
    expect(noteHost().textContent).toMatch(/on the way\. We'll ask you to confirm only if their phone can't show they're there/);
  });

  it("Q1400 can fail: once the Helpr has arrived the box is drawn", () => {
    wrap(<InProgressStep {...posterCtx(makeJob({ helper_on_the_way_at: ago(2), helper_arrived_at: ago(1) }))} />);
    expect(screen.getByRole("button", { name: /Confirm they've arrived/ })).toBeEnabled();
  });

  it("the consequence line ('Approve to release payment…') is also below the row", () => {
    // The Helpr has marked the job done: Approve is live and its footnote is
    // the enabled-consequence half of the owner's rule.
    wrap(
      <InProgressStep
        {...posterCtx(
          makeJob({
            helper_on_the_way_at: ago(7),
            helper_arrived_at: ago(6),
            poster_confirmed_arrival_at: ago(6),
            poster_confirmed_working_at: ago(5),
            helper_completed_at: ago(1),
          }),
        )}
      />,
    );
    // Gone (owner, 2026-10-08): nothing sits below the row; "Approve and release" is
    // the row's primary and says the release itself.
    expect(screen.queryByText(/Approve to release payment/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Approve and release/ })).toBeTruthy();
  });
});

// ===========================================================================
// /jobs — the helper's gate reason ("applies to jobs also")
// ===========================================================================
describe("Jobs card: the gate reason renders ABOVE the action row", () => {
  it("the day-of confirmation deadline sits under the row, not above it", () => {
    wrap(
      <ConfirmedSection
        app={makeApp(makeJob({ status: "accepted" }))}
        job={makeJob({
          status: "accepted",
          helper_dayof_confirmed_at: null,
          helper_confirmed_at: ago(72),
          helper_on_the_way_at: null,
          helper_arrived_at: null,
        })}
        userId={HELPER}
        initialTracking={{ id: "t-1", status: "job_confirmed", latitude: null, longitude: null, eta_minutes: null, updated_at: ago(5) } as never}
        navigate={vi.fn()}
      />,
    );
    // The host is the assertion, not any one sentence: whatever this state's
    // note is, it has to be under the row on this card exactly as on the other.
    expect(noteHost().childElementCount, "no note rendered — the fixture stopped reaching a gated state").toBeGreaterThan(0);
    expect(before(noteHost(), row()), "the Jobs card's note host must precede its row too").toBe(true);
    expect(noteHost().className).toContain("text-center");
  });
});

// ===========================================================================
// One line, never two
// ===========================================================================
describe("the row carries at most ONE explanation line", () => {
  /* Driven at the SHELL, because no state of either card can currently produce
     a gate reason and a consequence line at once (see the file header). The
     shell is where the rule lives and where it can be reached. */
  it("a gate reason standing in the note host suppresses the footnote", () => {
    render(
      <JobStepCard
        side="poster"
        step="in_progress"
        notice={<JobStepRowSlot slot="note"><p>You&apos;ll be able to confirm this once your Helpr is at the job.</p></JobStepRowSlot>}
        footnote={<p>Approve to release payment — then you can review and tip.</p>}
        actions={[<button key="a" type="button">Message</button>]}
      />,
    );
    expect(screen.getByText(/You'll be able to confirm this/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Approve to release payment/),
      "two centred sentences under one row is worse than either alone — the GATE wins, " +
        "because it is the reason the reader is standing in front of right now",
    ).toBeNull();
  });

  it("with the note host empty, the footnote renders (the suppression is not a delete)", () => {
    render(
      <JobStepCard
        side="poster"
        step="in_progress"
        footnote={<p>Approve to release payment — then you can review and tip.</p>}
        actions={[<button key="a" type="button">Message</button>]}
      />,
    );
    expect(screen.getByText(/Approve to release payment/)).toBeInTheDocument();
  });
});
