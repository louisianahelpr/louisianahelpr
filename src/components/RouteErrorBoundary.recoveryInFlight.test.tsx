/**
 * While a stale-chunk recovery reload is on its way, the route shows its quiet
 * reloading state — never the error card, and nothing is reported.
 *
 * nightly-webkit 34924529210 (stale-deploy · /browse and /profile, "warm, guard
 * NOT armed") caught the card BEFORE the automatic reload. Measured on the
 * preview build in WebKit, every run: `vite:preloadError` → recovery starts
 * (main.tsx calls preventDefault) → Vite resolves the import with `undefined`
 * → React.lazy throws "undefined is not an object (evaluating
 * 'e._result.default')" → "We couldn’t load this page." at +15ms → pagehide at
 * +37ms. That TypeError is not a chunk error by message, so the boundary's
 * existing `recovering` path never saw it. This drives the same sequence with
 * the REAL chunkReload module.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { resetConnectivityForTests, setConnectivity } from "@/lib/connectivity";

/** FTU-1125: offline as connectivity.ts confirms it, with a probe that answers what the browser says (no network). */
const confirmOffline = () => {
  resetConnectivityForTests(async () => navigator.onLine);
  setConnectivity(false);
};
import { MemoryRouter, Route, Routes } from "react-router-dom";

const report = vi.fn();
vi.mock("@/lib/errorLogger", () => ({
  report: (...args: unknown[]) => report(...args),
  installGlobalErrorHandlers: vi.fn(),
}));

import RouteErrorBoundary from "./RouteErrorBoundary";
import {
  __resetChunkReloadForTests,
  CHUNK_RELOAD_MAX_ATTEMPTS,
  isRecoveryReloadInFlight,
  recoverFromChunkError,
} from "@/lib/chunkReload";

/** What React.lazy throws when a prevented preload resolved the import with `undefined` (WebKit wording). */
const PreventedPreloadLazy = (): never => {
  throw new TypeError("undefined is not an object (evaluating 'e._result.default')");
};

const originalLocation = window.location;

beforeEach(() => {
  report.mockReset();
  sessionStorage.clear();
  __resetChunkReloadForTests();
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.defineProperty(window, "location", {
    value: { ...originalLocation, href: "http://localhost/browse", pathname: "/browse", replace: vi.fn() },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  // Unmount first: a card still on screen would retry when the reset below flips the state back online.
  cleanup();
  resetConnectivityForTests();
  __resetChunkReloadForTests();
  vi.restoreAllMocks();
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true, writable: true });
});

const renderRoute = () =>
  render(
    <MemoryRouter initialEntries={["/browse"]}>
      <Routes>
        <Route path="/browse" element={<RouteErrorBoundary><PreventedPreloadLazy /></RouteErrorBoundary>} />
      </Routes>
    </MemoryRouter>,
  );

// @mutate src/components/RouteErrorBoundary.tsx |     if (this.state.recovering) cancelPendingChunkRetry();\n  }\n\n  componentDidUpdate | }\n\n  componentDidUpdate
describe("Q982 (2): leaving a route that waits on a scheduled retry drops the retry", () => {
  it("unmounting the quiet boundary cancels the pending reload", async () => {
    vi.useFakeTimers();
    try {
      // Attempt 1 already happened (it reloaded this page); attempt 2 is scheduled.
      sessionStorage.setItem("helpr_chunk_reload_count", "1");
      sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now() - 1_000));
      const ChunkFail = (): never => {
        throw new Error("Failed to fetch dynamically imported module: https://x/assets/Page-abc.js");
      };
      const view = render(
        <MemoryRouter initialEntries={["/browse"]}>
          <Routes>
            <Route path="/browse" element={<RouteErrorBoundary><ChunkFail /></RouteErrorBoundary>} />
          </Routes>
        </MemoryRouter>,
      );
      expect(isRecoveryReloadInFlight()).toBe(true); // quiet state, retry scheduled
      view.unmount(); // the visitor went somewhere else
      expect(isRecoveryReloadInFlight()).toBe(false);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(window.location.replace).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RouteErrorBoundary while a recovery reload is in flight", () => {
  it("shows the quiet reloading state, not the error card, and reports nothing", () => {
    // main.tsx's vite:preloadError handler: the automatic reload starts now.
    expect(recoverFromChunkError()).toBe(true);

    renderRoute();

    expect(screen.queryByText(/We couldn’t load this page/)).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Loading/);
    expect(report).not.toHaveBeenCalled();
  });

  it("the card never commits, not even for the first fallback render", () => {
    expect(recoverFromChunkError()).toBe(true);
    // Every node React adds is recorded, so a card that commits for one frame and is then replaced by the quiet
    // state (getDerivedStateFromError not reading the flag) is caught, though the final DOM looks right.
    const container = document.body.appendChild(document.createElement("div"));
    const seen = new MutationObserver(() => {});
    seen.observe(container, { childList: true, subtree: true, characterData: true });
    render(
      <MemoryRouter initialEntries={["/browse"]}>
        <Routes>
          <Route path="/browse" element={<RouteErrorBoundary><PreventedPreloadLazy /></RouteErrorBoundary>} />
        </Routes>
      </MemoryRouter>,
      { container },
    );
    const added = seen.takeRecords().flatMap((r) => [...r.addedNodes].map((n) => n.textContent ?? ""));
    seen.disconnect();
    expect(added.length).toBeGreaterThan(0);
    expect(added.join(" ")).not.toMatch(/We couldn’t load this page/);
    container.remove();
  });

  it("an ordinary render bug while the reload is on its way is not reported either (the page is leaving)", () => {
    // Not a chunk error, so only componentDidCatch's in-flight check keeps it quiet and unreported.
    expect(recoverFromChunkError()).toBe(true);
    const RenderBug = (): never => {
      throw new TypeError("undefined is not an object (evaluating 'job.title')");
    };
    render(
      <MemoryRouter initialEntries={["/browse"]}>
        <Routes>
          <Route path="/browse" element={<RouteErrorBoundary><RenderBug /></RouteErrorBoundary>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/We couldn’t load this page/)).toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it("control: a non-chunk render error with NO reload in flight is a real failure — card and report", () => {
    // Since 2026-10-27 the prevented-preload TypeError itself is a chunk error
    // (isChunkLoadError): with no reload in flight it STARTS one (see
    // src/test/errorBoundariesQuietDuringChunkRecovery.test.tsx). An ordinary
    // render bug is still the card and a report.
    const RenderBug = (): never => {
      throw new TypeError("undefined is not an object (evaluating 'job.title')");
    };
    render(
      <MemoryRouter initialEntries={["/browse"]}>
        <Routes>
          <Route path="/browse" element={<RouteErrorBoundary><RenderBug /></RouteErrorBoundary>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/We couldn’t load this page/)).toBeTruthy();
    expect(report).toHaveBeenCalledTimes(1);
  });

  // IT MUST RELEASE, NOT JUST ENGAGE. The flag silences the card AND the
  // report, so a path that arms it without a reload actually arriving would
  // swallow every subsequent route crash in the session with no trace at all.
  // The two ways recovery declines to start:
  it("does not arm the flag when recovery declines to start — offline", () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    confirmOffline(); // FTU-1125: recovery gives up only on a CONFIRMED offline
    expect(recoverFromChunkError()).toBe(false);
    expect(isRecoveryReloadInFlight()).toBe(false);

    // Still offline when the boundary catches it: the prevented-preload TypeError
    // is a chunk error (2026-10-27), and offline recovery declines again.
    renderRoute();
    onLine.mockRestore();
    // Offline changes the wording, not the fact that this is a reported failure.
    expect(screen.getByText(/We couldn’t load this page|You're offline/)).toBeTruthy();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("does not arm the flag when the automatic attempts are already spent", () => {
    sessionStorage.setItem("helpr_chunk_reload_at", String(Date.now()));
    sessionStorage.setItem("helpr_chunk_reload_count", String(CHUNK_RELOAD_MAX_ATTEMPTS));
    expect(recoverFromChunkError()).toBe(false);
    expect(isRecoveryReloadInFlight()).toBe(false);

    renderRoute();
    expect(screen.getByText(/We couldn’t load this page/)).toBeTruthy();
    expect(report).toHaveBeenCalledTimes(1);
  });
});

// Arming the flag is what turns the error card and the Sentry report off. If
// hardReloadBypassCache stops setting it, the WebKit stale-deploy sequence is
// back: card at +15ms, pagehide at +37ms, one bogus Sentry event per reload.
// @mutate src/lib/chunkReload.ts | // arrive on the very next microtasks.\n  setRecoveryReloadInFlight(true); | // arrive on the very next microtasks.\n  setRecoveryReloadInFlight(false);
// And the boundary must read it on the FIRST fallback render, not only in
// componentDidCatch — otherwise the card commits for a frame before the quiet
// state replaces it, which is the thing the owner saw ("the card never commits" case). componentDidCatch's own
// check is what keeps a NON-chunk error during the reload unreported ("an ordinary render bug" case): the
// prevented-preload TypeError is a chunk error since 2026-10-27, so it no longer needs that check.
// @mutate src/components/RouteErrorBoundary.tsx | return { hasError: true, error, recovering: isRecoveryReloadInFlight() }; | return { hasError: true, error, recovering: false };
// @mutate src/components/RouteErrorBoundary.tsx | if (isRecoveryReloadInFlight()) { | if (false) {
