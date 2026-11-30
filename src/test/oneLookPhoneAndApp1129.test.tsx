/**
 * Q2836 (owner pop-up 2026-11-29, "One look for both"): the signed-out public pages Legal (/legal /terms /privacy
 * /rules and their full texts), Help center, Contact support and the guest /browse board wear ONE shell on phone web
 * and in the native app: the in-app look everywhere but the wide desktop browser, which keeps the marketing Navbar and
 * Footer. CLAUDE.md: "Phone web == native app: ONE surface. Never branch nav or layout on isNativePlatform."
 *
 * Before: PublicLayout's useAppChrome was `isNativePlatform || !!user`, Legal's own app branch and DashboardGuest's
 * PageScaffold branch were `if (isNativePlatform)`, GuestBrowseSkeleton followed the flag, and the html lock for these
 * routes was native-only. Each is checked here so the flag branch cannot come back.
 *
 * @mutate src/components/marketing/PublicLayout.tsx | const useAppChrome = !!user \|\| (phoneAppChrome ? !isWebDesktop : isNativePlatform); | const useAppChrome = !!user \|\| isNativePlatform;
 * @mutate src/components/marketing/PublicHeaderPage.tsx |     <PublicLayout footer={footer} phoneAppChrome={phoneAppChrome}> |     <PublicLayout footer={footer}>
 * @mutate src/pages/info/Support.tsx | <PublicHeaderPage phoneAppChrome title={wl("fd.sup.title", "Contact support")} | <PublicHeaderPage title={wl("fd.sup.title", "Contact support")}
 * @mutate src/hooks/useAppShellViewport.ts |   if (!isWideDesktopBrowser() && onRoute(PHONE_APP_SHELL_ROUTES, pathname)) return false; |   if (isNativePlatform && onRoute(PHONE_APP_SHELL_ROUTES, pathname)) return false;
 * @mutate src/pages/home/DashboardGuest.tsx |   const appLook = !useIsWebDesktop(); |   const appLook = isNativePlatform;
 * @mutate src/components/GuestBrowseSkeleton.tsx |   if (!isWebDesktop) { |   if (isNativePlatform) {
 * @mutate src/pages/info/Legal.tsx |   if (!isWebDesktop) {\n    const statusBarCap |   if (isNativePlatform) {\n    const statusBarCap
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const env = vi.hoisted(() => ({ native: false, wide: false }));
vi.mock("@/lib/nativeInit", () => ({
  get isNativePlatform() { return env.native; },
  isNativeIos: false,
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/Navbar", () => ({ default: () => <nav data-stub="marketing-navbar" />, navSection: () => "other" }));
vi.mock("@/components/Footer", () => ({ default: () => <footer data-stub="marketing-footer" /> }));
vi.mock("@/components/AppShell", () => ({ default: ({ children }: { children: React.ReactNode }) => <div data-stub="app-shell">{children}</div> }));

import PublicLayout from "@/components/marketing/PublicLayout";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { isDocumentScrollRoute } from "@/hooks/useAppShellViewport";

const REPO = resolve(__dirname, "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(REPO, f), "utf8"));

const SURFACES = {
  "phone web": { native: false, wide: false },
  "native app": { native: true, wide: false },
  "desktop web": { native: false, wide: true },
} as const;
type Surface = keyof typeof SURFACES;

const realMatchMedia = window.matchMedia;
function on(surface: Surface) {
  Object.assign(env, SURFACES[surface]);
  window.matchMedia = ((q: string) => ({
    matches: /min-width:\s*900px/.test(q) ? env.wide : false,
    media: q, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
beforeEach(() => on("phone web"));
afterEach(() => { window.matchMedia = realMatchMedia; });

function chrome(surface: Surface, el: React.ReactElement) {
  on(surface);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container, unmount } = render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/legal"]}>{el}</MemoryRouter></QueryClientProvider>);
  const shape = {
    appShell: !!container.querySelector('[data-stub="app-shell"]'),
    navbar: !!container.querySelector('[data-stub="marketing-navbar"]'),
    footer: !!container.querySelector('[data-stub="marketing-footer"]'),
  };
  unmount();
  return shape;
}

describe("one shell for phone web and the app on the public pages (Q2836)", () => {
  const page = <PublicHeaderPage phoneAppChrome title="Legal" bottomPaddingClassName="pb-8"><p>body</p></PublicHeaderPage>;

  it("a phoneAppChrome page draws the same in-app shell on phone web as in the app, signed out", () => {
    const phone = chrome("phone web", page);
    const app = chrome("native app", page);
    expect(phone).toEqual({ appShell: true, navbar: false, footer: false });
    expect(phone).toEqual(app);
  });

  it("the wide desktop browser keeps the marketing Navbar and Footer", () => {
    expect(chrome("desktop web", page)).toEqual({ appShell: false, navbar: true, footer: true });
    expect(chrome("desktop web", <PublicLayout phoneAppChrome><p>x</p></PublicLayout>)).toEqual({ appShell: false, navbar: true, footer: true });
  });

  it("Legal, its full texts, Help center and Contact support opt in (inventory)", () => {
    const pages = ["src/pages/info/Legal.tsx", "src/pages/info/LegalFullText.tsx", "src/pages/info/HelpCenter.tsx", "src/pages/info/Support.tsx"];
    for (const f of pages) expect(code(f), f).toMatch(/<PublicHeaderPage\s+phoneAppChrome\b/);
    expect(pages.length).toBeGreaterThan(3);
  });

  it("their routes and /browse are html-locked by width: on phone web as in the app, not on the desktop browser", () => {
    const routes = ["/legal", "/terms", "/privacy", "/rules", "/terms/full", "/privacy/full", "/help", "/support", "/browse"];
    for (const r of routes) {
      on("phone web");
      expect(isDocumentScrollRoute(r), `${r} phone web`).toBe(false);
      on("native app");
      expect(isDocumentScrollRoute(r), `${r} app`).toBe(false);
    }
    on("desktop web");
    for (const r of ["/legal", "/terms", "/help", "/support"]) expect(isDocumentScrollRoute(r), `${r} desktop`).toBe(true);
    expect(routes.length).toBeGreaterThan(8);
  });

  it("Legal, the guest /browse board and its skeleton never branch on isNativePlatform (code, not comments)", () => {
    for (const f of ["src/pages/info/Legal.tsx", "src/pages/home/DashboardGuest.tsx", "src/components/GuestBrowseSkeleton.tsx"]) {
      expect(code(f), f).not.toMatch(/\bisNativePlatform\b/);
      expect(code(f), f).toMatch(/\buseIsWebDesktop\(\)/);
    }
    // PublicLayout: a phoneAppChrome page picks by width; the flag survives only as the fallback for the pages not yet
    // moved (Q?public-shell-rest).
    expect(code("src/components/marketing/PublicLayout.tsx")).toMatch(/phoneAppChrome \? !isWebDesktop : isNativePlatform/);
  });
});
