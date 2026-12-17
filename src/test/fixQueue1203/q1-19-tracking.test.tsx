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
 *
 * FTU-1729 (first-time user audit, High): "I'm on my way" was the job page's main button from 3 hours before the start
 * (helperFaceAction), but the tracker it opens and the server (helper_mark_on_the_way: on_the_way_too_early) only
 * open it 2 hours before, so the tap landed on a greyed-out copy. One constant (src/lib/onMyWayWindow.ts) now feeds
 * both, and it equals the server's interval. Proof below renders the real tracker beside the face at 2.5 h and 1.5 h.
 * @mutate src/lib/onMyWayWindow.ts | export const ON_MY_WAY_LEAD_MS = 2 * 60 * 60 * 1000; | export const ON_MY_WAY_LEAD_MS = 3 * 60 * 60 * 1000;
 * @mutate src/pages/jobs/appliedJobCard/helperFaceAction.ts | import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow"; | const ON_MY_WAY_LEAD_MS = 3 * 60 * 60 * 1000;
 * @mutate src/components/JobTrackingView.tsx | import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow"; // FTU-1729: the face reads the same 2 hours | const ON_MY_WAY_LEAD_MS = 3 * 3_600_000;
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
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { helperFaceNextStep } from "@/pages/jobs/appliedJobCard/helperFaceAction";
import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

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
    expect(await screen.findByText(/The person who posted taps .*Confirm they've arrived/)).toBeTruthy();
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

/** The job's Chicago date and HH:MM:00 start, `hours` from now (rounded down to the minute). */
function startIn(hours: number): { date: string; time: string } {
  const at = new Date(Date.now() + hours * 3600e3);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}:00` };
}

async function renderConfirmed(start: { date: string; time: string }) {
  render(
    <JobTracking
      jobId="job-2"
      helperId="helper-1"
      isHelper
      isOwner={false}
      posterName="Sam Poster"
      helperName="Yusef Helpr"
      jobDateNeeded={start.date}
      jobStartTime={start.time}
      jobStatus="accepted"
      helperConfirmedAt={AGO(20)}
      posterConfirmedAt={AGO(20)}
      helperDayofConfirmedAt={AGO(10)}
      helperOnTheWayAt={null}
      helperArrivedAt={null}
      initialTracking={null}
    />,
  );
  await act(async () => { await Promise.resolve(); });
}

describe("Q1-19 the face and the tracker open \"I'm on my way\" at the same moment (FTU-1729)", () => {
  const face = (start: { date: string; time: string }) =>
    helperFaceNextStep({ id: "job-2", status: "accepted", date_needed: start.date, start_time: start.time, helper_dayof_confirmed_at: AGO(10) }, null);

  it("FTU-1729: 2.5 hours out the face offers no \"I'm on my way\" because the tracker still has it locked", async () => {
    const start = startIn(2.5);
    await renderConfirmed(start);
    // Floor: the tracker really is locked here (its "turns on at" line is drawn).
    expect(await screen.findByText(/This button turns on at/)).toBeTruthy();
    expect(face(start)).toBeNull();
  });

  it("FTU-1729: 1.5 hours out both offer it: the face's button and an open tracker step", async () => {
    const start = startIn(1.5);
    await renderConfirmed(start);
    expect(screen.queryByText(/This button turns on at/)).toBeNull();
    expect(face(start)?.label).toBe("I'm on my way");
  });

  it("FTU-1729: one constant, equal to the server's on_the_way_too_early interval, read by the face and the tracker", () => {
    expect(ON_MY_WAY_LEAD_MS).toBe(2 * 3600e3);
    const root = resolve(__dirname, "../../..");
    const def = effectiveDefs(resolve(root, "supabase/migrations")).get("helper_mark_on_the_way");
    const sql = blankSqlComments(def?.stmt ?? "");
    expect(sql).toContain("on_the_way_too_early");
    const hours = /v_now < v_start - interval '(\d+) hours'/.exec(sql)?.[1];
    expect(Number(hours) * 3600e3).toBe(ON_MY_WAY_LEAD_MS);
    const view = blankComments(readFileSync(resolve(root, "src/components/JobTrackingView.tsx"), "utf8"));
    expect(view).toContain('import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow"');
    expect(view).not.toMatch(/3_600_000|3600e3|60 \* 60 \* 1000/);
    const faceSrc = blankComments(readFileSync(resolve(root, "src/pages/jobs/appliedJobCard/helperFaceAction.ts"), "utf8"));
    expect(faceSrc).toContain('import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow"');
  });
});
