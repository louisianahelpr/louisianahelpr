/**
 * FTU-0150 (fix queue 12-03 Q4-14, review of the first build): JobDetail's PublicHeaderPage passes phoneAppChrome, so a
 * signed-out guest on phone web at /jobs/<id> gets AppShell (its own fixed scroll frame), the same look as the app. But
 * useAppShellViewport lifted the html.app-shell lock for that guest ("/jobs/" is in GUEST_PUBLIC_FRAME_ROUTES), even
 * where the page drew AppShell: AppShell without the lock is the iOS ghosting / broken-scroll bug the hook's comments
 * describe. Now the lock stays on below the wide desktop browser, and at 1280px the page keeps the public frame and the
 * window scrolls.
 *
 * This renders the REAL JobDetail, signed out, together with the REAL useAppShellViewport, at 375 on phone web and in
 * the app and at 1280 on the desktop browser, and reads the shell it drew and the html lock (the method of
 * src/test/publicInfoPagesPhoneAppLook1201.test.tsx).
 *
 * Only the job-page half of FTU-0150 is covered here. The /declutter header at 375 (still the marketing bar) is open.
 *
 * @mutate src/hooks/useAppShellViewport.ts | (framedGuest && isGuestPublicFrameRoute(pathname) && !isGuestPhoneAppShellRoute(pathname)) | (framedGuest && isGuestPublicFrameRoute(pathname))
 * @mutate src/hooks/useAppShellViewport.ts |   !isWideDesktopBrowser() && GUEST_PHONE_APP_SHELL_PREFIXES.some | GUEST_PHONE_APP_SHELL_PREFIXES.some
 * @mutate src/pages/jobs/JobDetail.tsx |     <PublicHeaderPage\n      phoneAppChrome\n      title={headingText} |     <PublicHeaderPage\n      title={headingText}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const JOB_ID = "3f0c9a4e-0000-4000-8000-000000000000";
const env = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/nativeInit", () => ({
  get isNativePlatform() { return env.native; },
  isNativeIos: false,
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: null, profile: null, isLoading: false, isError: false, refresh: vi.fn(), profileQuery: { fetchStatus: "idle", status: "success" } }),
}));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/usePendingSaveConsumer", () => ({ usePendingSaveConsumer: () => {} }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/errorReporter", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("@/pages/jobs/jobPage/JobPage", () => ({ default: () => <div>MEMBER JOB PAGE</div> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: JOB_ID, title: "Move a sofa", category: "moving", budget: 120, location: "Lafayette, LA", description: "Two flights of stairs", expires_at: null, status: "open" },
            error: null,
          }),
        }),
      }),
    }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));
// The three shells are stubbed to a marker each: which one the page draws is the thing measured.
vi.mock("@/components/Navbar", () => ({ default: () => <nav data-stub="marketing-navbar" />, navSection: () => "other" }));
vi.mock("@/components/Footer", () => ({ default: () => <footer data-stub="marketing-footer" /> }));
vi.mock("@/components/AppShell", () => ({ default: ({ children }: { children: ReactNode }) => <div data-stub="app-shell">{children}</div> }));

import JobDetail from "@/pages/jobs/JobDetail";
import { useAppShellViewport } from "@/hooks/useAppShellViewport";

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
  document.documentElement.classList.remove("app-shell", "web-desktop");
});

/** The app's own route-level shell hook next to the page, as App.tsx runs it. */
function Page() {
  useAppShellViewport();
  return <JobDetail />;
}

async function shell(width: number, native: boolean, footerExpected = false) {
  screenIs(width, native);
  // Start from the opposite of what is expected nowhere: unlocked, so a lock can only come from the hook.
  document.documentElement.classList.remove("app-shell");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container, unmount } = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/jobs/${JOB_ID}?ref=share`]}>
        <Routes>
          <Route path="/jobs/:id" element={<Page />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findAllByText("Move a sofa");
  // The public footer waits for the job to settle (useFooterAfterContent: 700 ms idle), so wait for it where it belongs.
  if (footerExpected) await waitFor(() => expect(container.querySelector('[data-stub="marketing-footer"]')).not.toBeNull(), { timeout: 3000 });
  const shape = {
    appShell: !!container.querySelector('[data-stub="app-shell"]'),
    navbar: !!container.querySelector('[data-stub="marketing-navbar"]'),
    footer: !!container.querySelector('[data-stub="marketing-footer"]'),
    locked: document.documentElement.classList.contains("app-shell"),
    h1: container.querySelector("h1")?.textContent ?? "",
    // FTU-0939 (Q3-17 review): the info pages' guest Log in and join card are theirs; the job page has its own.
    guestJoinCard: !!container.querySelector("[data-guest-join-card]"),
    guestHeaderLogin: !!container.querySelector("[data-guest-header-login]"),
  };
  unmount();
  return shape;
}

describe("FTU-0150: the guest job page at /jobs/<id> (fix queue 12-03 Q4-14)", () => {
  it("FTU-0150: at 375 phone web draws the in-app shell, html locked, exactly as the app does", async () => {
    const web = await shell(375, false);
    const app = await shell(375, true);
    expect(web.appShell, "in-app shell").toBe(true);
    expect(web.navbar, "marketing bar").toBe(false);
    expect(web.footer, "marketing footer").toBe(false);
    expect(web.locked, "html.app-shell lock under AppShell").toBe(true);
    expect(web.h1).toMatch(/Move a sofa/);
    expect(web).toEqual(app);
  });

  // FTU-0939 (fix queue Q3-17 review): the help and legal pages' guest "Log in" (title row) and "New to Louisiana
  // Helpr?" card are opt-in (PublicHeaderPage guestJoin); the job page already has apply-to-signup and its own log in.
  it("FTU-0939: a guest on /jobs/<id> at 375 gets neither the info pages' title-row Log in nor their join card", async () => {
    for (const native of [false, true]) {
      const page = await shell(375, native);
      expect(page.appShell).toBe(true);
      expect(page.guestJoinCard, `join card (native ${native})`).toBe(false);
      expect(page.guestHeaderLogin, `title-row Log in (native ${native})`).toBe(false);
    }
  });

  it("FTU-0150: at 1280 the desktop browser keeps the site bar and footer, and the window scrolls (no lock)", async () => {
    const desk = await shell(1280, false, true);
    expect(desk.appShell).toBe(false);
    expect(desk.navbar).toBe(true);
    expect(desk.footer).toBe(true);
    expect(desk.locked).toBe(false);
    expect(desk.h1).toMatch(/Move a sofa/);
  });
});
