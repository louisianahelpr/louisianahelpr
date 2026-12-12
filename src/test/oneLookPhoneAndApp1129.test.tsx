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
 * @mutate src/pages/info/Support.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={wl("fd.sup.title", "Contact support")} | <PublicHeaderPage title={wl("fd.sup.title", "Contact support")}
 * @mutate src/hooks/useAppShellViewport.ts |   if (!isWideDesktopBrowser() && onRoute(PHONE_APP_SHELL_ROUTES, pathname)) return false; |   if (isNativePlatform && onRoute(PHONE_APP_SHELL_ROUTES, pathname)) return false;
 * @mutate src/pages/home/DashboardGuest.tsx |   const appLook = !useIsWebDesktop(); |   const appLook = isNativePlatform;
 * @mutate src/components/GuestBrowseSkeleton.tsx |   if (!isWebDesktop) { |   if (isNativePlatform) {
 * Q2869 (owner pop-up 2026-12-01 ~1:58 PM, yes): Fees, Safety, SMS opt-in and the 404 join them (Contact support was
 * already in); the gift guides and Holiday Hub were not part of that call and keep the native-only lock.
 * @mutate src/pages/info/Fees.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={t("fees.title")} | <PublicHeaderPage title={t("fees.title")}
 * @mutate src/pages/info/SmsOptIn.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={SMS_OPT_IN_TITLE} | <PublicHeaderPage title={SMS_OPT_IN_TITLE}
 * @mutate src/pages/info/NotFound.tsx |     <PublicLayout phoneAppChrome> |     <PublicLayout>
 * @mutate src/hooks/useAppShellViewport.ts | "/support", "/fees", "/safety", "/sms-opt-in", "/declutter/how-it-works"]; | "/support", "/declutter/how-it-works"];
 * @mutate src/pages/info/NotFound.tsx |         <div className="w-full max-w-[440px] flex flex-col items-center text-center" data-not-found-body=""> |         <div className="w-full max-w-[440px] flex flex-col items-center text-center rounded-3xl border p-6" data-not-found-body="">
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

  it("Q2869: Fees, Safety, SMS opt-in and the 404 opt in too (inventory)", () => {
    const pages = ["src/pages/info/Fees.tsx", "src/pages/info/Safety.tsx", "src/pages/info/SmsOptIn.tsx"];
    for (const f of pages) expect(code(f), f).toMatch(/<PublicHeaderPage\s+phoneAppChrome\b/);
    expect(code("src/pages/info/NotFound.tsx")).toMatch(/<PublicLayout\s+phoneAppChrome\b/);
    expect(pages.length).toBeGreaterThan(2);
  });

  it("Q2869: /fees, /safety and /sms-opt-in are html-locked by width; the gift guides and Holiday Hub stay native-only", () => {
    const routes = ["/fees", "/safety", "/sms-opt-in"];
    for (const r of routes) {
      on("phone web");
      expect(isDocumentScrollRoute(r), `${r} phone web`).toBe(false);
      on("native app");
      expect(isDocumentScrollRoute(r), `${r} app`).toBe(false);
      on("desktop web");
      expect(isDocumentScrollRoute(r), `${r} desktop`).toBe(true);
    }
    on("phone web");
    expect(isDocumentScrollRoute("/gift-guides")).toBe(true);
    on("native app");
    expect(isDocumentScrollRoute("/gift-guides")).toBe(false);
    expect(routes.length).toBeGreaterThan(2);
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

describe("the 404 is plain words and one way home (walk 12-1 #97 / #171)", () => {
  it("no card frame, no circled icon: a visible h1, one line, Go home and the link row", () => {
    const src = code("src/pages/info/NotFound.tsx");
    expect(src).not.toMatch(/\bEmptyState\b|\bSignpost\b/);
    expect(src).not.toMatch(/data-not-found-body=""[^>]*\b(?:border|rounded-|liquid-glass|shadow)/);
    expect(src).toMatch(/<div className="w-full max-w-\[440px\] flex flex-col items-center text-center" data-not-found-body="">/);
    expect(src).toMatch(/<h1 className="font-sans font-bold[^"]*"[^>]*>\{copy\.title\}<\/h1>/);
    expect(src).not.toMatch(/sr-only">\{copy\.title\}/);
    expect((src.match(/<Link to=/g) ?? []).length).toBeGreaterThan(3);
  });
});
