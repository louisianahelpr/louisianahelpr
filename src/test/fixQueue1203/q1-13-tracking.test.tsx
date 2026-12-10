/**
 * Fix queue 12-03, packet Q1-13, JOB-256 (Helpr side). JobTracking threw away the mode the en-route watch reported
 * (`const [, setEnRouteMode]`), so a Helpr on the way had no "sharing your location" line, and one who tapped Don't
 * Allow was never told the poster can't see them or given a way back.
 *
 * The REAL JobTracking, on the way, with the watch reporting each mode. "Try again" re-runs the watch.
 *
 * @mutate src/components/JobTracking.tsx |   const [enRouteMode, setEnRouteMode] = useState<EnRouteMode \| null>(null); |   const [, setEnRouteMode] = useState<EnRouteMode \| null>(null); const enRouteMode = null as EnRouteMode \| null;
 * @mutate src/components/JobTracking.tsx |   }, [isHelper, tracking?.status, tracking?.id, enRouteRetry, jobTerminal, jobLeftHelper]); |   }, [isHelper, tracking?.status, tracking?.id, jobTerminal, jobLeftHelper]);
 * @mutate src/components/JobTracking.tsx |     return whenAppReturns(() => setEnRouteRetry((n) => n + 1)); |     return undefined;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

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
      jobDateNeeded={today}
      jobStatus="in_progress"
      helperConfirmedAt={AGO(3)}
      posterConfirmedAt={AGO(3)}
      helperOnTheWayAt={AGO(0.2)}
      initialTracking={{ id: "t-1", status: "on_the_way", latitude: null, longitude: null, eta_minutes: null, updated_at: AGO(0.2) }}
    />,
  );
  await act(async () => { await Promise.resolve(); });
}

afterEach(() => {
  cleanup();
  w.starts = 0;
  w.onReturn = null;
});

describe("Q1-13 JobTracking en-route sharing (JOB-256)", () => {
  it("JOB-256: on the way, the Helpr is told who sees their location, keeps the screen open on web, and gets a way back when Location is off", async () => {
    w.mode = "background";
    await renderOnTheWay();
    expect(await screen.findByText("Sharing your location with Sam until you tap I've arrived.")).toBeTruthy();
    cleanup();

    w.mode = "foreground";
    await renderOnTheWay();
    expect(await screen.findByText(/Sharing your location with Sam while this screen is open\. Keep it open/)).toBeTruthy();
    cleanup();

    w.mode = "denied";
    await renderOnTheWay();
    expect(await screen.findByText(/Location is off, so Sam can't see you on the map/)).toBeTruthy();
    const before = w.starts;
    w.mode = "background";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => { await Promise.resolve(); });
    expect(w.starts).toBe(before + 1);
    expect(await screen.findByText("Sharing your location with Sam until you tap I've arrived.")).toBeTruthy();
  });

  it("JOB-256: while Location is denied, coming back to the app (from the phone's settings) starts the watch again", async () => {
    w.mode = "denied";
    await renderOnTheWay();
    expect(await screen.findByText(/Location is off, so Sam can't see you on the map/)).toBeTruthy();
    expect(w.onReturn).toBeTypeOf("function");
    const before = w.starts;
    w.mode = "background";
    await act(async () => {
      w.onReturn?.();
      await Promise.resolve();
    });
    expect(w.starts).toBe(before + 1);
    expect(await screen.findByText("Sharing your location with Sam until you tap I've arrived.")).toBeTruthy();
    // Sharing again: nothing listens for a return any more.
    expect(w.onReturn).toBeNull();
  });

  it("JOB-256: nothing listens for a return while the location is shared", async () => {
    w.mode = "background";
    await renderOnTheWay();
    expect(await screen.findByText("Sharing your location with Sam until you tap I've arrived.")).toBeTruthy();
    expect(w.onReturn).toBeNull();
  });
});
