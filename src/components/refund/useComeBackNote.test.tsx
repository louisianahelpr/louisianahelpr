/**
 * JOB-486: after the poster accepts "come back and finish", the server refuses the Helpr's done until the agreed
 * start (completion_before_come_back). Mark it done is greyed with when it turns on, and turns on at that minute.
 *
 * @mutate src/components/refund/useComeBackNote.ts | const comingBack = (r: Latest) => r?.status === "coming_back" \|\| r?.closed_reason === "coming_back"; | const comingBack = (r: Latest) => r?.status === "coming_back";
 * @mutate src/components/refund/useComeBackNote.ts |     const timer = setTimeout(() => setNow(Date.now()), | const timer = setTimeout(() => {},
 * @mutate src/components/JobTracking.tsx | continueDayDoneNote(continueDay) ?? comeBackNote; | continueDayDoneNote(continueDay);
 * @mutate src/pages/jobs/AppliedJobCard.tsx | continueDayDoneNote(continueDay) ?? comeBackNote, | continueDayDoneNote(continueDay),
 * @mutate src/components/JobTrackingView.tsx |           : doneBeforeContinueDay\n            ? continueDayNote | : false\n            ? continueDayNote
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const refund = vi.hoisted(() => ({ latest: null as null | Record<string, unknown>, reads: 0 }));
vi.mock("@/lib/refundRequests", () => ({ fetchLatestRefundRequest: async () => { refund.reads += 1; return refund.latest; } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/continueDayReads", async (orig) => ({ ...(await orig<typeof import("@/lib/continueDayReads")>()), fetchContinueDay: async () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (): Record<string, unknown> => {
    const self: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "order", "limit", "single", "maybeSingle", "update", "insert"]) self[m] = () => self;
    self.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
    return self;
  };
  return { supabase: { from: chain, rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } } };
});
vi.mock("@/lib/realtimeRecovery", () => ({ subscribeWithRecovery: () => ({ close: () => {}, unsubscribe: () => {} }) }));
vi.mock("@/lib/enRouteLocation", () => ({ startEnRouteWatch: () => ({ stop: () => {}, mode: null }), whenAppReturns: () => () => {} }));
vi.mock("@/hooks/usePermissionRationale", () => ({ usePermissionRationale: () => ({ request: async () => false }) }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null, fetchJobAccessNote: async () => null }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useUnsettledDisputeJobIds", () => ({ useUnsettledDisputeJobIds: () => undefined }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));
vi.mock("@/components/job-card/JobCountdown", () => ({ JobCountdown: () => null }));

import { JobTracking } from "@/components/JobTracking";
import { AppliedJobCard } from "@/pages/jobs/AppliedJobCard";
import type { AppliedApp } from "@/components/job-card/activityConstants";
import { setLang, ensureLangLoaded } from "@/lib/i18n/language";
import { RefundsOnContext } from "./RefundsSwitch";
import { useComeBackNote } from "./useComeBackNote";

// 10:00 AM Central, Thu Dec 3 2037 (far off, so the fixture never ages; same weekdays as 2026); the agreed time is 2:00 PM the next day (2037-12-04T20:00Z).
const NOW = Date.UTC(2037, 11, 3, 16, 0, 0);
const BACK = Date.UTC(2037, 11, 4, 20, 0, 0);
const JOB = { date_needed: "2037-12-04", start_time: "14:00:00" };
const NOTE = "You can mark it done on Fri, Dec 4 at 2:00 PM, when you agreed to come back.";

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RefundsOnContext.Provider value>
      <MemoryRouter>{children}</MemoryRouter>
    </RefundsOnContext.Provider>
  </QueryClientProvider>
);
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  refund.latest = { status: "closed", closed_reason: "coming_back" };
  refund.reads = 0;
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  setLang("en");
});

function note(job = JOB, enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useComeBackNote("job-1", job, enabled), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

describe("useComeBackNote", () => {
  it("says when, for an accepted come-back (live or closed by it), and nothing for another request", async () => {
    for (const [latest, want] of [
      [{ status: "coming_back", closed_reason: null }, NOTE],
      [{ status: "closed", closed_reason: "coming_back" }, NOTE],
      [{ status: "finish_offered", closed_reason: null }, null],
      [null, null],
    ] as const) {
      refund.latest = latest as never;
      const { result, unmount } = note();
      await settle();
      expect(result.current).toBe(want);
      unmount();
    }
  });

  it("turns off at the agreed minute, not before", async () => {
    const { result } = note();
    await settle();
    await act(async () => { await vi.advanceTimersByTimeAsync(BACK - Date.now() - 1); });
    expect(result.current).toBe(NOTE);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(result.current).toBeNull();
  });

  it("reads nothing once the start has passed, or while off", async () => {
    note({ ...JOB, date_needed: "2037-12-02" });
    note(JOB, false);
    await settle();
    expect(refund.reads).toBe(0);
  });

  it("a day with no start time names the day alone", async () => {
    const { result } = note({ date_needed: "2037-12-04", start_time: null as unknown as string });
    await settle();
    expect(result.current).toBe("You can mark it done on Fri, Dec 4, when you agreed to come back.");
  });

  it("speaks Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { result } = note();
    await settle();
    expect(result.current).toMatch(/^Podrá marcarlo como hecho el .*4.* a las 2:00.*, cuando acordó volver\.$/);
  });
});

const EARLIER = new Date(NOW - 5 * 3600e3).toISOString();

describe("the Helpr's Mark it done before the agreed come-back", () => {
  const tracker = () => render(
    <JobTracking
      jobId="job-1" helperId="helper-1" isHelper isOwner={false}
      jobDateNeeded={JOB.date_needed} jobStartTime={JOB.start_time} jobStatus="in_progress"
      helperConfirmedAt={EARLIER} helperDayofConfirmedAt={EARLIER} posterConfirmedAt={EARLIER}
      helperOnTheWayAt={EARLIER} helperArrivedAt={EARLIER} helperArrivalVerifiedAt={EARLIER}
      posterConfirmedArrivalAt={EARLIER} posterConfirmedWorkingAt={EARLIER}
      proofBeforeUrls={["b.jpg"]} proofAfterUrls={["a.jpg"]} requirePhotoProof
      initialTracking={{ id: "t-1", status: "working", latitude: null, longitude: null, eta_minutes: null, updated_at: EARLIER }}
    />, { wrapper: wrap });
  const done = () => screen.getByRole("button", { name: /mark it done/i }) as HTMLButtonElement;

  it("the open card: greyed with the time; live without the agreement", async () => {
    tracker();
    await settle();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(done().disabled).toBe(true);
    // One hour before: the tracker's own 2-hours-before lock is off, the server still refuses.
    vi.setSystemTime(BACK - 3600e3);
    cleanup();
    tracker();
    await settle();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(done().disabled).toBe(true);
    cleanup();
    refund.latest = null;
    tracker();
    await settle();
    expect(done().disabled).toBe(false);
  });

  it("the collapsed card's face never leads with it", async () => {
    const job = {
      id: "job-1", title: "Pressure wash the driveway", description: "Front driveway.", category: "cleaning", budget: 120,
      status: "in_progress", customer_id: "poster-1", helper_id: "helper-1", location: "New Orleans, LA", ...JOB, payment_status: "escrow",
      helper_confirmed_at: EARLIER, helper_dayof_confirmed_at: EARLIER, poster_confirmed_at: EARLIER, helper_on_the_way_at: EARLIER,
      helper_arrived_at: EARLIER, poster_confirmed_arrival_at: EARLIER, poster_confirmed_working_at: EARLIER,
      require_photo_proof: true, proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
    };
    const app = { id: "app-1", job_id: "job-1", helper_id: "helper-1", status: "accepted", closed_reason: null, posterName: "Poster P", job } as unknown as AppliedApp;
    const props = { app, expandedJobIds: new Set(), helperReviewedJobIds: new Set(), userId: "helper-1", toggleExpandedJobId: () => {},
      initialTracking: { id: "t", status: "working", latitude: null, longitude: null, eta_minutes: null, updated_at: EARLIER },
    } as unknown as Parameters<typeof AppliedJobCard>[0];
    render(<AppliedJobCard {...props} />, { wrapper: wrap });
    await settle();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /mark it done/i })).toBeNull();
  });
});
