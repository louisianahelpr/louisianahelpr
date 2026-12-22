/**
 * JOB-259: the Helpr's location watch stopped the moment the job card unmounted (Messages, another tab), while the
 * poster's map went on pulsing over the last point. The watch now lives at the app's root until the row leaves
 * "on the way", and the poster is told how long ago the Helpr was seen.
 *
 * @mutate src/lib/enRouteWatchStore.ts | held.holders <= 0 && !appKeeps && | held.holders <= 0 &&
 * @mutate src/components/tracker/EnRouteWatcher.tsx | row.status !== "on_the_way") endEnRouteWatch(trackingId); | row.status === "never") endEnRouteWatch(trackingId);
 * @mutate src/components/tracker/useLastSeen.ts |  \|\| now - at <= LIVE_FOR_MS |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

type Handler = (p: { new: Record<string, unknown> }) => void;
const w = vi.hoisted(() => ({
  starts: 0, stops: 0, rows: [] as unknown[], jobs: [] as unknown[],
  onPosition: null as ((p: { lat: number; lng: number; at: number }) => void) | null,
  writes: [] as unknown[], bus: { job: [] as unknown[], tracking: [] as unknown[] },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const self: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "in", "order", "limit"]) self[m] = () => self;
      self.update = (v: unknown) => { w.writes.push(v); return self; };
      self.then = (resolve: (v: unknown) => void) => resolve({ data: table === "jobs" ? w.jobs : w.rows, error: null });
      return self;
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/jobRealtimeBus", () => ({
  subscribeJobRealtime: (_job: string, topic: "job" | "tracking", cb: unknown) => {
    w.bus[topic].push(cb);
    return () => { w.bus[topic] = w.bus[topic].filter((x) => x !== cb); };
  },
}));
vi.mock("@/lib/enRouteLocation", () => ({
  startEnRouteWatch: (o: { onMode: (m: string) => void; onPosition: typeof w.onPosition }) => {
    w.starts += 1;
    w.onPosition = o.onPosition;
    queueMicrotask(() => o.onMode("background"));
    return { stop: () => { w.stops += 1; } };
  },
  whenAppReturns: () => () => {},
}));

import EnRouteWatcher from "@/components/tracker/EnRouteWatcher";
import { endEnRouteWatch, liveEnRouteWatchIds, useEnRouteWatch } from "@/lib/enRouteWatchStore";
import { lastSeen } from "@/components/tracker/useLastSeen";
import { askForEnRouteCheck } from "@/lib/enRouteCheckEvent";

function Card({ active = true }: { active?: boolean }) {
  return <p>{useEnRouteWatch("t-1", "job-1", active).mode ?? "none"}</p>;
}
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const ROW = { id: "t-1", job_id: "job-1", status: "on_the_way", updated_at: new Date().toISOString() };
const MINE = { id: "job-1", status: "accepted", helper_id: "me" };

beforeEach(() => { w.starts = 0; w.stops = 0; w.rows = [ROW]; w.jobs = [MINE]; w.writes = []; w.bus = { job: [], tracking: [] }; });
afterEach(() => { cleanup(); endEnRouteWatch("t-1"); });

describe("JOB-259: the en-route watch outlives the job card", () => {
  it("keeps one watch running, and writing, after the card is gone", async () => {
    const card = render(<Card />);
    render(<EnRouteWatcher userId="me" />);
    await flush();
    expect(screen.getByText("background")).toBeTruthy();
    expect(w.starts).toBe(1);
    card.unmount();
    expect(w.stops).toBe(0);
    w.onPosition?.({ lat: 30.1, lng: -92.1, at: Date.now() });
    expect(w.writes).toHaveLength(1);
  });

  it("starts with no card open, and stops when the row moves on to arrived", async () => {
    render(<EnRouteWatcher userId="me" />);
    await flush();
    expect(w.starts).toBe(1);
    act(() => { (w.bus.tracking[0] as Handler)({ new: { id: "t-1", status: "arrived" } }); });
    expect(w.stops).toBe(1);
    expect(liveEnRouteWatchIds()).toEqual([]);
  });

  it("stops when the job leaves this Helpr, and when they sign out", async () => {
    const app = render(<EnRouteWatcher userId="me" />);
    await flush();
    act(() => { (w.bus.job[0] as Handler)({ new: { status: "cancelled", helper_id: "me" } }); });
    expect(w.stops).toBe(1);
    act(() => askForEnRouteCheck());
    await flush();
    expect(w.starts).toBe(2);
    app.unmount();
    expect(w.stops).toBe(2);
  });

  it("shares nothing for a job that is someone else's now", async () => {
    w.jobs = [{ ...MINE, helper_id: "other" }];
    render(<EnRouteWatcher userId="me" />);
    await flush();
    expect(w.starts).toBe(0);
  });

  it("the open card ends it when the status moves on, app watcher or not", async () => {
    render(<EnRouteWatcher userId="me" />);
    const card = render(<Card />);
    await flush();
    card.rerender(<Card active={false} />);
    expect(liveEnRouteWatchIds()).toEqual([]);
    expect(w.stops).toBe(w.starts);
  });
});

describe("JOB-259: the poster reads how old the point is", () => {
  const now = Date.parse("2026-12-21T18:00:00Z");
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  it("says nothing while points arrive, then minutes, then hours", () => {
    expect(lastSeen(ago(4), now)).toBeNull();
    expect(lastSeen(null, now)).toBeNull();
    expect(lastSeen(ago(12), now)).toEqual({ key: "trk.seen.min", n: "12" });
    expect(lastSeen(ago(125), now)).toEqual({ key: "trk.seen.hr", n: "2" });
  });
});
