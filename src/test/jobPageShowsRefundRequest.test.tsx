/**
 * Q2694 (audit 1102e row 6, job-refund-poster-375.png / job-refund-helpr-375.png): the job page never showed an open
 * refund request. RefundsSwitchProvider wrapped only the job lists (JobsSection), so the page never read the
 * refund_requests switch, and it drew no RefundRequestPanel. Now the page draws the cards' own panel, behind the same
 * switch: the Helpr asked sees the amount, the reason, the answer-by and Answer (Accept / Say no); the poster sees
 * what they asked and that Eli has until when to answer.
 *
 * Switch on: drawn through the admin job preview's "Refund asked" stage (made-up job, nothing sent). Switch off: the
 * preview forces refund_requests on for that stage (Q2683, admin preview only), so the off cases draw the job page
 * itself (JobPage, as /jobs/:id draws it), fed the same made-up job by the preview backend with no switch forced, and
 * the switch read answered off (nothing about the refund shows: the switch still gates it).
 *
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             {party && (isPoster \|\| isHired) && !!job.helper_id && !job.is_group_job && ( |             {false && (
 *
 * Lead look 11-02 (refund-poster-375.png): the poster's tracker still said "Next: approve Eli's work" with Approve
 * leading the row, beside the refund's own "Waiting on Eli R. to answer"; the Helpr's tracker said "Lexi has until
 * ... to check it" beside "Next: answer Lexi L.'s refund request". While the request is open the refund line is the
 * one next step: the tracker drops its "Next:" line on both sides, and Approve and "Something's not right" leave the
 * poster's row (both come back once the request is withdrawn or answered).
 *
 * @mutate src/pages/jobs/jobPage/JobPage.tsx |             hideNext={refundOpen \|\| (isPoster && (!continueDay.row \|\| continueDay.row.status === "set") && !noShowLead && posterWait !== "confirm_arrival" && showsNow(dayJob, trackingStatus)) \|\| (isPoster && open && applicants.isError)} |             hideNext={(isPoster && (!continueDay.row \|\| continueDay.row.status === "set") && !noShowLead && posterWait !== "confirm_arrival" && showsNow(dayJob, trackingStatus)) \|\| (isPoster && open && applicants.isError)}
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     const cardLead = !step && cardSteps && flows.leadCount > 0 && !disputeOpen; |     const cardLead = !step && cardSteps && flows.leadCount > 0;
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const notRight = approveWait && flows.ready && !disputeOpen ? flows.notRight : null; |   const notRight = approveWait && flows.ready ? flows.notRight : null;
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |   const disputeOpen = status === "disputed" \|\| !!job.has_active_dispute \|\| refundOpen; |   const disputeOpen = status === "disputed" \|\| !!job.has_active_dispute;
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// JOB-208: the page's live channels (useJobPageLive) are not under test here.
vi.mock("@/lib/jobRealtimeBus", async (orig) => ({ ...(await orig<typeof import("@/lib/jobRealtimeBus")>()), subscribeJobRealtime: () => () => {} }));
vi.mock("@/lib/userRealtimeBus", async (orig) => ({ ...(await orig<typeof import("@/lib/userRealtimeBus")>()), subscribeUserRealtime: () => () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, isLoading: false, isAdmin: true, adminStatus: "admin", profile: null, profileQuery: { status: "success", fetchStatus: "idle" }, refresh: async () => undefined }),
}));
// The switch read runs only for a signed-in session (useFeature -> useAuthReady): the admin's.
vi.mock("@/hooks/useAuthReady", () => ({
  useAuthReady: () => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, isReady: true }),
}));

import JobPreviewPage from "@/pages/admin/preview/JobPreviewPage";
import JobPage from "@/pages/jobs/jobPage/JobPage";
import { installPreviewFetch } from "@/pages/admin/preview/previewBackend";
import { previewSample } from "@/pages/admin/preview/jobPreviewSamples";

const realFetch = globalThis.fetch;
let refundsOn = true;

beforeEach(() => {
  Element.prototype.scrollTo = function scrollTo() {};
  // Underneath the preview: only sign-in and the feature-switch read pass through (previewBackend.ts); answer the
  // switch read with refund_requests on or off, everything else empty.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = url.includes("/rpc/feature_switches_for_me") ? JSON.stringify({ refund_requests: refundsOn }) : "[]";
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  uninstallBackend?.();
  uninstallBackend = null;
  globalThis.fetch = realFetch;
});

function renderStage(viewer: "poster" | "helpr") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/admin/preview/job?stage=refund&viewer=${viewer}`]}>
        <Routes><Route path="/admin/preview/job" element={<JobPreviewPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * The job page itself (no preview screen, so no forced switch): the refund stage's made-up job answers its reads, and
 * the feature-switch read passes through to the test's fetch, answered with refundsOn.
 */
let uninstallBackend: (() => void) | null = null;
function renderJobPageDirect(viewer: "poster" | "helpr") {
  const sample = { ...previewSample("refund", viewer), switchesOn: [] as string[] };
  ({ uninstall: uninstallBackend } = installPreviewFetch({
    supabaseUrl: (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "",
    sample: () => sample,
    ownUserId: () => null,
    onBlocked: () => {},
  }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/jobs/${sample.jobId}`]}>
        <Routes><Route path="/jobs/:id" element={<JobPage id={sample.jobId} userId={sample.userId} />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const refundBlock = () => document.querySelector("[data-job-refund]");
/** Whether the bar's "..." menu (owner pick 11-08, JP2) lists an action: opened, read, closed again. */
async function menuOffers(name: string): Promise<boolean> {
  const more = document.querySelector<HTMLElement>("[data-row-more]");
  if (!more) return false;
  fireEvent.click(more);
  const sheet = await screen.findByRole("dialog", { name: "More options" });
  const found = within(sheet).queryByRole("button", { name }) !== null;
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  return found;
}

describe("the job page shows an open refund request (Q2694)", () => {
  it("the Helpr asked sees the amount, the reason, the answer-by and Answer", async () => {
    refundsOn = true;
    renderStage("helpr");
    await screen.findAllByText(previewSample("refund", "helpr").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(refundBlock()?.textContent ?? "").toMatch(/asked for \$40(\.00)? back/), { timeout: 10000 });
    const text = refundBlock()?.textContent ?? "";
    expect(text).toContain("Only the front yard was done; the side yard was skipped.");
    expect(text).toMatch(/Answer by /);
    expect(refundBlock()?.querySelector("button")?.textContent ?? "").toMatch(/Answer/);
  }, 30000);

  it("the poster who asked sees what they asked and until when the Helpr has to answer", async () => {
    refundsOn = true;
    renderStage("poster");
    await screen.findAllByText(previewSample("refund", "poster").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(refundBlock()?.textContent ?? "").toMatch(/You asked .* for \$40(\.00)? back/), { timeout: 10000 });
    expect(refundBlock()?.textContent ?? "").toMatch(/has until .* to answer/);
  }, 30000);

  it("the poster's page has one next line while the request is open: no tracker 'Next: approve', no Approve button", async () => {
    refundsOn = true;
    renderStage("poster");
    await waitFor(() => expect(refundBlock()?.textContent ?? "").toMatch(/Waiting on .* to answer/), { timeout: 10000 });
    const steps = document.querySelector("[data-job-steps]")?.textContent ?? "";
    expect(steps).not.toMatch(/approve/i);
    const approve = screen.queryAllByRole("button").filter((b) => /^approve/i.test((b.textContent ?? "").trim()));
    expect(approve).toHaveLength(0);
    // Lead 11-02: one path at a time: no "Something's not right" (the approve sheet's fix form) while it waits.
    expect(await menuOffers("Something's not right")).toBe(false);
  }, 30000);

  it("the Helpr's tracker does not contradict the refund line (no 'has until ... to check it')", async () => {
    refundsOn = true;
    renderStage("helpr");
    await waitFor(() => expect(refundBlock()?.textContent ?? "").toMatch(/refund request/), { timeout: 10000 });
    const steps = document.querySelector("[data-job-steps]")?.textContent ?? "";
    expect(steps).not.toMatch(/to check it/);
  }, 30000);

  it("with the switch off, the poster's approve step is back (the yield is the refund's, not the stage's)", async () => {
    refundsOn = false;
    renderJobPageDirect("poster");
    await screen.findAllByText(previewSample("refund", "poster").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(document.querySelector("[data-job-steps]")?.textContent ?? "").toMatch(/approve/i), { timeout: 10000 });
    const approve = screen.queryAllByRole("button").filter((b) => /^approve/i.test((b.textContent ?? "").trim()));
    expect(approve.length).toBeGreaterThan(0);
    // Owner pick 11-08 (JP2): the complaint is in the bar's "..." menu, one tap from Approve.
    expect(await menuOffers("Something's not right")).toBe(true);
  }, 30000);

  it("with the switch off, nothing about the refund shows", async () => {
    refundsOn = false;
    renderJobPageDirect("helpr");
    await screen.findAllByText(previewSample("refund", "helpr").job.title, undefined, { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(document.body.textContent ?? "").not.toContain("the side yard was skipped");
  }, 30000);
});
