/**
 * Fix queue 1203, Q3-33 (Jobs, the job page). The real JobPage with only its reads stubbed, plus the guest page.
 *
 * FTU-0381: a poster's job that is under way (the Helpr arrived, the start passed, no done yet) never leads with
 *   "Mark done and release"; it is in More options until the job is really stuck (the stalled sweep's rule).
 * FTU-1737: beside a step (which opens the Working card), no "Open in Jobs": Message is the one secondary.
 * FTU-0514: the hired Helpr's More options carry Directions, Running late and Report a problem.
 * FTU-1738: the hired Helpr's page says "Finish payout setup · your $X is held until then" with Set up payouts.
 * V-111: the poster's person card is headed "Posted by". V-112: a line under Apply says it is free and what's next.
 * V-114: a phone shows up to eight lines of details before "Show more", which is regular weight.
 * V-109 / V-110: the guest page says what the site is (How it works) and puts the pay first, big, with how it's paid.
 *
 * @mutate src/pages/jobs/jobPage/usePosterFinish.tsx |   const leads = !notArrived && posterFinishStuck(job, day); |   const leads = !notArrived;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | (faceIs === "step" && !!hiredFace.step && !hiredFace.disabled) \|\| job.status === "cancelled" | job.status === "cancelled"
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | ...helprExits.actions, ...helprMore.actions, sos.action] | ...helprExits.actions, sos.action]
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {repost.inline}{isHired && <HelprPayoutHeldNotice job={job} hired />} | {repost.inline}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {primary && viewer.action.kind === "apply" && canApply && <ApplyNextLine posterFirst={posterFirst} />} | {null}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | "line-clamp-[8] lg:line-clamp-none" | "line-clamp-2 lg:line-clamp-none"
 * @mutate src/components/dashboard/GuestJobPage.tsx |         {facts.filter((f) => f !== pay).map((f) => ( |         {facts.map((f) => (
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { todayLocalISO } from "@/lib/dateUtils";

const POSTER = "11111111-1111-1111-1111-111111111111";
const HELPR = "22222222-2222-2222-2222-222222222222";
const today = todayLocalISO();
const JOB = vi.hoisted(() => ({} as Record<string, unknown>));
const S = vi.hoisted(() => ({ me: "", isPoster: true, party: true, profile: null as Record<string, unknown> | null, app: null as Record<string, unknown> | null }));
const base = (): Record<string, unknown> => ({
  id: "33333333-3333-3333-3333-333333333333", title: "Pressure wash driveway", description: "Two-car driveway.",
  category: "pressure_washing", budget: 90, date_needed: today, start_time: "00:00", is_flexible_schedule: false,
  location: "123 Main St, Delcambre, LA 70528", customer_id: POSTER, helper_id: HELPR, status: "in_progress",
  payment_status: "escrow", urgent_fee: null, helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70,
  helper_fee_percent: 5, poster_fee_flat_cents: null, helper_confirmed_at: "2026-11-20T12:00:00Z", helper_on_the_way_at: `${today}T05:00:00Z`,
  helper_arrived_at: `${today}T05:30:00Z`, poster_confirmed_arrival_at: `${today}T05:31:00Z`, poster_confirmed_working_at: `${today}T05:31:00Z`,
  helper_completed_at: null, poster_completed_at: null, proof_before_urls: [], proof_after_urls: [], recurrence_days: null, parent_job_id: null,
  has_active_dispute: false,
});

vi.mock("@/integrations/supabase/client", () => {
  const build = () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "in", "order", "limit", "is", "or", "neq", "gt", "gte", "lt", "lte", "range", "filter", "match"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: null, error: null });
    b.single = async () => ({ data: null, error: null });
    b.then = (res: (v: unknown) => void) => res({ data: [], error: null, count: 0 });
    return b;
  };
  return {
    supabase: {
      from: () => build(),
      auth: { getUser: async () => ({ data: { user: { id: "x" } } }), getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: null, error: null }),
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
  useCurrentUser: () => ({ user: { id: S.me }, profile: S.profile, isLoading: false, isAdmin: false, profileQuery: {}, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/pages/jobs/jobPage/useJobPage", async (orig) => ({
  ...(await orig<typeof import("@/pages/jobs/jobPage/useJobPage")>()),
  useOfferedToMe: () => false,
  useOwesReview: () => ({ owes: false, refetch: () => {} }),
  useMyInstantBooking: () => null,
  useJobPage: () => ({
    job: { isPending: false, isLoading: false, isError: false, data: { job: JOB as unknown as JobPageRow, party: S.party }, refetch: vi.fn() },
    applicants: { isLoading: false, isError: false, data: { total: 1, pending: 0, noShowAt: null, helprCancelled: null }, refetch: vi.fn() },
    isPoster: S.isPoster,
    myApplication: { data: S.app, refetch: vi.fn() },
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
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

function renderPage(as: "poster" | "helpr" | "stranger", job: Record<string, unknown> = {}) {
  for (const k of Object.keys(JOB)) delete JOB[k];
  Object.assign(JOB, base(), job);
  S.isPoster = as === "poster";
  S.me = as === "poster" ? POSTER : as === "helpr" ? HELPR : "44444444-4444-4444-4444-444444444444";
  S.party = as !== "stranger";
  S.app = as === "helpr" ? { id: "a1", status: "accepted", closed_reason: null } : null;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/jobs/x"]}>
        <Routes><Route path="/jobs/x" element={<JobPage id="x" userId={S.me} />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const name = (b: Element) => (b.getAttribute("aria-label") || b.textContent || "").trim();
/** The row's visible buttons, then every More options line (opening and closing the sheet). */
function rowAndMenu(): { row: string[]; menu: string[] } {
  const rowEl = document.querySelector("[data-job-row]") as HTMLElement | null;
  const row = rowEl ? within(rowEl).queryAllByRole("button").map(name).filter((t) => t !== "More options") : [];
  const more = document.querySelector<HTMLElement>("[data-row-more]");
  if (!more) return { row, menu: [] };
  fireEvent.click(more);
  const sheet = document.querySelector("[data-row-options]") as HTMLElement;
  const menu = within(sheet).queryAllByRole("button").map(name).filter((t) => t && t !== "Close");
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  return { row, menu };
}

afterEach(() => {
  cleanup();
  S.profile = null;
});

describe("Q3-33 poster", () => {
  it("FTU-0381: the Helpr is working (start passed, not stalled): Mark done and release is in More options, never the lead", async () => {
    renderPage("poster");
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const { row, menu } = rowAndMenu();
    expect(row).not.toContain("Mark done and release");
    expect(menu).toContain("Mark done and release");
  });

  it("FTU-0381: a job past its scheduled end by the stalled grace leads with Mark done and release", async () => {
    const past = new Date(Date.now() - 3 * 86_400_000);
    renderPage("poster", { date_needed: todayLocalISO(past) });
    const { row } = await waitFor(() => { const r = rowAndMenu(); expect(r.row).toContain("Mark done and release"); return r; });
    expect(row[row.length - 1]).toBe("Mark done and release");
  });
});

describe("Q3-33 hired Helpr", () => {
  it("FTU-1737 FTU-0514: before I'm on my way, Message sits beside the step (no Open in Jobs); More options has Directions and Running late", async () => {
    renderPage("helpr", { status: "accepted", helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59" });
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const { row, menu } = rowAndMenu();
    expect([...row, ...menu]).not.toContain("Open in Jobs");
    expect(row[0]).toMatch(/^Message /);
    expect(row).toEqual([row[0], "Confirm you'll be at the job"]);
    expect(menu).toEqual(expect.arrayContaining(["Directions", "Running late", "Cancel job"]));
    expect(menu).not.toContain("Report a problem");
  });

  it("FTU-0514: once on the way, More options has Report a problem (the dispute dialog) and Directions", async () => {
    renderPage("helpr", { status: "accepted", helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59" });
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const { menu } = rowAndMenu();
    expect(menu).toEqual(expect.arrayContaining(["Directions", "Running late", "Report a problem"]));
    fireEvent.click(document.querySelector("[data-row-more]") as HTMLElement);
    fireEvent.click(within(document.querySelector("[data-row-options]") as HTMLElement).getByRole("button", { name: "Report a problem" }));
    expect(await screen.findByRole("dialog", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("FTU-1738: the hired Helpr's page says the pay is held until payout setup, with an outlined Set up payouts", async () => {
    S.profile = { id: HELPR, stripe_account_id: null, stripe_payouts_enabled: false };
    renderPage("helpr");
    const notice = await waitFor(() => { const n = document.querySelector("[data-job-payout-held] [data-payout-setup-job]"); expect(n).toBeTruthy(); return n as HTMLElement; });
    expect(notice.textContent).toMatch(/finish payout setup/i);
    expect(notice.textContent).toMatch(/your \$\d+ is held until then/);
    expect(within(notice).getByRole("button", { name: "Set up payouts" }).className).not.toMatch(/btn-grad-primary/);
    cleanup();
    S.profile = { id: HELPR, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    renderPage("helpr");
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    expect(document.querySelector("[data-payout-setup-job]")).toBeNull();
  });
});

describe("Q3-33 someone looking at the job", () => {
  const open = { status: "open", helper_id: null, helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "09:00", date_needed: "2033-01-10" };

  it("V-111 V-112: the person card is headed 'Posted by'; under Apply it says it's free and what happens next", async () => {
    renderPage("stranger", open);
    await screen.findByRole("button", { name: "Apply" });
    const heading = document.querySelector("[data-posted-by-heading]");
    expect(heading?.textContent).toBe("Posted by");
    expect(heading?.className).toMatch(/text-muted-foreground/);
    await waitFor(() => expect(document.querySelector("[data-apply-next]")?.textContent).toBe("Free to apply. Rhonda picks who to hire, and we'll let you know if it's you."));
  });

  it("V-114: a short description shows in full; a long one is cut at eight lines with a regular-weight Show more", async () => {
    renderPage("stranger", { ...open, description: "Move a couch, a bed frame and a dresser between rooms and load the old mattress. About 1-2 hours; two people is ideal. Moving blankets provided." });
    await screen.findByRole("button", { name: "Apply" });
    expect(document.querySelector("[data-details-text]")?.hasAttribute("data-clamped")).toBe(false);
    expect(document.querySelector("[data-details-more]")).toBeNull();
    cleanup();
    renderPage("stranger", { ...open, description: "Long words here. ".repeat(40) });
    await screen.findByRole("button", { name: "Apply" });
    expect(document.querySelector("[data-details-text]")?.className).toMatch(/line-clamp-\[8\]/);
    const more = document.querySelector("[data-details-more]") as HTMLElement;
    expect(more.className).toMatch(/font-normal/);
    expect(more.className).not.toMatch(/font-semibold/);
  });
});

describe("Q3-33 guest page and words", () => {
  const job = { id: "j1", title: "Help move furniture", category: "moving", budget: 80, location: "Lafayette, LA", description: "Front and back.", helper_fee_flat_cents: 70, helper_fee_percent: 5 } as unknown as Parameters<typeof GuestJobPage>[0]["job"];

  it("V-109 V-110: the guest page says what the site is with How it works, and the pay comes first, big, with how it's paid", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuestJobPage job={job} onSignUp={() => {}} onBrowse={() => {}} /></MemoryRouter></QueryClientProvider>);
    const intro = document.querySelector("[data-guest-job-intro]") as HTMLElement;
    expect(intro.textContent).toContain("Louisiana Helpr is a local job board.");
    expect(within(intro).getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/#how-it-works");
    const pay = document.querySelector("[data-guest-job-pay]") as HTMLElement;
    expect(pay.textContent).toMatch(/^Pay\$\d+/);
    expect(pay.querySelector(".text-ds-24")?.textContent).toMatch(/^\$\d+$/);
    expect(pay.querySelector("[data-guest-job-pay-explainer]")?.textContent).toContain("released to you once the work is approved");
    // Pay comes before the facts table and is not repeated in it.
    const dl = document.querySelector("[data-guest-job-page] dl") as HTMLElement;
    expect(pay.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...dl.querySelectorAll("dt")].map((d) => d.textContent)).not.toContain("Pay");
  });

  it("FTU-0514 V-109 V-112: every new string is in English and Spanish, with no em dash", () => {
    const keys = ["jw.page.directions", "jw.page.runningLate", "jw.page.reportProblem", "jw.page.applyNext", "jw.page.applyNextName"] as const;
    for (const k of keys) {
      expect(enJobWorking[k], k).toBeTruthy();
      expect(esJobWorking[k], k).toBeTruthy();
      expect(`${enJobWorking[k]}${esJobWorking[k]}`).not.toMatch(/—/);
    }
    expect(enPublic["pub.job.guestIntro"]).toBeTruthy();
    expect(esPublic["pub.job.guestIntro"]).toBeTruthy();
    expect(`${enPublic["pub.job.guestIntro"]}${esPublic["pub.job.guestIntro"]}`).not.toMatch(/—/);
  });
});
