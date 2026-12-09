/**
 * Fix queue 1203, packet Q4-59, FTU-0522: a "Not selected" card printed the take-home in large type, as if owed. Its
 * price is struck through with "Not paid", the same as a cancelled card (FTU-1750). Harness copied from
 * src/pages/jobs/AppliedJobCard.posterTile.test.tsx.
 *
 * @mutate src/pages/jobs/AppliedJobCard.tsx | {...(isMinimalCard && !isCancelled ? { moneyVoid: wordInLang("jw.notPaid", "Not paid") } : {})} | {...{}}
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false })); // no QueryClient here
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 })); // Q753: these cards now read the viewer's first-payout fee; no QueryClient here
vi.mock("@/hooks/useUnsettledDisputeJobIds", () => ({ useUnsettledDisputeJobIds: () => undefined }));
vi.mock("@/components/JobTracking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/JobTracking")>()),
  JobTracking: () => <div data-testid="tracker" />,
}));
vi.mock("@/components/JobConfirmation", () => ({
  JobConfirmation: () => null,
  // Day-of confirmation already in: the panel's own gate is closed, which is
  // the ordinary confirmed card. Nothing in this file depends on the gate.
  helperDayOfConfirmation: () => true,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
// The change-request control and the series dates panel read through React
// Query; this card test renders without a QueryClient and is not about them.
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
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { pinJobClock } from "@/test/helpers/pinJobClock";

pinJobClock();

const job = {
  id: "job-1", title: "Pressure wash the driveway", description: "Front driveway.", category: "cleaning", budget: 120,
  status: "accepted", customer_id: "poster-1", helper_id: "helper-2", location: "123 Main St, Lafayette, LA 70503",
  date_needed: jobLocalDateISO(1), start_time: "09:00", payment_status: "escrow",
} as unknown as Job;
const appFor = (status: string, j: Job = job) => ({ id: "app-1", job_id: j.id, helper_id: "helper-1", status, posterName: "Pierre B.", job: j }) as unknown as AppliedApp;

const noop = () => {};
function renderCard(app: AppliedApp, expanded = false, toggle = vi.fn()) {
  return render(
    <MemoryRouter>
      <AppliedJobCard
        app={app}
        expandedJobIds={new Set(expanded ? [app.job_id] : [])}
        toggleExpandedJobId={toggle}
        helperReviewedJobIds={new Set()}
        userId="helper-1"
        onHelperResponse={noop}
        respondingHelperAppId={null}
        onComplete={noop}
        completingJobId={null}
        onResolveRevision={noop}
        onHelperReview={noop}
        onDispute={noop}
        onViewDispute={noop}
        onRefresh={noop}
        disputeResponse=""
        setDisputeResponse={noop}
        respondingJobId={null}
        setRespondingJobId={noop}
        submittingResponse={false}
        setSubmittingResponse={noop}
        withdrawingAppId={null}
        setWithdrawTarget={noop}
        uploadingAttachment={null}
        editingMessageAppId={null}
        setEditingMessageAppId={noop}
        editMessageText=""
        setEditMessageText={noop}
        savingMessage={false}
        handleSaveMessage={noop}
        handleAddAttachment={noop}
        handleRemoveAttachment={noop}
      />
    </MemoryRouter>,
  );
}

describe("FTU-0522: a card that pays nothing never shows the take-home as owed", () => {
  it("FTU-0522: a Not selected card strikes the price through and says Not paid", () => {
    const { container } = renderCard(appFor("rejected"));
    const money = container.querySelector("[data-mine-face-money]");
    expect(money).not.toBeNull();
    expect(money!.querySelector("[data-mine-face-money-void]")).not.toBeNull();
    expect(money!.querySelector(".line-through")?.textContent).toMatch(/^\$\d+/);
    expect(money!.textContent).toContain("Not paid");
  });

  it("FTU-0522: a live pending application still shows the plain price", () => {
    const { container } = renderCard(appFor("pending", { ...job, helper_id: null, status: "open" } as unknown as Job));
    const money = container.querySelector("[data-mine-face-money]");
    expect(money).not.toBeNull();
    expect(money!.querySelector("[data-mine-face-money-void]")).toBeNull();
  });
});
