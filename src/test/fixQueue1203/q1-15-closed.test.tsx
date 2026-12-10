/**
 * Fix queue 12-03, packet Q1-15, review round (JOB-202 / FTU-0316). Since Working's All holds every row, its collapsed
 * foot row holds more than applications that lost: expired and withdrawn ones, and a hire the poster cancelled, with
 * the Helpr's cancellation pay line. That row read "Not picked", so a Helpr being paid for a cancelled job found the
 * pay under a header saying they were not picked. It reads "Closed" now ("Cerrados" in Spanish). The not-picked card
 * itself says "Not picked this time" (the train's jl.notPicked; it said "Not selected").
 *
 * Its own file because it mounts the real AppliedJobCard, which needs the card's mock set (vi.mock is file-wide);
 * the rest of the packet is in q1-15.test.tsx and q1-15-joblist.test.tsx.
 *
 * @mutate src/components/job-card/ActivityBucketGroups.tsx | cancelled: "jh.w.g.closed" }; | cancelled: "jh.w.g.cancelled" };
 * @mutate src/lib/activityBuckets.ts |   cancelled: "Closed", |   cancelled: "Not picked",
 * @mutate src/pages/jobs/AppliedJobCard.tsx | wordInLang("jl.notPicked", "Not picked this time") | "Not selected"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// The card's network reads and heavy children, as AppliedJobCard.posterTile.test.tsx stubs them.
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useUnsettledDisputeJobIds", () => ({ useUnsettledDisputeJobIds: () => undefined }));
vi.mock("@/components/JobTracking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/JobTracking")>()),
  JobTracking: () => <div data-testid="tracker" />,
}));
vi.mock("@/components/JobConfirmation", () => ({ JobConfirmation: () => null, helperDayOfConfirmation: () => true }));
// The fee line reads the Helpr's own cancellation_fee_transfers row: none yet, so it says "About $X ... We'll tell you when it's sent".
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: null, error: null });
  return { supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), from: () => chain } };
});
vi.mock("@/components/schedule/ScheduleChangeControl", () => ({ ScheduleChangeControl: () => null, ScheduleChangeAskDialog: () => null, usePendingScheduleChange: () => ({ data: null }) }));
vi.mock("@/components/series/SeriesDatesPanel", () => ({ SeriesDatesPanel: () => null }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticWarning: vi.fn() }));
vi.mock("@/components/job-card/JobCountdown", () => ({ JobCountdown: () => null }));
vi.mock("@/pages/jobs/JobPetCareSheet", () => ({ JobPetCareSheet: () => null }));
vi.mock("@/components/PhotoProof", () => ({ PhotoProofGroup: () => null, PhotoProofDialog: () => null }));
vi.mock("@/components/job-card/JobCardMetaRow", () => ({ JobCardMetaRow: () => <div data-testid="meta" /> }));
vi.mock("@/components/job-card/useHighlightPulse", () => ({ useHighlightPulse: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));

import { AppliedJobCard } from "@/pages/jobs/AppliedJobCard";
import { ActivityBucketGroups, workingGroupWords } from "@/components/job-card/ActivityBucketGroups";
import { appliedActivityBucket, useActivityFilters } from "@/components/job-card/activityFilters";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { jobLocalDateISO } from "../helpers/jobLocalDate";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const HELPR = "helpr-1";
const POSTER = "poster-1";

function jobRow(id: string, extra: Record<string, unknown>): Job {
  return {
    id, title: `Job ${id}`, description: "Rake the front yard.", category: "yard_work", budget: 100, customer_id: POSTER,
    location: "Lafayette, LA 70503", date_needed: jobLocalDateISO(4), start_time: "09:00", helper_confirmed_at: null,
    offered_to_helper_id: null, direct_offer_status: null, ...extra,
  } as unknown as Job;
}
function appRow(id: string, status: string, job: Job): AppliedApp {
  return { id, job_id: job.id, helper_id: HELPR, status, posterName: "Pierre B.", job } as unknown as AppliedApp;
}

const pending = appRow("pending", "pending", jobRow("job-pending", { status: "open" }));
const rejected = appRow("rejected", "rejected", jobRow("job-rejected", { status: "open" }));
// The poster cancelled after hiring this Helpr, and a $40 fee was charged: the Helpr is owed part of it.
const cancelledHire = appRow("cancelled-hire", "accepted", jobRow("job-cancelled", {
  status: "cancelled", helper_id: HELPR, cancelled_by: POSTER, cancellation_fee: 40, cancellation_fee_status: "charged",
  helper_fee_percent: 10,
}));
const apps = [pending, rejected, cancelledHire];

const noop = () => {};
function Card({ app }: { app: AppliedApp }) {
  return (
    <AppliedJobCard
      app={app} expandedJobIds={new Set(apps.map((a) => a.job_id))} toggleExpandedJobId={noop} helperReviewedJobIds={new Set()}
      userId={HELPR} onHelperResponse={noop} respondingHelperAppId={null} onComplete={noop} completingJobId={null}
      onResolveRevision={noop} onHelperReview={noop} onDispute={noop} onViewDispute={noop} onRefresh={noop}
      disputeResponse="" setDisputeResponse={noop} respondingJobId={null} setRespondingJobId={noop}
      submittingResponse={false} setSubmittingResponse={noop} withdrawingAppId={null} setWithdrawTarget={noop}
      uploadingAttachment={null} editingMessageAppId={null} setEditingMessageAppId={noop} editMessageText=""
      setEditMessageText={noop} savingMessage={false} handleSaveMessage={noop} handleAddAttachment={noop}
      handleRemoveAttachment={noop}
    />
  );
}

function renderWorkingAll() {
  const { result } = renderHook(() => useActivityFilters({ postedJobs: [], appliedApps: apps, statusFilter: "all", searchQuery: "", userId: HELPR }));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ActivityBucketGroups items={result.current.filteredAppliedApps} getKey={(a) => a.id} bucketOf={appliedActivityBucket}
          renderItem={(a) => <Card app={a} />} labels={workingGroupWords()} revealKey={null} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("JOB-202 / FTU-0316: Working's foot row reads Closed, and the cancellation pay sits inside it", () => {
  it("JOB-202 / FTU-0316: the foot row says Closed (not Not picked); opened, it shows the poster-cancelled hire's pay line and the not-picked card", async () => {
    renderWorkingAll();
    const foot = document.querySelector<HTMLElement>('section[data-group="cancelled"]');
    expect(foot).not.toBeNull();
    const head = within(foot!).getByRole("button");
    expect(head.textContent).toContain("Closed");
    expect(head.textContent).toContain("2");
    expect(foot!.textContent).not.toContain("Not picked");
    // Collapsed: neither closed card is drawn yet.
    expect(within(foot!).queryByText(/for the cancelled job/)).toBeNull();
    fireEvent.click(head);
    // The Helpr's pay for the cancelled job, under the Closed header. $40 less the 10% fee = $36. No transfer row yet, so
    // it never says the money is on its way (Q4-60 Helpr fee line: jw.cx.feeUnknown).
    await waitFor(() => expect(within(foot!).getByText(/^About \$36 for the cancelled job\. We'll tell you when it's sent\.$/)).toBeTruthy());
    // The application that lost says so in plain words.
    expect(within(foot!).getByText("Not picked this time")).toBeTruthy();
    expect(foot!.textContent).not.toContain("Not selected");
  });

  it("JOB-202 / FTU-0316: in Spanish the foot row says Cerrados and the not-picked card says No lo eligieron esta vez", async () => {
    setLang("es");
    await ensureLangLoaded();
    renderWorkingAll();
    const foot = document.querySelector<HTMLElement>('section[data-group="cancelled"]');
    const head = within(foot!).getByRole("button");
    expect(head.textContent).toContain("Cerrados");
    fireEvent.click(head);
    await waitFor(() => expect(within(foot!).getByText("No lo eligieron esta vez")).toBeTruthy());
  });
});
