/**
 * IPH-11 (audit 2026-12-27): the iPhone app opened with no signal and nothing kept from before. Home said "Nothing
 * scheduled yet", which it could not know, and "Checking your to-dos" without end; Declutter was grey boxes with no
 * words. Both say they are offline now, and wait as before once there is a signal. (The Inbox: useMessagesData.test.)
 *
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts |   const offlineUnread = !online && |   const offlineUnread = false &&
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts | !online && (posted.loading \|\| applied.loading); | !online && (posted.postedJobs === undefined \|\| applied.appliedApps === undefined);
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts |       todosLoading: todosLoading && !offlineUnread && |       todosLoading: todosLoading &&
 * @mutate src/pages/home/HomeDashboard.tsx | ) : !summary.offlineUnread && (summary.todosLoading | ) : (summary.todosLoading
 * @mutate src/components/declutter/declutterUi.tsx |   const skeleton = online ? bones : |   const skeleton = online \|\| !online ? bones :
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import type { User as SupaUser } from "@supabase/supabase-js";
import { setConnectivity } from "@/lib/connectivity";
import { blankComments } from "./helpers/blankNonCode";

// The jobs are read by the REAL useActivityData: it answers [] for a list never read, and a made-up answer hid that.
vi.mock("@/lib/realtimeRecovery", () => ({ subscribeWithRecovery: () => ({ close: () => {} }) }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: false, lastAnswer: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "me" }, isReady: true }) }));
vi.mock("@/pages/home/homeDashboard/useNeedsYouTodos", () => ({ useNeedsYouTodos: () => ({ todos: [], loading: true, onOldCall: () => false }), useHomeDerive: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const never = () => new Promise(() => {});
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "neq", "is", "not", "or", "limit", "gte", "lte"]) chain[m] = () => chain;
  chain.then = (a: (v: unknown) => unknown, b?: (e: unknown) => unknown) => never().then(a, b);
  return { supabase: { from: () => chain, rpc: never } };
});

import { queryKeys } from "@/lib/queryKeys";
import { useHomeSummary } from "@/pages/home/homeDashboard/useHomeSummary";
import { DeclutterGate } from "@/components/declutter/declutterUi";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
);
const home = (kept: { posted?: boolean; applied?: boolean } = {}) => {
  const qc = new QueryClient();
  if (kept.posted) qc.setQueryData(queryKeys.activity.postedLean("me"), { postedJobs: [], applicantCounts: {}, pendingApplicantCounts: {} });
  if (kept.applied) qc.setQueryData(queryKeys.activity.applied("me"), { appliedApps: [], declinedJobIds: new Set(), helperReviewedJobIds: new Set() });
  const withKept = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
  return renderHook(() => useHomeSummary({ id: "me" } as SupaUser), { wrapper: withKept }).result.current;
};

afterEach(() => { act(() => setConnectivity(true)); cleanup(); });

describe("Home", () => {
  it("no signal and nothing read: neither card claims an answer, or that one is coming", () => {
    setConnectivity(false);
    expect(home()).toMatchObject({ offlineUnread: true, upcomingFailed: true, todosFailed: true, todosLoading: false });
  });

  it("no signal but my jobs are kept from before: they are shown as they are", () => {
    setConnectivity(false);
    expect(home({ posted: true, applied: true })).toMatchObject({ offlineUnread: false, upcomingFailed: false, todosFailed: false });
  });

  it("no signal and only one of the two lists kept: still not known", () => {
    setConnectivity(false);
    expect(home({ posted: true })).toMatchObject({ offlineUnread: true, upcomingFailed: true });
    expect(home({ applied: true })).toMatchObject({ offlineUnread: true, upcomingFailed: true });
  });

  it("with a signal, the wait is a wait", () => {
    expect(home()).toMatchObject({ offlineUnread: false, upcomingFailed: false, todosLoading: true });
  });

  it("both cards use the error card's own offline words then", () => {
    const src = blankComments(readFileSync("src/pages/home/HomeDashboard.tsx", "utf8"));
    expect(src.match(/body=\{summary\.offlineUnread \? undefined : t\("home\.(todos|comingUp)FailedBody"\)\}/g)).toHaveLength(2);
  });
});

describe("Declutter", () => {
  const gate = () => render(<DeclutterGate skeleton={<p>bones</p>}><p>items</p></DeclutterGate>, { wrapper });

  it("no signal while its answer is not in: You're offline and Try again; with a signal, its bones", async () => {
    setConnectivity(false);
    gate();
    expect(await screen.findByText("Items for sale will show here once you're back online.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    act(() => setConnectivity(true));
    expect(screen.getByText("bones")).toBeTruthy();
  });
});
