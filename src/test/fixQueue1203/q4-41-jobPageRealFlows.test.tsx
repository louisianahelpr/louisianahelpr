/**
 * Fix queue 12-03, Q4-69: the job page rendered with the Posted card's REAL flows (usePosterPageFlows), only the reads
 * stubbed. Two findings:
 *
 * JOB-209: an open job nobody applied to offers "Boost" on its "No applicants yet" card under OpenStep's rule
 * (flows.canBoost: open, not boosted now, its start not passed, purchases not paused here), opening the card's own
 * boost dialog.
 *
 * JOB-475 (render proof): the poster's job page draws the Posted card's own controls
 * (usePosterPageFlows' panel) and portals their actions into More options. The card's "Ask for a refund" reads the
 * refund_requests switch from RefundsSwitchProvider's context, so the panel must sit inside that provider on the page
 * too (usePosterPageFlows wraps its panel in it), or the chip never shows there. This renders the real JobPage with the real usePosterPageFlows, PostedJobActions
 * and InProgressStep (only the reads are stubbed): switch on, an in_progress escrow job, and "Ask for a refund" is on
 * the page's action row (the card's only action, so beside Message rather than inside More options); switch off, it
 * is not.
 *
 * @mutate src/pages/jobs/jobPage/usePosterPageFlows.tsx | import { RefundsSwitchProvider } from "@/components/refund/RefundsSwitch"; | import { Fragment as RefundsSwitchProvider } from "react";
 * @mutate src/lib/boostOffer.ts | now - posted >= BOOST_OFFER_AFTER_HOURS * 3_600_000 | now >= posted
 * @mutate src/pages/jobs/jobPage/NoApplicantsYet.tsx |     onBoost && { key: "boost", title: boostLabel, detail: t("jobPage.boostWhy"), go: onBoost }, |     false,
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | onBoost={posterFlows.canBoost && !jobIsUnfundedDraft(job) ? posterFlows.boost : null} | onBoost={posterFlows.boost}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";

const ME = "11111111-1111-1111-1111-111111111111";
const HELPR = "22222222-2222-2222-2222-222222222222";
const JOB = vi.hoisted(() => ({
  id: "33333333-3333-3333-3333-333333333333", title: "Pressure wash driveway", description: "Two-car driveway.",
  category: "pressure_washing", budget: 90, date_needed: "2033-01-10", start_time: "09:00", is_flexible_schedule: false,
  location: "123 Main St, Delcambre, LA 70528", customer_id: "11111111-1111-1111-1111-111111111111",
  helper_id: "22222222-2222-2222-2222-222222222222" as string | null, status: "in_progress", payment_status: "escrow", urgent_fee: null,
  helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 5,
  poster_fee_flat_cents: null, helper_confirmed_at: "2032-12-20T12:00:00Z" as string | null, poster_confirmed_arrival_at: null,
  helper_arrived_at: null, helper_completed_at: null, poster_completed_at: null, proof_before_urls: [], proof_after_urls: [],
  recurrence_days: null, parent_job_id: null, onboarding_fee_amount: 2, created_at: "2026-01-01T00:00:00Z", boost_expires_at: null as string | null,
}));
const BASE = vi.hoisted(() => ({ ...JOB }));
const sw = vi.hoisted(() => ({ refunds: true, applicants: 1, paused: false }));
// F5: boosts are not sold inside the iPhone app; the flag stands in for that platform read.
vi.mock("@/lib/storePurchasePause", async (orig) => ({
  ...(await orig<typeof import("@/lib/storePurchasePause")>()),
  boostPurchasePausedHere: () => sw.paused,
}));
// The card's boost dialog (ActivityDialogs' JobBoostDialog): open or not, for which job.
vi.mock("@/components/JobBoostDialog", () => ({
  default: ({ open, jobId }: { open: boolean; jobId: string }) => (open ? <div role="dialog" aria-label="boost dialog">{jobId}</div> : null),
  JobBoostDialog: ({ open, jobId }: { open: boolean; jobId: string }) => (open ? <div role="dialog" aria-label="boost dialog">{jobId}</div> : null),
}));

vi.mock("@/integrations/supabase/client", () => {
  const build = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "in", "order", "limit", "is", "or", "neq", "gt", "gte", "lt", "lte", "range", "filter", "match"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: null, error: null });
    b.single = async () => ({ data: null, error: null });
    b.then = (res: (v: unknown) => void) => res({ data: table === "jobs" ? [JOB] : [], error: null, count: 0 });
    return b;
  };
  return {
    supabase: {
      from: (t: string) => build(t),
      auth: { getUser: async () => ({ data: { user: { id: "11111111-1111-1111-1111-111111111111" } } }), getSession: async () => ({ data: { session: null } }) },
      // JOB-454 (Q1-11): the chip shows only when the hired Helpr can receive a request; here they can when the switch is on.
      rpc: async (fn: string) => ({ data: fn === "refund_request_helpr_can_receive" ? sw.refunds : null, error: null }),
      functions: { invoke: async () => ({ data: null, error: null }) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "11111111-1111-1111-1111-111111111111" }, profile: null, isLoading: false, isAdmin: false, profileQuery: {}, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (key: string) => key === "refund_requests" && sw.refunds,
  useFeatureStatus: (key: string) => ({ on: key === "refund_requests" && sw.refunds, settled: true }),
}));
// The page's own read of the job (useJobPage): the poster's in_progress escrow job. The card's flows read the same row
// through the stubbed client above (usePosterPageFlows' fetchPosterRow).
vi.mock("@/pages/jobs/jobPage/useJobPage", async (orig) => ({
  ...(await orig<typeof import("@/pages/jobs/jobPage/useJobPage")>()),
  useOfferedToMe: () => false,
  useOwesReview: () => ({ owes: false, refetch: () => {} }),
  useMyInstantBooking: () => null,
  useRecordJobPageView: () => undefined,
  useJobPage: () => ({
    job: { isLoading: false, isError: false, data: { job: JOB as unknown as JobPageRow, party: true }, refetch: vi.fn() },
    applicants: { isLoading: false, isError: false, data: { total: sw.applicants, pending: 0, noShowAt: null, helprCancelled: null }, refetch: vi.fn() },
    isPoster: true,
    myApplication: { data: null },
    closedForMe: { isPending: false, data: null },
    tracking: { data: null },
    onCrew: false,
    crewConfirmed: false,
  }),
}));
vi.mock("@/components/TrackingMap", () => ({ TrackingMap: () => null }));
vi.mock("@/components/jobs/InstantBookPanel", () => ({ InstantBookPanel: () => null }));
vi.mock("@/lib/declutter/api", () => ({
  fetchSellerCard: async () => ({ name: "Rhonda Dupre", avatarUrl: null, joinedAt: "2025-03-10T12:00:00Z" }),
  fetchSellerRating: async () => null,
}));

import JobPage from "@/pages/jobs/jobPage/JobPage";

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/jobs/x"]}>
        <Routes>
          <Route path="/jobs/x" element={<JobPage id="x" userId={ME} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const refundButtons = () => screen.queryAllByRole("button", { name: /^Ask for a refund/ });

afterEach(() => {
  cleanup();
  Object.assign(sw, { refunds: true, applicants: 1, paused: false });
  Object.assign(JOB, BASE);
});

// The page's row rule (jobStepMenu.tsx, JobPage.test.tsx "one card action"): a lone card action is drawn beside
// Message, two or more go into More options. Here the refund ask is the card's only action, so it shows in the row;
// either way it is the card's own chip, portaled out of the hidden panel, and only reaches the page through the panel.
describe("JOB-475: the poster's job page offers Ask for a refund from the card's own controls", () => {
  it("switch on, an in_progress escrow job with a hired Helpr: the page's row offers 'Ask for a refund'", async () => {
    expect(JOB.helper_id).toBe(HELPR);
    renderPage();
    await waitFor(() => expect(refundButtons().length).toBeGreaterThan(0), { timeout: 4000 });
    // Drawn outside the hidden panel (the page's own row), so a member can press it.
    expect(refundButtons().some((b) => !b.closest("[data-poster-more]"))).toBe(true);
    expect(screen.getAllByRole("button", { name: "Message Rhonda" }).length).toBeGreaterThan(0);
  });

  it("with a second card action (the job's day passed, the Helpr never arrived): 'Ask for a refund' is in More options", async () => {
    const realDate = JOB.date_needed;
    JOB.date_needed = "2024-01-10";
    try {
      renderPage();
      const more = (await screen.findAllByRole("button", { name: "More options" }, { timeout: 4000 }))[0];
      fireEvent.click(more);
      const sheet = await screen.findByRole("dialog", { name: "More options" });
      await waitFor(() => expect(within(sheet).getAllByRole("button", { name: /^Ask for a refund/ }).length).toBe(1));
    } finally {
      JOB.date_needed = realDate;
    }
  });

  it("switch off: the same page and job, and no 'Ask for a refund' anywhere on it", async () => {
    sw.refunds = false;
    renderPage();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Message Rhonda" }).length).toBeGreaterThan(0), { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(refundButtons()).toEqual([]);
  });
});

describe("JOB-209: the No applicants yet card offers Boost under OpenStep's rule", () => {
  const openNobody = (over: Partial<typeof JOB> = {}) => {
    Object.assign(JOB, { status: "open", helper_id: null, helper_confirmed_at: null, boost_expires_at: null, date_needed: "2033-01-10", created_at: "2026-01-01T00:00:00Z" }, over);
    sw.applicants = 0;
  };
  const card = async () => (await screen.findByRole("heading", { name: "No applicants yet" }, { timeout: 4000 })).closest("section") as HTMLElement;
  // The row appears once the flows' row read lands (canBoost reads it), so a missing row is checked after that.
  const settle = () => new Promise((r) => setTimeout(r, 400));

  it("open, not boosted, its start ahead, purchases open: a Boost row that opens the card's own boost dialog", async () => {
    openNobody();
    renderPage();
    const c = await card();
    const boost = await within(c).findByRole("button", { name: /Boost/ }, { timeout: 4000 });
    expect(boost.textContent).toContain("Not getting applicants? Boost for $3");
    expect(boost.textContent).toContain("Put your job at the top of the feed for a while");
    expect(screen.queryByRole("dialog", { name: "boost dialog" })).toBeNull();
    fireEvent.click(boost);
    expect((await screen.findByRole("dialog", { name: "boost dialog" })).textContent).toBe(JOB.id);
  });

  for (const [why, over, paused] of [
    ["already boosted", { boost_expires_at: "2099-01-01T00:00:00Z" }, false],
    ["up for under 12 hours (FTU-1713)", { created_at: new Date(Date.now() - 11 * 3_600_000).toISOString() }, false],
    ["its start has passed", { date_needed: "2024-01-10" }, false],
    ["purchases paused here (the iPhone app)", {}, true],
  ] as const) {
    it(`${why}: no Boost row`, async () => {
      openNobody(over);
      sw.paused = paused;
      renderPage();
      const c = await card();
      await settle();
      expect(within(c).queryByRole("button", { name: /Boost/ })).toBeNull();
      // The card's other row is still there (inventory floor: the card did render its rows).
      expect(within(c).getAllByRole("button").length).toBeGreaterThan(0);
    });
  }
});
