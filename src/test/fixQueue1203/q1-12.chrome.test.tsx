/**
 * Fix queue 12-03, packet Q1-12, FTU-1605: a crash in the app chrome beside the routes (the dock here) no longer
 * takes over the whole app. The REAL App.tsx is rendered on /fees with the dock mocked to throw on every render; the
 * routed page body must still be on screen and the app-wide crash screen must not be. Every other chrome piece is
 * mocked to draw nothing, so the only thing under test is App.tsx's tree and src/components/QuietBoundary.tsx.
 *
 * @mutate src/App.tsx | <QuietBoundary source="MobileNav"><Suspense fallback={null}><MobileNav /></Suspense></QuietBoundary> | <Suspense fallback={null}><MobileNav /></Suspense>
 * @mutate src/components/QuietBoundary.tsx |     return this.state.hasError ? null : this.props.children; |     if (this.state.hasError) throw new Error("rethrown");\n    return this.props.children;
 * @mutate src/components/QuietBoundary.tsx |     if (isRecoveryReloadInFlight()) return; |     if (false) return;
 * @mutate src/components/QuietBoundary.tsx | kind: USER_ERROR_SCREEN, boundary: "QuietBoundary" | kind: "chrome_crash", boundary: "QuietBoundary"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { MemoryRouter } from "react-router-dom";
import { USER_ERROR_SCREEN } from "@/lib/currentScreen";

const h = vi.hoisted(() => ({ report: vi.fn(), dockRenders: { n: 0 } }));

vi.mock("@/lib/errorLogger", () => ({ report: h.report }));
vi.mock("@/lib/queryClient", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) };
});
vi.mock("@/components/QueryCacheHydrator", () => ({ default: () => null }));
vi.mock("@/components/DeferredToasters", () => ({ default: () => null }));
vi.mock("@/components/OfflineBanner", () => ({ default: () => null }));
vi.mock("@/components/NativeLaunchRouter", () => ({ default: () => null }));
vi.mock("@/components/RouteMemory", () => ({ default: () => null }));
vi.mock("@/components/StaleClientWatch", () => ({ default: () => null }));
vi.mock("@/components/AppLockGate", () => ({ AppLockGate: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ForceUpdateGate", () => ({ ForceUpdateGate: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/SessionManager", () => ({ SessionManager: () => null }));
vi.mock("@/components/SignedInChrome", () => ({
  SignedInChrome: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SignedInOnly: () => null,
}));
vi.mock("@/components/WebDesktopOnly", () => ({ WebDesktopOnly: () => null }));
vi.mock("@/components/landing/HomeShellLeaves", () => ({ HomeShellLeaves: () => null }));
vi.mock("@/components/RoutePageTransition", () => ({
  RoutePageTransition: ({ children }: { children?: ReactNode }) => <>{children}</>,
  loadAnimatedPageTransition: async () => {},
}));
vi.mock("@/components/MobileNav", () => ({
  default: () => {
    h.dockRenders.n += 1;
    throw new Error("dock crashed");
  },
}));
vi.mock("@/components/NeedsYouMount", () => ({ default: () => null }));
vi.mock("@/components/declutter/DeliveryOnlinePill", () => ({ DeliveryOnlinePill: () => null }));
vi.mock("@/components/TermsReconsentMount", () => ({ TermsReconsentMount: () => null }));
vi.mock("@/components/identity/IdentityCheckMount", () => ({ IdentityCheckMount: () => null }));
vi.mock("@/components/PermissionRationaleMount", () => ({ PermissionRationaleMount: () => null }));
vi.mock("@/components/ScrollToTop", () => ({ default: () => null }));
vi.mock("@/components/VercelInsights", () => ({ default: () => null }));
vi.mock("@/pages/info/Fees", () => ({ default: () => <h1>Fees page body</h1> }));

afterEach(() => {
  cleanup();
});

describe("Q1-12 FTU-1605: the chrome crashes alone", () => {
  it("a dock that throws on every render leaves the routed page up and the app-wide crash screen away", async () => {
    window.history.pushState({}, "", "/fees");
    const { default: App } = await import("@/App");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Fees page body" }, { timeout: 5000 })).toBeTruthy();
    // The dock really rendered (and threw): the page survived a real crash, not a dock that never mounted.
    expect(h.dockRenders.n).toBeGreaterThan(0);
    // No crash screen anywhere: no Reload, no Go to Home, no alert.
    expect(screen.queryByRole("button", { name: /reload/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /go to home/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    // Reported once, at severity error, under the piece's own name.
    const calls = h.report.mock.calls.filter(([, opts]) => (opts as { tags?: { source?: string } })?.tags?.source === "MobileNav");
    expect(calls).toHaveLength(1);
    expect((calls[0][1] as { severity?: string }).severity).toBe("error");
  });

  it("every chrome piece App.tsx mounts beside the routes sits in its own QuietBoundary, gates excepted", () => {
    const app = blankComments(readFileSync(resolve(__dirname, "../../App.tsx"), "utf8"));
    const tree = app.slice(app.lastIndexOf("const App = "));
    const quiet = [...tree.matchAll(/<QuietBoundary source="(\w+)">/g)].map((m) => m[1]);
    // Inventory floor: the dock, rail, top bar, banners and mounts.
    expect(quiet.length).toBeGreaterThan(12);
    for (const name of quiet) {
      // The piece named is the piece inside, and it is inside right after the boundary opens.
      expect(tree, name).toMatch(new RegExp(`<QuietBoundary source="${name}">\\s*(<Suspense fallback=\\{[^}]*(\\}\\})?[^>]*>\\s*)?<${name}\\s*/>`));
    }
    for (const must of ["MobileNav", "NeedsYouMount", "DeliveryOnlinePill", "DesktopTopNav", "DesktopSidebarNav", "StrikeBanner", "OfflineBanner", "IdentityCheckMount"]) {
      expect(quiet, must).toContain(must);
    }
    // Gates stay under the app-wide boundary: drawing nothing on a crash would let a member past them.
    for (const gate of ["AppLockGate", "ForceUpdateGate", "TermsReconsentMount"]) expect(quiet, gate).not.toContain(gate);
  });

  it("FTU-1605 review: a chrome crash reaches the ops alert ledger (kind user-error-screen); one during a recovery reload is not reported", async () => {
    const { QuietBoundary, resetQuietBoundaryReportsForTests } = await import("@/components/QuietBoundary");
    const chunk = await import("@/lib/chunkReload");
    const Boom = (): never => {
      throw new Error("rail crashed");
    };
    const original = window.location;
    Object.defineProperty(window, "location", {
      value: { ...original, href: "http://localhost/browse", pathname: "/browse", replace: vi.fn() },
      configurable: true,
      writable: true,
    });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      h.report.mockReset();
      resetQuietBoundaryReportsForTests();
      chunk.__resetChunkReloadForTests();
      const piece = () => render(<MemoryRouter><QuietBoundary source="TestRail"><Boom /></QuietBoundary></MemoryRouter>);
      piece();
      expect(h.report).toHaveBeenCalledTimes(1);
      expect((h.report.mock.calls[0][1] as { tags: { kind: string; boundary: string } }).tags).toMatchObject({ kind: USER_ERROR_SCREEN, boundary: "QuietBoundary", source: "TestRail" });
      cleanup();

      // A recovery reload is already leaving the page: an ordinary crash meanwhile is a symptom, not reported.
      h.report.mockReset();
      resetQuietBoundaryReportsForTests();
      expect(chunk.recoverFromChunkError()).toBe(true);
      expect(chunk.isRecoveryReloadInFlight()).toBe(true);
      piece();
      expect(h.report).not.toHaveBeenCalled();
    } finally {
      chunk.__resetChunkReloadForTests();
      quiet.mockRestore();
      Object.defineProperty(window, "location", { value: original, configurable: true, writable: true });
    }
  });
});
