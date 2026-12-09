/**
 * Fix queue 1203, packet Q4-60, JOB-418 review round (client side). The server now refuses a Helpr's tracker writes
 * once the job is cancelled, handed to someone else or the two are blocked (migration 20261209212000). The en-route
 * watch kept running, so a backgrounded phone went on sending refused position writes. The REAL JobTracking now stops
 * the watch when the job's realtime row shows a status outside accepted / in_progress / revision_requested, or a
 * helper_id that is not this Helpr.
 *
 * @mutate src/components/JobTracking.tsx |           onJobRow(updated);\n |
 * @mutate src/components/JobTracking.tsx |     if (tracking?.status !== "on_the_way" \|\| jobTerminal \|\| jobLeftHelper) return; |     if (tracking?.status !== "on_the_way") return;
 * @mutate src/components/tracker/enRouteJobGate.ts |   if ("helper_id" in row && row.helper_id !== undefined && row.helper_id !== helperId) return true; |
 * @mutate src/components/tracker/enRouteJobGate.ts | export const EN_ROUTE_LIVE_STATUSES: readonly string[] = ["accepted", "in_progress", "revision_requested"]; | export const EN_ROUTE_LIVE_STATUSES: readonly string[] = ["accepted", "in_progress", "revision_requested", "cancelled"];
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

const w = vi.hoisted(() => ({
  starts: 0,
  stops: 0,
  jobHandlers: [] as Array<(p: { new: Record<string, unknown> }) => void>,
}));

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
vi.mock("@/lib/jobRealtimeBus", () => ({
  subscribeJobRealtime: (_jobId: string, topic: string, handler: (p: { new: Record<string, unknown> }) => void) => {
    if (topic === "job") w.jobHandlers.push(handler);
    return () => {
      w.jobHandlers = w.jobHandlers.filter((h) => h !== handler);
    };
  },
}));
vi.mock("@/lib/enRouteLocation", () => ({
  startEnRouteWatch: ({ onMode }: { onMode: (m: string) => void }) => {
    w.starts += 1;
    queueMicrotask(() => onMode("background"));
    return { stop: () => { w.stops += 1; }, mode: null };
  },
  whenAppReturns: () => () => {},
}));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/usePermissionRationale", () => ({ usePermissionRationale: () => ({ request: async () => false }) }));

import { JobTracking } from "@/components/JobTracking";
import { jobRowEndsEnRouteWatch } from "@/components/tracker/enRouteJobGate";

const AGO = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

async function renderOnTheWay() {
  render(
    <JobTracking
      jobId="job-1"
      helperId="helper-1"
      isHelper
      isOwner={false}
      posterName="Sam Poster"
      helperName="Yusef Helpr"
      jobDateNeeded={today}
      jobStatus="in_progress"
      helperConfirmedAt={AGO(3)}
      posterConfirmedAt={AGO(3)}
      helperDayofConfirmedAt={AGO(3)}
      helperOnTheWayAt={AGO(0.2)}
      initialTracking={{ id: "t-1", status: "on_the_way", latitude: 30.4, longitude: -91.1, eta_minutes: 10, updated_at: AGO(0.1) }}
    />,
  );
  await act(async () => { await Promise.resolve(); });
}
async function jobRow(row: Record<string, unknown>) {
  await act(async () => {
    for (const h of [...w.jobHandlers]) h({ new: row });
    await Promise.resolve();
  });
}

beforeEach(() => {
  w.starts = 0;
  w.stops = 0;
  w.jobHandlers = [];
});
afterEach(() => cleanup());

describe("Q4-60 JOB-418: the en-route watch stops when the job leaves the Helpr", () => {
  it("JOB-418: a cancelled job row stops the watch and does not start it again", async () => {
    await renderOnTheWay();
    // Floor: the watch is running and the job channel is live.
    expect(w.starts).toBe(1);
    expect(w.stops).toBe(0);
    expect(w.jobHandlers.length).toBeGreaterThan(0);
    await jobRow({ id: "job-1", status: "cancelled", helper_id: "helper-1" });
    expect(w.stops).toBe(1);
    expect(w.starts).toBe(1);
  });

  it("JOB-418: a job handed to another Helpr (or reopened with nobody) stops the watch", async () => {
    await renderOnTheWay();
    await jobRow({ id: "job-1", status: "open", helper_id: null });
    expect(w.stops).toBe(1);
    cleanup();
    w.starts = 0; w.stops = 0; w.jobHandlers = [];
    await renderOnTheWay();
    await jobRow({ id: "job-1", status: "accepted", helper_id: "helper-2" });
    expect(w.stops).toBe(1);
    expect(w.starts).toBe(1);
  });

  it("JOB-418: a row that keeps the job live and this Helpr's leaves the watch running", async () => {
    await renderOnTheWay();
    await jobRow({ id: "job-1", status: "in_progress", helper_id: "helper-1", helper_on_the_way_at: AGO(0.2) });
    await jobRow({ id: "job-1", status: "revision_requested", helper_id: "helper-1" });
    expect(w.stops).toBe(0);
    expect(w.starts).toBe(1);
  });

  it("JOB-418: the gate reads only what the row carries", () => {
    expect(jobRowEndsEnRouteWatch({ status: "cancelled" }, "h")).toBe(true);
    expect(jobRowEndsEnRouteWatch({ status: "completed" }, "h")).toBe(true);
    expect(jobRowEndsEnRouteWatch({ status: "disputed" }, "h")).toBe(true);
    expect(jobRowEndsEnRouteWatch({ helper_id: "other" }, "h")).toBe(true);
    expect(jobRowEndsEnRouteWatch({ helper_id: null }, "h")).toBe(true);
    for (const status of ["accepted", "in_progress", "revision_requested"]) expect(jobRowEndsEnRouteWatch({ status, helper_id: "h" }, "h")).toBe(false);
    expect(jobRowEndsEnRouteWatch({}, "h")).toBe(false);
  });
});
