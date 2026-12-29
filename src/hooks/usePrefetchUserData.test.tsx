// usePrefetchUserData warms caches for likely-next-tapped screens after
// the Dashboard mounts. Bugs here either fire prefetches before the
// dashboard finishes loading (slows initial paint) or never fire (next-
// nav feels sluggish).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const fetchReferralMock = vi.fn();
const prefetchActivityCoresMock = vi.fn();
const prefetchRouteMock = vi.fn();
const prefetchPayoutSetupMock = vi.fn();
// The settle gate (Q1158): by default the page has settled, so the warm-up
// goes straight to its idle callback; the gate's own tests capture it instead.
const whenPageSettledMock = vi.fn((cb: () => void) => {
  cb();
  return () => {};
});
const isConstrainedNetworkMock = vi.fn(() => false);

vi.mock("@/hooks/useReferralData", () => ({
  fetchReferralData: (...args: unknown[]) => fetchReferralMock(...args),
}));
vi.mock("@/hooks/useActivityData", () => ({
  prefetchActivityCores: (...args: unknown[]) => prefetchActivityCoresMock(...args),
}));
vi.mock("@/lib/routePrefetch", () => ({
  prefetchRoute: (...args: unknown[]) => prefetchRouteMock(...args),
  whenPageSettled: (cb: () => void) => whenPageSettledMock(cb),
  isConstrainedNetwork: () => isConstrainedNetworkMock(),
}));
// payoutSetupQueries was NOT mocked until 2026-09-21, so this spec imported the
// real module and every render fired a live edge-fn/Stripe prefetch against
// prod — and the "SLOW class" warm-up the hook exists to add was asserted by
// nothing at all: deleting the call left the file green.
vi.mock("@/lib/payoutSetupQueries", () => ({
  prefetchPayoutSetup: (...args: unknown[]) => prefetchPayoutSetupMock(...args),
}));

import { usePrefetchUserData } from "./usePrefetchUserData";

let originalRIC: typeof window.requestIdleCallback | undefined;

beforeEach(() => {
  fetchReferralMock.mockReset().mockResolvedValue({});
  prefetchActivityCoresMock.mockReset();
  prefetchRouteMock.mockReset();
  prefetchPayoutSetupMock.mockReset();
  whenPageSettledMock.mockReset().mockImplementation((cb: () => void) => {
    cb();
    return () => {};
  });
  isConstrainedNetworkMock.mockReset().mockReturnValue(false);
  // Default: requestIdleCallback present and runs synchronously
  originalRIC = window.requestIdleCallback;
  Object.defineProperty(window, "requestIdleCallback", {
    configurable: true,
    writable: true,
    value: (cb: () => void) => {
      cb();
      return 0;
    },
  });
});

afterEach(() => {
  if (originalRIC) {
    Object.defineProperty(window, "requestIdleCallback", {
      configurable: true,
      writable: true,
      value: originalRIC,
    });
  } else {
    Reflect.deleteProperty(window, "requestIdleCallback");
  }
});

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { wrapper, client };
}

describe("usePrefetchUserData", () => {
  it("does NOT prefetch when userId is undefined", () => {
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData(undefined), { wrapper });
    expect(fetchReferralMock).not.toHaveBeenCalled();
    expect(prefetchActivityCoresMock).not.toHaveBeenCalled();
    expect(prefetchRouteMock).not.toHaveBeenCalled();
    expect(prefetchPayoutSetupMock).not.toHaveBeenCalled();
  });

  // 2026-12-29 (request budgets): the invite tab's four reads ran on every /jobs load; only that tab needs them.
  it("prefetches the activity data with the userId, and never the invite tab's reads", async () => {
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });

    await vi.waitFor(() => expect(prefetchActivityCoresMock).toHaveBeenCalledWith(expect.anything(), "user-1"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchReferralMock).not.toHaveBeenCalled();
  });

  it("prefetches the 3 likely-next-nav route chunks, and only those", () => {
    // The title said "all 4 … (posts, jobs, jobs, profile)" until
    // 2026-09-21. The hook has always warmed three; there is no /jobs
    // prefetch. Asserting the exact SET, not three `toContain`s, so a
    // silently-dropped or silently-added route is visible either way.
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });

    const routes = prefetchRouteMock.mock.calls.map((c) => c[0]);
    expect(routes.slice().sort()).toEqual(["/jobs", "/posts", "/profile"]);
  });

  it("warms the SLOW Stripe-class payout query — the whole point of the hook", async () => {
    const { wrapper, client } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });
    await vi.waitFor(() => expect(prefetchPayoutSetupMock).toHaveBeenCalledWith(client, "user-1"));
  });

  it("falls back to setTimeout when requestIdleCallback unavailable", async () => {
    Reflect.deleteProperty(window, "requestIdleCallback");
    vi.useFakeTimers();
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });

    // Before timeout: nothing fired
    expect(fetchReferralMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);

    // After 400ms timeout: fired
    expect(prefetchRouteMock).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(prefetchActivityCoresMock).toHaveBeenCalledWith(expect.anything(), "user-1"));
    vi.useRealTimers();
  });

  // Q1158: "idle" is the main thread, and the main thread is idle while the
  // Dashboard waits on its own reads, so the warm-up went out beside them
  // (cold /home, 375, Slow 4G: every warm-up started ~0.1 s after first draw).
  it("warms NOTHING until the page has settled, then everything", async () => {
    let settle: (() => void) | undefined;
    whenPageSettledMock.mockImplementation((cb: () => void) => {
      settle = cb;
      return () => {};
    });
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });

    expect(whenPageSettledMock).toHaveBeenCalledTimes(1);
    expect(fetchReferralMock).not.toHaveBeenCalled();
    expect(prefetchActivityCoresMock).not.toHaveBeenCalled();
    expect(prefetchRouteMock).not.toHaveBeenCalled();
    expect(prefetchPayoutSetupMock).not.toHaveBeenCalled();

    settle!();
    await vi.waitFor(() => expect(prefetchActivityCoresMock).toHaveBeenCalledWith(expect.anything(), "user-1"));
    expect(prefetchRouteMock).toHaveBeenCalledTimes(3);
    expect(prefetchPayoutSetupMock).toHaveBeenCalledTimes(1);
  });

  it("stops waiting on unmount, so a page left early warms nothing", () => {
    const stop = vi.fn();
    whenPageSettledMock.mockImplementation(() => stop);
    const { wrapper } = makeWrapper();
    const { unmount } = renderHook(() => usePrefetchUserData("user-1"), { wrapper });
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  // Q2705 pass 2: the readers load inside the idle callback; a page left before they arrive warms nothing.
  it("warms no data when the page is left while the warm-up code is still loading", async () => {
    const { wrapper } = makeWrapper();
    const { unmount } = renderHook(() => usePrefetchUserData("user-1"), { wrapper });
    expect(prefetchRouteMock).toHaveBeenCalledTimes(3);
    unmount();
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchReferralMock).not.toHaveBeenCalled();
    expect(prefetchActivityCoresMock).not.toHaveBeenCalled();
    expect(prefetchPayoutSetupMock).not.toHaveBeenCalled();
  });

  it("warms nothing on Save-Data / a 2G-class link", () => {
    isConstrainedNetworkMock.mockReturnValue(true);
    const { wrapper } = makeWrapper();
    renderHook(() => usePrefetchUserData("user-1"), { wrapper });
    expect(whenPageSettledMock).not.toHaveBeenCalled();
    expect(fetchReferralMock).not.toHaveBeenCalled();
    expect(prefetchRouteMock).not.toHaveBeenCalled();
    expect(prefetchPayoutSetupMock).not.toHaveBeenCalled();
  });

  it("re-prefetches when userId changes (account swap)", async () => {
    const { wrapper } = makeWrapper();
    const { rerender } = renderHook(
      ({ uid }) => usePrefetchUserData(uid),
      { wrapper, initialProps: { uid: "user-1" as string | undefined } },
    );

    await vi.waitFor(() => expect(prefetchActivityCoresMock).toHaveBeenCalledWith(expect.anything(), "user-1"));

    rerender({ uid: "user-2" });
    await vi.waitFor(() => expect(prefetchActivityCoresMock).toHaveBeenCalledWith(expect.anything(), "user-2"));
    expect(prefetchActivityCoresMock).toHaveBeenCalledTimes(2);
  });
});

// @mutate src/hooks/usePrefetchUserData.ts | setTimeout(cb, 400); | setTimeout(cb, 4000);
// @mutate src/hooks/usePrefetchUserData.ts | const stopWaiting = whenPageSettled(() => idle(() => { | const stopWaiting = ((f: () => void) => { f(); return () => {}; })(() => idle(() => {
// @mutate src/hooks/usePrefetchUserData.ts | prefetchPayoutSetup(queryClient, userId); | void 0;
// @mutate src/hooks/usePrefetchUserData.ts |         if (cancelled) return; |         if (cancelled) void 0;
