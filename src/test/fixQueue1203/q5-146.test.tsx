// @mutate src/components/MarketingRedirect.tsx | window.location.hash === "#declutter" ? "/declutter" : "/home" | "/home"
// Fix queue 1203, packet Q5-146 (App, AppLockGate, DesktopSidebarNav and neighbours).
// One test per finding, each named with its id; the style-only findings share one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import fs from "node:fs";
import path from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── mocks ───────────────────────────────────────────────────────────────
let biometricPasses = false;
const requireBiometricMock = vi.fn(async () => biometricPasses);
vi.mock("@/lib/biometricGate", () => ({
  getBiometryLabel: async () => "Face ID",
  isBiometricPromptOpen: () => false,
  requireBiometric: (...args: unknown[]) => requireBiometricMock(...(args as [])),
}));
vi.mock("@/lib/appLock", () => ({
  APP_LOCK_DEMO: false,
  APP_LOCK_DEMO_EMAIL: "demo@louisianahelpr.test",
  clearBackgroundedAt: vi.fn(),
  isAppLockEnabled: () => true,
  isAppLockSupported: () => true,
  readBackgroundedAt: () => null,
  recordBackgroundedAt: vi.fn(),
  shouldLockOnFreshStart: () => true,
  shouldLockOnResume: () => true,
}));
vi.mock("@capacitor/app", () => ({
  App: { addListener: async () => ({ remove: async () => undefined }) },
}));

let authState: { user: { id: string; email: string } | null; isReady: boolean } = {
  user: { id: "u1", email: "owner@example.com" },
  isReady: true,
};
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => authState }));

const useCurrentUserMock = vi.fn();
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => useCurrentUserMock() }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));

const hardReloadMock = vi.fn(async () => undefined);
vi.mock("@/lib/chunkReload", () => ({ hardReloadBypassCache: () => hardReloadMock(), onBackgroundImportFailure: () => undefined }));

vi.mock("@/components/ProtectedRoute", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="protected">{children}</div>,
}));
vi.mock("@/components/rentals/rentalsUi", () => ({
  HomesOpensSoon: () => <div data-testid="homes-opens-soon">Coming soon</div>,
}));

import { AppLockGate } from "@/components/AppLockGate";
import MarketingRedirect from "@/components/MarketingRedirect";
import { ChunkRecoveringState, CHUNK_RECOVERING_ESCAPE_MS } from "@/components/ChunkRecoveringState";
vi.mock("@/components/rentals/HomesGuestOpen", () => ({ default: () => <div data-testid="homes-guest-open" /> }));
vi.mock("@/components/sections/SectionGateFrame", () => ({ SectionGateFrame: () => <div data-testid="homes-frame" /> }));
let sectionsOpen: { open: ReadonlySet<string> | null; settled: boolean; failed: boolean } = { open: new Set(), settled: true, failed: false };
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => sectionsOpen }));

import RentalsGuestGate from "@/components/rentals/RentalsGuestGate";

beforeEach(() => {
  biometricPasses = false;
  requireBiometricMock.mockClear();
  hardReloadMock.mockClear();
  authState = { user: { id: "u1", email: "owner@example.com" }, isReady: true };
  useCurrentUserMock.mockReset();
  useCurrentUserMock.mockReturnValue({ user: null, isLoading: false });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.location.hash = "";
});

describe("Q5-146", () => {
  it("FTU-1590: both web manifests say what the whole app does and agree on the short name", () => {
    const desc = "Hire help, find work, or buy and sell with neighbors across Louisiana.";
    const manifest = JSON.parse(read("public/manifest.webmanifest")) as { description: string; short_name: string };
    expect(manifest.description).toBe(desc);
    expect(manifest.short_name).toBe("Helpr");
    const vite = read("vite.config.ts");
    expect(vite).toContain(`description: "${desc}"`);
    expect(vite).toContain('short_name: "Helpr"');
    expect(vite).not.toContain("cleaning, errands, moving, yard work");
  });

  it("FTU-0060: a signed-in member on /#declutter goes to Declutter, not Home", async () => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", '{"refresh_token":"r"}');
    useCurrentUserMock.mockReturnValue({ user: { id: "u1" }, isLoading: false });
    window.location.hash = "#declutter";
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<MarketingRedirect><h1>LANDING</h1></MarketingRedirect>} />
          <Route path="/home" element={<div>HOME</div>} />
          <Route path="/declutter" element={<div>DECLUTTER</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("DECLUTTER")).toBeInTheDocument();
    expect(screen.queryByText("HOME")).not.toBeInTheDocument();
  });

  it("FTU-0060: without the hash a signed-in member still goes to Home", async () => {
    localStorage.setItem("sb-fncmgoasalhdgfwzhsqa-auth-token", '{"refresh_token":"r"}');
    useCurrentUserMock.mockReturnValue({ user: { id: "u1" }, isLoading: false });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<MarketingRedirect><h1>LANDING</h1></MarketingRedirect>} />
          <Route path="/home" element={<div>HOME</div>} />
          <Route path="/declutter" element={<div>DECLUTTER</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("HOME")).toBeInTheDocument();
  });

  it("FTU-1139: a cancelled or failed Face ID says so under the button", async () => {
    render(<AppLockGate><div>app</div></AppLockGate>);
    // The cold-start auto prompt resolves false (the member cancelled the sheet).
    const line = await screen.findByRole("status");
    expect(line).toHaveTextContent("Didn't unlock. Tap Unlock with Face ID to try again, or use your iPhone passcode.");
    expect(line.textContent).not.toMatch(/—/);
  });

  it("FTU-1582: lock and update covers use the light H in dark mode and read every word from i18n (en + es)", () => {
    for (const f of ["src/components/AppLockGate.tsx", "src/components/ForceUpdateScreen.tsx"]) {
      const code = blankComments(read(f));
      expect(code.length, f).toBeGreaterThan(5000);
      expect(code, f).toMatch(/darkTheme \? "\/boot-h-dark\.webp" : "\/helpr-splash-icon\.png"/);
    }
    const lock = blankComments(read("src/components/AppLockGate.tsx"));
    // The privacy shield is its own cover (React's first paint on a locked
    // fresh start): its img must swap too, not just the lock dialog's.
    const shieldAt = lock.indexOf('data-app-lock="shield"');
    expect(shieldAt).toBeGreaterThan(-1);
    const shieldImg = lock.slice(shieldAt).match(/<img[\s\S]*?\/>/)?.[0] ?? "";
    expect(shieldImg).toMatch(/src=\{darkTheme \? "\/boot-h-dark\.webp" : "\/helpr-splash-icon\.png"\}/);
    expect(lock.match(/darkTheme \? "\/boot-h-dark\.webp"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(lock).not.toMatch(/src="\/helpr-splash-icon\.png"/);
    expect(lock).not.toMatch(/>\s*Louisiana Helpr is locked\s*</);
    expect(lock).not.toMatch(/Signed in as\{/);
    const update = blankComments(read("src/components/ForceUpdateScreen.tsx"));
    expect(update).not.toMatch(/>\s*Update Helpr to continue\s*</);
    expect(update).not.toMatch(/Can’t update\?\{/);
    const keys = [
      "lock.title", "lock.explainerNamed", "lock.explainer", "lock.signedInAs", "lock.unlockWith", "lock.unlock",
      "lock.unlocking", "lock.failedNamed", "lock.failed", "update.title", "update.body", "update.cta",
      "update.cantUpdate", "update.diagnosis", "update.unknownBuild", "chunk.stillLoading", "chunk.reloadNow",
    ] as const;
    for (const k of keys) {
      expect(enCore[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
      expect(enCore[k] + es[k], k).not.toMatch(/—/);
    }
  });

  it("FTU-1583: the update gate uses one brand name and no 'data version' jargon on screen", () => {
    expect(enCore["update.title"]).toBe("Update Louisiana Helpr to continue");
    expect(enCore["update.diagnosis"]).toBe("Build {build} · a newer version is needed");
    const update = blankComments(read("src/components/ForceUpdateScreen.tsx"));
    expect(update).not.toMatch(/data version \$\{/);
    expect(update).toMatch(/t\("update\.diagnosis"/);
    // The admin card describes the members' block screen by its title.
    const card = read("src/components/admin/settings/MinSupportedBuildCard.tsx");
    expect(card).toContain("“Update Louisiana Helpr to continue”");
    expect(card).not.toContain("“Update Helpr to continue”");
  });

  it("FTU-1626: after 8 s on Loading… the page offers Still loading. and a Reload now button", () => {
    vi.useFakeTimers();
    render(<ChunkRecoveringState />);
    expect(screen.queryByRole("button", { name: "Reload now" })).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(CHUNK_RECOVERING_ESCAPE_MS - 1); });
    expect(screen.queryByRole("button", { name: "Reload now" })).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText("Still loading.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload now" }));
    expect(hardReloadMock).toHaveBeenCalledTimes(1);
  });

  it("FTU-1626: the compact variant gets only the button", () => {
    vi.useFakeTimers();
    render(<ChunkRecoveringState compact />);
    act(() => { vi.advanceTimersByTime(CHUNK_RECOVERING_ESCAPE_MS); });
    expect(screen.getByRole("button", { name: "Reload now" })).toBeInTheDocument();
    expect(screen.queryByText("Still loading.")).not.toBeInTheDocument();
  });

  it("FTU-0185 FTU-1664: the desktop Admin row matches the member rows (row-end 99+ badge, rounded-full, 0.10 tint) and new-since counts are primary", () => {
    const code = blankComments(read("src/components/DesktopSidebarNav.tsx"));
    const at = code.indexOf("onClick={toggleAdminOpen}");
    expect(at).toBeGreaterThan(-1);
    const row = code.slice(at, code.indexOf("<ChevronDown", at));
    expect(row).toMatch(/rounded-full px-3 py-2\.5/);
    expect(row).not.toMatch(/rounded-ds-md/);
    expect(row).toMatch(/--bark\) \/ 0\.10/);
    expect(row).toMatch(/font-sans text-ds-15/);
    expect(row).toMatch(/ml-auto flex h-5 min-w-\[20px\] shrink-0[^"]*text-ds-12/);
    expect(row).toMatch(/formatUnreadBadge\(adminTotal\)/);
    expect(row).not.toMatch(/"9\+"/);
    expect(row).not.toMatch(/absolute -top-1\.5/);
    const sub = code.slice(code.indexOf("data-admin-badge={id}"));
    expect(sub).toMatch(/queue \? "" : " bg-primary text-primary-foreground"/);
    expect(sub).toMatch(/formatUnreadBadge\(n\)/);
  });

  it("FTU-0066: the guest header carries the lazy language switch from lg up", () => {
    const code = blankComments(read("src/components/Navbar.tsx"));
    expect(code).toMatch(/const LanguageToggle = optionalLazy\(\(\) => import\("@\/components\/LanguageToggle"\)/);
    const guest = code.slice(code.indexOf("{!user && ("));
    expect(guest).toMatch(/className="hidden lg:inline-flex" data-testid="nav-language-toggle"[\s\S]*?<LanguageToggle \/>/);
    // Before "Log in" in the same guest group.
    expect(guest.indexOf("nav-language-toggle")).toBeLessThan(guest.indexOf('"/login"')); // FTU-0146: the Log in link may carry the page
  });

  it("FTU-0903: a signed-out visitor on /rentals sees Coming soon, not a log-in wall", () => {
    authState = { user: null, isReady: true };
    render(<RentalsGuestGate><div>RENTALS PAGE</div></RentalsGuestGate>);
    expect(screen.getByTestId("homes-opens-soon")).toBeInTheDocument();
    expect(screen.queryByTestId("protected")).not.toBeInTheDocument();
  });

  // @mutate src/components/rentals/RentalsGuestGate.tsx | open?.has("rentals") ? <HomesGuestOpen /> : <HomesOpensSoon /> | <HomesOpensSoon />
  // @mutate src/components/rentals/RentalsGuestGate.tsx | open?.has("rentals") ? <HomesGuestOpen /> : <HomesOpensSoon /> | <HomesGuestOpen />
  // @mutate src/components/rentals/RentalsGuestGate.tsx |   if (!settled) return <SectionGateFrame | if (false) return <SectionGateFrame
  it("HOM-26: a signed-out visitor's page follows the opening switch by itself", () => {
    authState = { user: null, isReady: true };
    const shows = (s: typeof sectionsOpen) => {
      cleanup();
      sectionsOpen = s;
      render(<RentalsGuestGate><div>RENTALS PAGE</div></RentalsGuestGate>);
      return ["homes-frame", "homes-opens-soon", "homes-guest-open"].filter((id) => screen.queryByTestId(id));
    };
    expect(shows({ open: null, settled: false, failed: false })).toEqual(["homes-frame"]);
    expect(shows({ open: new Set(["declutter", "rentals"]), settled: true, failed: false })).toEqual(["homes-guest-open"]);
    expect(shows({ open: new Set(["declutter"]), settled: true, failed: false })).toEqual(["homes-opens-soon"]);
    // A failed read is never "open".
    expect(shows({ open: new Set(), settled: true, failed: true })).toEqual(["homes-opens-soon"]);
    sectionsOpen = { open: new Set(), settled: true, failed: false };
    // The page's head never says "coming soon": the server serves it before and after Homes opens.
    expect(JSON.stringify(NOINDEX_PAGE_META["/rentals"])).not.toMatch(/soon/i);
  });

  it("FTU-0903: a member (and the wait before auth answers) still goes through ProtectedRoute", () => {
    render(<RentalsGuestGate><div>RENTALS PAGE</div></RentalsGuestGate>);
    expect(screen.getByTestId("protected")).toHaveTextContent("RENTALS PAGE");
    cleanup();
    authState = { user: null, isReady: false };
    render(<RentalsGuestGate><div>RENTALS PAGE</div></RentalsGuestGate>);
    expect(screen.getByTestId("protected")).toBeInTheDocument();
    const app = blankComments(read("src/App.tsx"));
    expect(app).toMatch(/<Route path="\/rentals" element=\{<RouteErrorBoundary>\{routeEl\(<RentalsGuestGate><RentalsPage \/><\/RentalsGuestGate>\)\}/);
  });
});
