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
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {isHired && <HelprPayoutHeldNotice job={job} hired />}{ | {
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {primary && viewer.action.kind === "apply" && canApply && <ApplyNextLine posterFirst={posterFirst} />} | {null}
 * @mutate src/pages/jobs/jobPage/JobDetailsText.tsx | "line-clamp-[8] lg:line-clamp-none" | "line-clamp-2 lg:line-clamp-none"
 * @mutate src/components/dashboard/GuestJobPage.tsx |           {when && <FactRow |           {pay && <FactRow label={pay.label}>{pay.value}</FactRow>}{when && <FactRow
 *
 * Review round (12-07):
 * FTU-0514: Directions opens Maps through a real anchor click (openMapsLink), never window.open, which the native
 *   WebView swallows for maps:// and geo:.
 * FTU-1738: after Mark done the hired Helpr's page says who approves and by when (approveDeadlineMs); the "Nice work"
 *   sheet has "Finish payout setup" before "You're paid" while payouts are not ready.
 * FTU-0381: the stuck rule reads the job's estimated_hours (a job past midnight is not stuck before its hours are up).
 * @mutate src/pages/jobs/jobPage/hiredPageMore.tsx | go: () => openMapsLink(where) | go: () => { window.open(mapsSearchUrl(where), "_blank", "noopener"); }
 * @mutate src/lib/mapsLink.ts |   a.click(); |   window.open(href, "_blank", "noopener");
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | helprCancelled, approveBy, approveLeft, crew: | helprCancelled, approveLeft, crew:
 * @mutate src/components/whatNext/HelperDoneWhatNext.tsx |         ...payoutSetupStep(payoutPending), |
 * @mutate src/pages/jobs/jobPage/usePosterFinish.tsx |     estimated_hours: job.estimated_hours ?? null, |     estimated_hours: null,
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | no_show_reported_at, estimated_hours, accepted_at"; | no_show_reported_at, accepted_at";
 *
 * FTU-0359 (12-09): someone looking at an open job reads the sheet's facts on the page too (Closes / Starts, open crew
 *   spots, who can apply, urgent) and can Save it with the same bookmark and saved list as Browse.
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | ${t("jw.payPerVisit")}`}</FactRow>}{!isHired && !isPoster && <OpenJobFacts job={job} />} | ${t("jw.payPerVisit")}`}</FactRow>}
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | {!isPoster && !isHired && job.status === "open" && <SaveJobControl jobId={job.id} userId={userId} />} |
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | recurrence_end_date, crew_spots_open, credential_tier, is_urgent"; | recurrence_end_date, crew_spots_open";
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";

const POSTER = "11111111-1111-1111-1111-111111111111";
const HELPR = "22222222-2222-2222-2222-222222222222";
// The job's day in Central (job days resolve there, src/test/helpers/jobLocalDate.ts): a device-local today was a
// future day on CI (UTC) every evening from 6 PM Central, so "the start passed" did not hold.
const today = jobLocalDateISO();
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
    for (const m of ["select", "eq", "not", "in", "order", "limit", "is", "or", "neq", "gt", "gte", "lt", "lte", "range", "filter", "match", "upsert", "delete"]) b[m] = () => b;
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
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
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
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/TrackingMap", () => ({ TrackingMap: () => null }));
vi.mock("@/components/jobs/InstantBookPanel", () => ({ InstantBookPanel: () => null }));
vi.mock("@/lib/declutter/api", () => ({
  fetchSellerCard: async () => ({ name: "Rhonda Dupre", avatarUrl: null, joinedAt: "2025-03-10T12:00:00Z" }),
  fetchSellerRating: async () => null,
}));

import JobPage from "@/pages/jobs/jobPage/JobPage";
import { act } from "@testing-library/react";
import { announceTransition, HelperDoneWhatNextHost } from "@/components/whatNext/HelperDoneWhatNext";
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enNextStep } from "@/lib/i18n/enNextStep";
import { esNextStep } from "@/lib/i18n/esNextStep";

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
  vi.restoreAllMocks();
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
    renderPage("poster", { date_needed: jobLocalDateISO(-3) });
    const { row } = await waitFor(() => { const r = rowAndMenu(); expect(r.row).toContain("Mark done and release"); return r; });
    expect(row[row.length - 1]).toBe("Mark done and release");
  });

  it("FTU-0381: a job whose estimated hours run past now is not stuck yet: the release stays in More options", async () => {
    // The same three-days-ago job as above leads with the release; 200 estimated hours put its end days ahead.
    // The page's party read carries the column (the reads are stubbed here).
    expect(readFileSync(resolve(__dirname, "../../pages/jobs/jobPage/useJobPage.ts"), "utf8")).toMatch(/const PARTY_COLUMNS =[^;]*\bestimated_hours\b/);
    renderPage("poster", { date_needed: jobLocalDateISO(-3), estimated_hours: 200 });
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const { row, menu } = rowAndMenu();
    expect(row).not.toContain("Mark done and release");
    expect(menu).toContain("Mark done and release");
  });
});

describe("Q3-33 hired Helpr", () => {
  it("FTU-1737 FTU-0514: before I'm on my way, Message sits beside the step (no Open in Jobs); More options has Directions and Running late", async () => {
    // Running late reads the job's day in Louisiana (canSayLate: isJobDayInLouisiana, as ConfirmedSection does), so
    // these two Helpr cases date the job on today's Central day; 23:59 Central that day is still ahead.
    renderPage("helpr", { status: "accepted", helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59", date_needed: jobLocalDateISO() });
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    const { row, menu } = rowAndMenu();
    expect([...row, ...menu]).not.toContain("Open in Jobs");
    expect(row[0]).toMatch(/^Message /);
    expect(row).toEqual([row[0], "Confirm you'll be at the job"]);
    expect(menu).toEqual(expect.arrayContaining(["Directions", "Running late", "Cancel job"]));
    expect(menu).not.toContain("Report a problem");
  });

  it("FTU-0514: once on the way, More options has Report a problem (the dispute dialog) and Directions", async () => {
    renderPage("helpr", { status: "accepted", helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59", date_needed: jobLocalDateISO() });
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
    // FTU-0339: no Stripe account yet, so "Set up payouts", and the pay is paid after the job, not on setup.
    expect(notice.textContent).toMatch(/set up payouts/i);
    expect(notice.textContent).toMatch(/your \$\d+ is paid after the job, once your bank is added/);
    expect(within(notice).getByRole("button", { name: "Set up payouts" }).className).not.toMatch(/btn-grad-primary/);
    cleanup();
    S.profile = { id: HELPR, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    renderPage("helpr");
    await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
    expect(document.querySelector("[data-payout-setup-job]")).toBeNull();
  });
});

describe("FTU-0322: the hired Helpr's job page asks for the ID check, as the Working card does", () => {
  // Offer notices land on this page, and the server refuses I'm on my way without the ID check
  // (enforce_identity_before_start), so a Helpr who stays on the page must see the step here too.
  // @mutate src/pages/jobs/jobPage/JobPage.tsx | {isHired && <HelprIdNeededLine job={job} />} |
  const hired = { status: "accepted", helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59", date_needed: jobLocalDateISO() };
  it("shown before I'm on my way while the ID check is needed; not once verified, not once on the way, never to a stranger", async () => {
    setIdentityCheckOn(true);
    try {
      S.profile = { id: HELPR, idv_status: null, is_seed: false, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
      renderPage("helpr", hired);
      const line = await waitFor(() => { const n = document.querySelector("[data-job-id-needed] [data-testid='identity-prompt-line']"); expect(n).toBeTruthy(); return n as HTMLElement; });
      expect(line.textContent).toMatch(/Verify your ID/);
      cleanup();
      S.profile = { id: HELPR, idv_status: "verified", is_seed: false, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
      renderPage("helpr", hired);
      await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
      expect(document.querySelector("[data-job-id-needed]")).toBeNull();
      cleanup();
      S.profile = { id: HELPR, idv_status: null, is_seed: false, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
      renderPage("helpr", { ...hired, helper_on_the_way_at: `${jobLocalDateISO()}T05:00:00Z` });
      await waitFor(() => expect(document.querySelector("[data-job-row]")).toBeTruthy());
      expect(document.querySelector("[data-job-id-needed]")).toBeNull();
      cleanup();
      renderPage("stranger", { status: "open", helper_id: null, helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59", date_needed: jobLocalDateISO(2), payment_status: null });
      await screen.findByRole("button", { name: "Apply now" }); // JOB-167: "Apply now", as on Browse
      expect(document.querySelector("[data-job-id-needed]")).toBeNull();
    } finally {
      setIdentityCheckOn(false);
    }
  });
});

describe("Q3-33 hired Helpr, review round", () => {
  it("FTU-0514: pressing Directions clicks a real Maps link (Apple Maps on the web) and never calls window.open", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    const clicked: { href: string; target: string; rel: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, target: this.target, rel: this.rel });
    });
    renderPage("helpr", { status: "accepted", helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "23:59" });
    await waitFor(() => expect(document.querySelector("[data-row-more]")).toBeTruthy());
    const anchorsBefore = document.querySelectorAll("a").length;
    fireEvent.click(document.querySelector("[data-row-more]") as HTMLElement);
    fireEvent.click(within(document.querySelector("[data-row-options]") as HTMLElement).getByRole("button", { name: "Directions" }));
    expect(clicked).toEqual([{ href: "https://maps.apple.com/?q=123%20Main%20St%2C%20Delcambre%2C%20LA%2070528", target: "_blank", rel: "noopener noreferrer" }]);
    expect(opened).not.toHaveBeenCalled();
    expect(document.querySelectorAll("a").length).toBe(anchorsBefore); // the anchor is removed after the click
  });

  it("FTU-1738: after Mark done the page says who approves and by when; past the window it says support is checking", async () => {
    renderPage("helpr", { helper_completed_at: new Date(Date.now() - 3_600_000).toISOString() });
    const line = await waitFor(() => { const n = document.querySelector("[data-job-steps] [data-next-step]"); expect(n?.textContent).toMatch(/Rhonda to approve/); return n as HTMLElement; });
    expect(line.textContent).toMatch(/^You marked it done\. Waiting on Rhonda to approve · by [A-Z][a-z]{2} \d{1,2}:\d{2}\s?[AP]M$/);
    expect(line.getAttribute("data-next-step")).toBe("them");
    cleanup();
    renderPage("helpr", { helper_completed_at: new Date(Date.now() - 30 * 3_600_000).toISOString() });
    const late = await waitFor(() => { const n = document.querySelector("[data-job-steps] [data-next-step]"); expect(n).toBeTruthy(); return n as HTMLElement; });
    expect(late.textContent).toMatch(/Helpr support is checking it/);
    expect(late.textContent).not.toMatch(/Waiting on Rhonda to approve/);
  });

  it("FTU-1738: the Nice work sheet puts Finish payout setup before You're paid while payouts are not ready, and not once they are", () => {
    S.profile = { id: HELPR, stripe_account_id: null, stripe_payouts_enabled: false };
    const qc = new QueryClient();
    const view = (
      <QueryClientProvider client={qc}><MemoryRouter><HelperDoneWhatNextHost /></MemoryRouter></QueryClientProvider>
    );
    render(view);
    act(() => announceTransition("done", "Payout requested.", { jobId: "j1", at: "2026-12-07T15:00:00Z" }));
    let steps = within(screen.getByTestId("what-next-sheet")).getAllByRole("listitem").map((li) => li.textContent ?? "");
    const setup = steps.findIndex((x) => x.startsWith("Finish payout setup"));
    expect(setup).toBeGreaterThan(-1);
    expect(steps[setup]).toContain("Your pay waits until your bank is added");
    expect(steps[setup + 1]).toMatch(/^You're paid/);
    cleanup();
    S.profile = { id: HELPR, stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    render(view);
    act(() => announceTransition("done", "Payout requested.", { jobId: "j1", at: "2026-12-07T15:00:00Z" }));
    steps = within(screen.getByTestId("what-next-sheet")).getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(steps.some((x) => x.includes("Finish payout setup"))).toBe(false);
    expect(steps.some((x) => x.startsWith("You're paid"))).toBe(true);
  });

  it("FTU-1738: the new words are in English and Spanish, with no em dash", () => {
    for (const k of ["jw.done.payoutSetup", "jw.done.payoutSetupDetail"] as const) {
      expect(enJobWorking[k], k).toBeTruthy();
      expect(esJobWorking[k], k).toBeTruthy();
      expect(`${enJobWorking[k]}${esJobWorking[k]}`).not.toMatch(/—/);
    }
    for (const k of ["ns.doneWaitApprove", "ns.thePoster"] as const) {
      expect(enNextStep[k], k).toBeTruthy();
      expect(esNextStep[k], k).toBeTruthy();
      expect(`${enNextStep[k]}${esNextStep[k]}`).not.toMatch(/—/);
    }
  });
});

describe("Q3-33 someone looking at the job", () => {
  const open = { status: "open", helper_id: null, helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "09:00", date_needed: "2033-01-10" };

  it("V-111 V-112: the person card is headed 'Posted by'; under Apply it says it's free and what happens next", async () => {
    renderPage("stranger", open);
    await screen.findByRole("button", { name: "Apply now" });
    const heading = document.querySelector("[data-posted-by-heading]");
    expect(heading?.textContent).toBe("Posted by");
    expect(heading?.className).toMatch(/text-muted-foreground/);
    await waitFor(() => expect(document.querySelector("[data-apply-next]")?.textContent).toBe("Free to apply. Rhonda picks who to hire, and we'll let you know if it's you."));
  });

  it("V-114: a short description shows in full; a long one is cut at eight lines with a regular-weight Show more", async () => {
    renderPage("stranger", { ...open, description: "Move a couch, a bed frame and a dresser between rooms and load the old mattress. About 1-2 hours; two people is ideal. Moving blankets provided." });
    await screen.findByRole("button", { name: "Apply now" });
    expect(document.querySelector("[data-details-text]")?.hasAttribute("data-clamped")).toBe(false);
    expect(document.querySelector("[data-details-more]")).toBeNull();
    cleanup();
    renderPage("stranger", { ...open, description: "Long words here. ".repeat(40) });
    await screen.findByRole("button", { name: "Apply now" });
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
    expect(pay.querySelector("[data-guest-job-pay-explainer]")?.textContent).toBe("What you take home for this job.");
    // V-110 review: the pay line does not repeat how1/how3; "held safely" is said once on the page.
    const page = document.querySelector("[data-guest-job-page]") as HTMLElement;
    expect(page.textContent?.match(/held safely/g) ?? []).toHaveLength(1);
    expect(page.textContent?.match(/Joining is free/g) ?? []).toHaveLength(0);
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
    expect(enPublic["pub.job.payTakeHome"]).toBe("What you take home for this job.");
    expect(esPublic["pub.job.payTakeHome"]).toBe("Lo que usted recibe por este trabajo.");
  });
});

describe("Q3-33 FTU-0359: the page shows the sheet's facts", () => {
  const open = { status: "open", helper_id: null, helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, poster_confirmed_arrival_at: null, poster_confirmed_working_at: null, start_time: "09:00", date_needed: "2033-01-10" };
  const factsOf = () => Object.fromEntries([...document.querySelectorAll("[data-job-facts] [data-job-fact]")].map((r) => [r.querySelector("dt")?.textContent, r.querySelector("dd")?.textContent]));

  it("FTU-0359: an open crew job shows Closes, open spots, who can apply and urgent, and a Save bookmark", async () => {
    const closes = new Date(Date.now() + 2 * 86_400_000 + 3_600_000).toISOString();
    renderPage("stranger", { ...open, expires_at: closes, is_group_job: true, helpers_needed: 3, crew_spots_open: 2, credential_tier: 2, is_urgent: true });
    await screen.findByRole("button", { name: "Apply now" });
    const facts = factsOf();
    expect(facts.Closes).toBe("2 days left");
    expect(facts.Helprs).toBe("2 spots open");
    expect(facts["Who can apply"]).toBe("Licensed pros only");
    expect(facts.Urgent).toBe("Pays a bonus on top of the price");
    const save = await screen.findByRole("button", { name: "Save job" });
    expect(save.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByRole("button", { name: "Unsave job" }).getAttribute("aria-pressed")).toBe("true"));
  });

  it("FTU-0359: a plain job shows none of the extra rows; the hired Helpr and the poster get no Save", async () => {
    renderPage("stranger", { ...open });
    await screen.findByRole("button", { name: "Apply now" });
    expect(Object.keys(factsOf())).toEqual(["When", "Where"]);
    cleanup();
    renderPage("helpr", {});
    await waitFor(() => expect(document.querySelector("[data-job-facts]")).not.toBeNull());
    expect(screen.queryByRole("button", { name: "Save job" })).toBeNull();
    cleanup();
    renderPage("poster", { ...open, expires_at: new Date(Date.now() + 86_400_000 * 5).toISOString() });
    await waitFor(() => expect(document.querySelector("[data-job-facts]")).not.toBeNull());
    expect(screen.queryByRole("button", { name: "Save job" })).toBeNull();
    expect(document.querySelector("[data-job-closes]")).toBeNull();
  });

  it("FTU-0359: the page reads the browse row's close, credential and urgent columns, and the words are in both languages with no em dash", () => {
    const src = readFileSync(resolve(__dirname, "../../pages/jobs/jobPage/useJobPage.ts"), "utf8");
    expect(src).toContain("recurrence_end_date, crew_spots_open, credential_tier, is_urgent\";");
    const keys = ["jw.page.closesRow", "jw.page.startsRow", "jw.page.helprsRow", "jw.page.spotOpen", "jw.page.spotsOpen", "jw.page.helprsNeeded", "jw.page.whoCanApply", "jw.page.licensedPros", "jw.page.licensedInsured", "jw.page.urgentRow", "jw.page.urgentValue", "jw.page.saveJob", "jw.page.unsaveJob"] as const;
    for (const k of keys) {
      expect(enJobWorking[k], k).toBeTruthy();
      expect(esJobWorking[k], k).toBeTruthy();
      expect(`${enJobWorking[k]}${esJobWorking[k]}`).not.toMatch(/—/);
    }
  });
});
