/**
 * Fix queue 12-03, packet Q1-19, FTU-0513 (first-time user audit, High). After "I've arrived" with no GPS match, the
 * Helpr read only the amber "The person who posted this job has to tap Confirm they've arrived" line, with no word on
 * whether the poster knew or what to do if nobody was home. A muted line under it now says the poster has been told and
 * names the way out (Message, or More, then Report a problem, "wasn't there or wouldn't respond").
 *
 * The REAL JobTracking (mocks as in q1-13-tracking.test.tsx): arrived, not verified, not confirmed.
 *
 * @mutate src/components/JobTrackingView.tsx | {gpsBenefitEl}{arrivalBlockReason && !isDoneStep && !updating && !isLocked ? <ArrivalWayOutNote posterName={posterName} /> : null} | {gpsBenefitEl}
 * @mutate src/components/JobTrackingView.tsx | {gpsBenefitEl}{arrivalBlockReason && !isDoneStep && | {gpsBenefitEl}{!isDoneStep &&
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const w = vi.hoisted(() => ({ mode: "background" as string, starts: 0, onReturn: null as (() => void) | null }));

function chain() {
  const self: Record<string, unknown> = {};
  for (const m of ["select", "update", "insert", "eq", "in", "is", "order", "limit", "single", "maybeSingle"]) self[m] = () => self;
  self.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  return self;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => chain(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticLight: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/realtimeRecovery", () => ({ subscribeWithRecovery: () => ({ close: () => {}, unsubscribe: () => {} }) }));
vi.mock("@/lib/enRouteLocation", () => ({
  startEnRouteWatch: ({ onMode }: { onMode: (m: string) => void }) => {
    w.starts += 1;
    queueMicrotask(() => onMode(w.mode));
    return { stop: () => {}, mode: null };
  },
  whenAppReturns: (cb: () => void) => {
    w.onReturn = cb;
    return () => {
      if (w.onReturn === cb) w.onReturn = null;
    };
  },
}));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/usePermissionRationale", () => ({ usePermissionRationale: () => ({ request: async () => false }) }));

import { JobTracking } from "@/components/JobTracking";

import { enTracker } from "@/lib/i18n/enTracker";
import { BEFORE_PHOTO_GATE_REASON } from "@/lib/lifecycleErrors";
import { esTracker } from "@/lib/i18n/esTracker";

const AGO = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const WAY_OUT = "We've told Sam. Not there? Message them, or tap More, then Report a problem, and pick \"wasn't there or wouldn't respond\".";

async function renderArrived({ isHelper = true, verified = false, owesBefore = false }: { isHelper?: boolean; verified?: boolean; owesBefore?: boolean } = {}) {
  render(
    <JobTracking
      jobId="job-1"
      helperId="helper-1"
      isHelper={isHelper}
      isOwner={!isHelper}
      posterName="Sam Poster"
      helperName="Yusef Helpr"
      jobDateNeeded={today}
      jobStatus="in_progress"
      helperConfirmedAt={AGO(3)}
      posterConfirmedAt={AGO(3)}
      helperDayofConfirmedAt={AGO(3)}
      helperOnTheWayAt={AGO(0.5)}
      helperArrivedAt={AGO(0.2)}
      helperArrivalVerifiedAt={verified ? AGO(0.2) : null}
      posterConfirmedArrivalAt={null}
      requirePhotoProof={owesBefore}
      proofBeforeUrls={owesBefore ? [] : undefined}
      initialTracking={{ id: "t-1", status: "arrived", latitude: null, longitude: null, eta_minutes: null, updated_at: AGO(0.2) }}
    />,
  );
  await act(async () => { await Promise.resolve(); });
}

afterEach(() => cleanup());

describe("Q1-19 JobTracking: the way out while waiting on the poster's arrival tap (FTU-0513)", () => {
  it("FTU-0513: arrived without a GPS match, the Helpr is told the poster knows and how to get out if nobody is there", async () => {
    await renderArrived();
    // Floor: the amber blocker this line sits under is on screen.
    expect(await screen.findByText(/has to tap .*Confirm they've arrived/)).toBeTruthy();
    expect(screen.getByText(WAY_OUT)).toBeTruthy();
    expect(WAY_OUT).not.toContain("\u2014");
    expect((esTracker as Record<string, string>)["trk.arrivalWayOut"]).toContain("{name}");
    expect((enTracker as Record<string, string>)["trk.arrivalWayOut"]).toContain("{name}");
  });

  it("FTU-0513: no such line once the arrival is GPS-verified, and never on the poster's side", async () => {
    await renderArrived({ verified: true });
    expect(screen.queryByText(WAY_OUT)).toBeNull();
    cleanup();
    // Verified but owing the before photo: a reason line shows (the photo's), still not this one.
    await renderArrived({ verified: true, owesBefore: true });
    expect(await screen.findByText(BEFORE_PHOTO_GATE_REASON)).toBeTruthy();
    expect(screen.queryByText(WAY_OUT)).toBeNull();
    cleanup();
    await renderArrived({ isHelper: false });
    expect(screen.queryByText(WAY_OUT)).toBeNull();
  });
});
