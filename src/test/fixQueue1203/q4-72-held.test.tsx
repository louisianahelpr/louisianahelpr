/**
 * Fix queue 12-03 Q4-72, JOB-376 part 3: a review ABOUT the member that waits on theirs is named on the Done card,
 * with the day it shows either way, on both sides. Parts 1 and 2 (the dated "not shown yet" line, the Helpr's
 * "See your review") shipped as FTU-0437; part 4 (the sent line after the Job done prompt) as JOB-382.
 * The SQL side is proven in src/test/pglite/q472HeldReviewAboutYou.pglite.mjs.
 * Separate file: it mocks the Supabase client for the whole file.
 *
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |           {held ? <HeldReviewLine name={heldName} showsAt={held.shows_at} /> : null} |           {null}
 * @mutate src/pages/jobs/appliedJobCard/HelperDoneBands.tsx |               {held ? <HeldReviewLine | {false ? <HeldReviewLine
 */
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";

const s = vi.hoisted(() => ({ rows: [] as Array<{ reviewer_id: string; shows_at: string }>, calls: [] as unknown[] }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async (fn: string, args: unknown) => {
      s.calls.push([fn, args]);
      return fn === "job_reviews_held_for_me" ? { data: s.rows, error: null } : { data: null, error: null };
    }),
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit", "is", "gte"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: null, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
      return q;
    },
  },
}));
vi.mock("@/hooks/useHelprTakesTips", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useHelprTakesTips")>()),
  useHelprTakesTips: () => null,
  useTipWaitsOnId: () => false,
}));
vi.mock("@/lib/guarantee", async (orig) => ({
  ...(await orig<typeof import("@/lib/guarantee")>()),
  fetchGuaranteeClaim: async () => null,
}));
vi.mock("@/pages/jobs/appliedJobCard/HelperDonePayLine", () => ({ HelperDonePayLine: () => null }));

import { CompletedStep } from "@/pages/posts/postedJobCard/steps/CompletedStep";
import { HelperDoneBands } from "@/pages/jobs/appliedJobCard/HelperDoneBands";
import { heldReviewLine } from "@/pages/posts/postedJobCard/steps/HeldReviewAboutYou";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";

const POSTER = "00000000-0000-4000-8000-000000000002";
const HELPR = "00000000-0000-4000-8000-000000000003";
const SHOWS = "2026-12-17T18:00:00.000Z"; // Thu, Dec 17 in Louisiana

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const job = {
  id: "job-1", title: "Lawn mowing", customer_id: POSTER, helper_id: HELPR, is_group_job: false, status: "completed",
  payment_status: "payout_pending", poster_completed_at: new Date(Date.now() - 72 * 3600e3).toISOString(), proof_before_urls: [],
  proof_after_urls: [], date_needed: "2026-12-01", category: "yard",
} as unknown as Job;

function posterCtx(reviewed: boolean): PosterStepCtx {
  return {
    job, userId: POSTER, helperNames: { [HELPR]: "Eli" }, completedJobMeta: { [job.id]: { tipped: true, reviewed } },
    completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false, navigate: vi.fn(),
    onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(), onNoShow: vi.fn(),
    onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
    onConfirmWorking: vi.fn(), onActionComplete: vi.fn(), completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
    disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false,
    setEscalateConfirmOpen: vi.fn(), escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
  };
}

type BandsProps = Parameters<typeof HelperDoneBands>[0];
function bands(reviewed: boolean): BandsProps {
  return {
    app: { job_id: job.id, posterName: "Dana Smith" } as unknown as BandsProps["app"], job, userId: HELPR,
    helperReviewedJobIds: new Set(reviewed ? [job.id] : []), onHelperReview: vi.fn(), isCompleted: true, isFullyDone: false,
    isExpanded: true, isMinimalCard: true, hasActionSection: true, canLeaveReview: true, hasProof: false, posterId: POSTER,
    photosOpen: false, setPhotosOpen: vi.fn(),
  };
}

beforeEach(() => {
  s.rows = [];
  s.calls.length = 0;
  setLang("en");
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("JOB-376: a held review about you is named on the Done card, with the day it shows", () => {
  it("JOB-376: the poster's Done card says the Helpr reviewed them, to leave theirs, and the day it shows either way", async () => {
    s.rows = [{ reviewer_id: HELPR, shows_at: SHOWS }];
    wrap(<CompletedStep {...posterCtx(false)} />);
    expect(await screen.findByText("Eli reviewed you. Leave yours to see it. It shows on Thu, Dec 17 either way.")).toBeInTheDocument();
    expect(s.calls).toContainEqual(["job_reviews_held_for_me", { p_job_id: "job-1" }]);
  });

  it("JOB-376: the Helpr's Done card says the same about the poster's review", async () => {
    s.rows = [{ reviewer_id: POSTER, shows_at: SHOWS }];
    wrap(<HelperDoneBands {...bands(false)} />);
    expect(await screen.findByText("Dana reviewed you. Leave yours to see it. It shows on Thu, Dec 17 either way.")).toBeInTheDocument();
  });

  it("JOB-376: nothing held, or the member already reviewed: no line and no read", async () => {
    wrap(<CompletedStep {...posterCtx(false)} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/reviewed you/)).toBeNull();
    cleanup();
    s.rows = [{ reviewer_id: HELPR, shows_at: SHOWS }];
    s.calls.length = 0;
    wrap(<CompletedStep {...posterCtx(true)} />);
    wrap(<HelperDoneBands {...bands(true)} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/reviewed you/)).toBeNull();
    expect(s.calls).toEqual([]);
  });

  it("JOB-376: the line is in Spanish too", async () => {
    expect(enJobPoster["jp.review.heldAboutYou"]).toBe("{name} reviewed you. Leave yours to see it. It shows on {day} either way.");
    setLang("es");
    await ensureLangLoaded();
    expect(heldReviewLine("dana", SHOWS)).toMatch(/^Dana le dejó una reseña\. Deje la suya para verla\. Se muestra el .+ de todos modos\.$/);
    expect(esJobPoster["jp.review.heldAboutYou"]).toContain("{day}");
  });
});
