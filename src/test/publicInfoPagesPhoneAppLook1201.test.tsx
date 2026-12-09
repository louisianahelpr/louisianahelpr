/**
 * Owner pop-up 2026-12-01 ~1:58 PM (Q2869, yes): the signed-out Fees, Safety, SMS opt-in, Contact support and 404
 * pages wear the in-app look on phone web, the same as the app (as Q2836 did for Legal, Help and /browse); the wide
 * desktop browser keeps the marketing header and footer.
 *
 * src/test/oneLookPhoneAndApp1129.test.tsx reads each page's source for the `phoneAppChrome` word and renders a
 * stand-in page. This one renders the five REAL pages, signed out, at 375 and 390 on phone web and in the app and at
 * 1280 on the desktop browser, and reads the shell each one drew: the page's own title (one h1), its back arrow, the
 * in-app shell, and no marketing bar or footer on a phone.
 *
 * Red first (2026-12-01): each registered change below, planted one at a time, fails this file (counts in the commit body).
 *
 * @mutate src/pages/info/Fees.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={t("fees.title")} | <PublicHeaderPage title={t("fees.title")}
 * @mutate src/pages/info/Safety.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={t("safety.title")} | <PublicHeaderPage title={t("safety.title")}
 * @mutate src/pages/info/SmsOptIn.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={SMS_OPT_IN_TITLE} | <PublicHeaderPage title={SMS_OPT_IN_TITLE}
 * @mutate src/pages/info/Support.tsx | <PublicHeaderPage phoneAppChrome guestJoin title={wl("fd.sup.title", "Contact support")} | <PublicHeaderPage title={wl("fd.sup.title", "Contact support")}
 * @mutate src/pages/info/NotFound.tsx |     <PublicLayout phoneAppChrome> |     <PublicLayout>
 * @mutate src/components/marketing/PublicLayout.tsx | const useAppChrome = !!user \|\| (phoneAppChrome ? !isWebDesktop : isNativePlatform); | const useAppChrome = !!user \|\| (phoneAppChrome ? isWebDesktop : isNativePlatform);
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";

const env = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/nativeInit", () => ({
  get isNativePlatform() { return env.native; },
  isNativeIos: false,
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/lib/useIdCheckOnForViewer", () => ({ useIdCheckOnForViewer: () => true }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async () => ({ data: null, error: null }) } } }));
vi.mock("@/lib/errorReporter", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
// The three shells are stubbed to a marker each: which one a page draws is the thing measured.
vi.mock("@/components/Navbar", () => ({ default: () => <nav data-stub="marketing-navbar" />, navSection: () => "other" }));
vi.mock("@/components/Footer", () => ({ default: () => <footer data-stub="marketing-footer" /> }));
vi.mock("@/components/AppShell", () => ({ default: ({ children }: { children: ReactNode }) => <div data-stub="app-shell">{children}</div> }));

import Fees from "@/pages/info/Fees";
import Safety from "@/pages/info/Safety";
import SmsOptIn from "@/pages/info/SmsOptIn";
import Support from "@/pages/info/Support";
import NotFound from "@/pages/info/NotFound";

const realMatchMedia = window.matchMedia;
const realWidth = window.innerWidth;
/** A screen `width` px wide; `min-width` queries answer from that width, as a browser's do. */
function screenIs(width: number, native: boolean) {
  env.native = native;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  window.matchMedia = ((q: string) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    return {
      matches: min ? width >= Number(min[1]) : false,
      media: q, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    };
  }) as unknown as typeof window.matchMedia;
}
afterEach(() => {
  cleanup();
  env.native = false;
  window.matchMedia = realMatchMedia;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: realWidth });
});

type Page = { name: string; path: string; el: ReactElement; title: RegExp; back: boolean };
const PAGES: Page[] = [
  { name: "Fees", path: "/fees", el: <Fees />, title: /fees/i, back: true },
  { name: "Safety", path: "/safety", el: <Safety />, title: /safety/i, back: true },
  { name: "SMS opt-in", path: "/sms-opt-in", el: <SmsOptIn />, title: /text/i, back: true },
  { name: "Contact support", path: "/support", el: <Support />, title: /contact support/i, back: true },
  { name: "404", path: "/no-such-page-1201", el: <NotFound />, title: /not found/i, back: false },
];

function shell(page: Page, width: number, native: boolean) {
  screenIs(width, native);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container, unmount } = render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[page.path]}>{page.el}</MemoryRouter></QueryClientProvider>);
  const h1s = [...container.querySelectorAll("h1")];
  const shape = {
    appShell: !!container.querySelector('[data-stub="app-shell"]'),
    navbar: !!container.querySelector('[data-stub="marketing-navbar"]'),
    footer: !!container.querySelector('[data-stub="marketing-footer"]'),
    h1Count: h1s.length,
    titleInsideAppShell: !!h1s[0]?.closest('[data-stub="app-shell"]'),
    title: h1s[0]?.textContent ?? "",
    back: !!container.querySelector('a[aria-label*="back" i], button[aria-label*="back" i]'),
  };
  unmount();
  return shape;
}

describe("Fees, Safety, SMS opt-in, Contact support and the 404 wear the app look on phone web (owner 12-1)", () => {
  for (const page of PAGES) {
    for (const width of [375, 390]) {
      it(`${page.name} at ${width}px: phone web draws the in-app shell, exactly as the app does`, () => {
        const web = shell(page, width, false);
        const app = shell(page, width, true);
        expect(web.appShell, "in-app shell").toBe(true);
        expect(web.navbar, "marketing bar").toBe(false);
        expect(web.footer, "marketing footer").toBe(false);
        expect(web.h1Count, "one page title").toBe(1);
        expect(web.titleInsideAppShell).toBe(true);
        expect(web.title).toMatch(page.title);
        expect(web.back, "back arrow").toBe(page.back);
        expect(web).toEqual(app);
      });
    }

    it(`${page.name} at 1280px: the desktop browser keeps the marketing bar and footer`, () => {
      const desk = shell(page, 1280, false);
      expect(desk.appShell).toBe(false);
      expect(desk.navbar).toBe(true);
      expect(desk.footer).toBe(true);
      expect(desk.h1Count).toBe(1);
      expect(desk.title).toMatch(page.title);
    });
  }

  it("covers all five pages at both phone widths (inventory)", () => {
    expect(PAGES.length).toBeGreaterThan(4);
    expect(new Set(PAGES.map((p) => p.path)).size).toBe(PAGES.length);
  });
});
