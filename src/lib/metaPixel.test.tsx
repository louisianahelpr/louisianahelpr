/**
 * The Meta Pixel loader (owner, 2026-11-22): the website only, never before the page has loaded and gone idle, never
 * for robots, tests or localhost, and one PageView per route change read from React Router's location.
 *
 * @mutate src/lib/metaPixel.ts | if (Capacitor.isNativePlatform()) return false; | if (Capacitor.isNativePlatform()) return true;
 * @mutate src/lib/metaPixel.ts | return automationReason() === null && !isLocalDevOrigin(); | return !isLocalDevOrigin();
 * @mutate src/lib/metaPixel.ts | if (win.document.readyState === "complete") afterLoad(); | if (true) afterLoad();
 * @mutate src/lib/metaPixel.ts | win.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS }); | run();
 * @mutate src/lib/metaPixel.ts | lastPath = pathname; | lastPath = null;
 * @mutate src/components/MetaPixelRoutes.tsx | }, [pathname, search]); | }, []);
 * @mutate src/lib/metaPixel.ts | fbq.allowDuplicatePageViews = true; | fbq.allowDuplicatePageViews = false;
 * @mutate src/lib/metaPixel.ts | if (onSecretPage(win, `${pathname}${search}`)) return; | if (false) return;
 * @mutate src/lib/metaPixel.ts |     carriesSecretToken(win.location.href) \|\| |     false \|\|
 * @mutate src/lib/metaPixel.ts |     fbq("set", "autoConfig", false, META_PIXEL_ID); |     void 0;
 * @mutate src/components/MetaPixelRoutes.tsx | metaPixelRoute(pathname, search); | metaPixelRoute(pathname);
 * @mutate src/lib/metaPixel.ts |   if (onSecretPage(win)) {\n    state = "idle"; |   if (false) {\n    state = "idle";
 * @mutate src/lib/metaPixel.ts |   if (onSecretPage(win)) {\n    state = "waiting"; |   if (false) {\n    state = "waiting";
 * @mutate src/lib/metaPixel.ts |   return keys.some((k) => !AD_PARAM.test(k)) \|\| /[=?&]/.test(win.location.hash); |   return false;
 * @mutate src/lib/metaPixel.ts |     carriesSecretToken(win.document.referrer ?? "") \|\| |     false \|\|
 * @mutate src/lib/metaPixel.ts |     installBaseCode(win, () => initAndCount(win)); |     installBaseCode(win, () => {}); initAndCount(win);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { useEffect } from "react";

const st = vi.hoisted(() => ({
  native: false,
  reason: null as null | "webdriver" | "flag" | "seed_user",
  local: false,
}));

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => st.native } }));
vi.mock("@/lib/automatedBrowser", () => ({
  automationReason: () => st.reason,
  isLocalDevOrigin: () => st.local,
}));

import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { FBEVENTS_SRC, META_PIXEL_ID, carriesSecretToken, metaPixelAllowed, metaPixelRoute, resetMetaPixelForTests } from "./metaPixel";
import { MetaPixelRoutes } from "@/components/MetaPixelRoutes";

type PixelWin = Window & { fbq?: { queue: unknown[][]; disablePushState?: boolean }; _fbq?: unknown; requestIdleCallback?: unknown };
const w = window as PixelWin;

let idleCallbacks: Array<() => void> = [];
const fbScripts = () => [...document.querySelectorAll("script")].filter((s) => s.src === FBEVENTS_SRC);
const pageViews = () => (w.fbq?.queue ?? []).filter((a) => a[0] === "track" && a[1] === "PageView").length;
/** fbevents.js arriving (jsdom fetches no scripts, so the test fires its load event). */
const loadFb = () => fbScripts().forEach((s) => s.dispatchEvent(new Event("load")));
const runIdle = () => {
  const cbs = idleCallbacks;
  idleCallbacks = [];
  cbs.forEach((cb) => cb());
};

beforeEach(() => {
  st.native = false;
  st.reason = null;
  st.local = false;
  idleCallbacks = [];
  w.requestIdleCallback = vi.fn((cb: () => void) => {
    idleCallbacks.push(cb);
    return 1;
  });
  resetMetaPixelForTests();
});

afterEach(() => {
  delete w.fbq;
  delete w._fbq;
  Reflect.deleteProperty(w, "requestIdleCallback");
  fbScripts().forEach((s) => s.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Meta Pixel: never in the app, never for robots, tests or localhost", () => {
  it.each([
    ["the iPhone/Android app", (): void => { st.native = true; }],
    ["a webdriver browser", (): void => { st.reason = "webdriver"; }],
    ["the lh_automation flag", (): void => { st.reason = "flag"; }],
    ["a signed-in test profile", (): void => { st.reason = "seed_user"; }],
    ["a dev or preview build on localhost", (): void => { st.local = true; }],
  ] as const)("is a no-op in %s", (_name, arrange: () => void) => {
    arrange();
    expect(metaPixelAllowed()).toBe(false);
    metaPixelRoute("/");
    runIdle();
    window.dispatchEvent(new Event("load"));
    runIdle();
    metaPixelRoute("/gift-guides");
    expect(idleCallbacks).toHaveLength(0);
    expect(w.fbq).toBeUndefined();
    expect(fbScripts()).toHaveLength(0);
  });

  it("stays dark when a test profile signs in while the page is still loading", () => {
    metaPixelRoute("/");
    expect(idleCallbacks).toHaveLength(1);
    st.reason = "seed_user";
    runIdle();
    expect(w.fbq).toBeUndefined();
    expect(fbScripts()).toHaveLength(0);
  });
});

describe("Meta Pixel: loads only after the page has loaded and gone idle", () => {
  it("nothing is injected until the idle callback runs, then the base code inits and counts one PageView", () => {
    expect(document.readyState).toBe("complete");
    metaPixelRoute("/");
    expect(w.fbq).toBeUndefined();
    expect(fbScripts()).toHaveLength(0);
    expect(idleCallbacks).toHaveLength(1);

    runIdle();
    expect(fbScripts()).toHaveLength(1);
    expect(fbScripts()[0].async).toBe(true);
    // Nothing is queued until fbevents.js has loaded: a queued call is sent with the address of the moment it arrives.
    expect(w.fbq?.queue).toEqual([]);
    loadFb();
    expect(w.fbq?.queue).toEqual([
      ["set", "autoConfig", false, META_PIXEL_ID],
      ["init", META_PIXEL_ID],
      ["track", "PageView"],
    ]);
    // fbevents.js would also count each pushState itself; the router listener does it once instead.
    expect(w.fbq?.disablePushState).toBe(true);
    // ...and fbevents.js drops a second PageView in one document unless this is set, so route changes would count zero.
    expect((w.fbq as { allowDuplicatePageViews?: boolean } | undefined)?.allowDuplicatePageViews).toBe(true);
  });

  it("waits for the load event when the page is still loading", () => {
    const ready = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    metaPixelRoute("/");
    expect(w.requestIdleCallback).not.toHaveBeenCalled();
    ready.mockReturnValue("complete");
    window.dispatchEvent(new Event("load"));
    expect(w.requestIdleCallback).toHaveBeenCalledTimes(1);
    expect(fbScripts()).toHaveLength(0);
    runIdle();
    expect(fbScripts()).toHaveLength(1);
  });

  it("without requestIdleCallback, waits a short timer after load", () => {
    vi.useFakeTimers();
    Reflect.deleteProperty(w, "requestIdleCallback");
    metaPixelRoute("/");
    vi.advanceTimersByTime(1499);
    expect(fbScripts()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(fbScripts()).toHaveLength(1);
    loadFb();
    expect(pageViews()).toBe(1);
  });
});

describe("Meta Pixel: PageView on every route change", () => {
  let go: (path: string) => void = () => {};
  const Driver = () => {
    const navigate = useNavigate();
    useEffect(() => {
      go = (path) => navigate(path);
    }, [navigate]);
    return null;
  };

  it("counts the first page once, then one PageView per new path from React Router's location", () => {
    render(
      <MemoryRouter initialEntries={["/gift-guides"]}>
        <Driver />
        <MetaPixelRoutes />
      </MemoryRouter>,
    );
    // Before idle: nothing loaded, and a route change before then is covered by the start PageView.
    act(() => go("/gift-guides/her"));
    expect(w.fbq).toBeUndefined();
    act(() => { runIdle(); loadFb(); });
    expect(pageViews()).toBe(1);

    act(() => go("/gift-guides/him"));
    expect(pageViews()).toBe(2);
    act(() => go("/gift-guides/him?sort=price"));
    expect(pageViews()).toBe(2);
    act(() => go("/legal"));
    expect(pageViews()).toBe(3);
    expect(fbScripts()).toHaveLength(1);
  });

  it("a remount on the same page (StrictMode, a lazy chunk re-rendering) does not count it twice", () => {
    metaPixelRoute("/gift-guides");
    runIdle();
    loadFb();
    expect(pageViews()).toBe(1);
    metaPixelRoute("/gift-guides");
    expect(pageViews()).toBe(1);
    metaPixelRoute("/gift-guides/kids");
    metaPixelRoute("/gift-guides/kids");
    expect(pageViews()).toBe(2);
  });
});

/**
 * Audit LT-1 (11-23): a Secret Santa reveal token or a Rentals invite token never reaches Meta. fbevents.js sends the
 * whole document address as dl=, so the pixel must not start, count a PageView or run automatic events on such a page.
 */
describe("Meta Pixel: never on a page whose address holds a reveal or invite token", () => {
  const SANTA = "/gift-guides/secret-santa/a1b2c3d4e5/LHSECRETTOKEN";
  const INVITE = "/rentals/invite/LHSECRETTOKEN";
  const LOGIN_INVITE = `/login?redirect=${encodeURIComponent(INVITE)}`;
  afterEach(() => window.history.replaceState(null, "", "/"));

  it.each([
    ["a Secret Santa reveal link", SANTA, ""],
    ["a Rentals invite link", INVITE, ""],
    ["the sign-in page carrying an invite link", "/login", `?redirect=${encodeURIComponent(INVITE)}`],
  ])("does not start the pixel on %s", (_n, path, search) => {
    window.history.replaceState(null, "", `${path}${search}`);
    metaPixelRoute(path, search);
    runIdle();
    expect(idleCallbacks).toHaveLength(0);
    expect(w.fbq).toBeUndefined();
    expect(fbScripts()).toHaveLength(0);
  });

  it("starts on the next page without a token, and never counts the token page", () => {
    window.history.replaceState(null, "", LOGIN_INVITE);
    metaPixelRoute("/login", LOGIN_INVITE.slice("/login".length));
    expect(w.fbq).toBeUndefined();
    window.history.replaceState(null, "", "/rentals");
    metaPixelRoute("/rentals");
    runIdle();
    loadFb();
    expect(pageViews()).toBe(1);
    // Back to the invite page after the pixel started: no PageView for it.
    window.history.replaceState(null, "", INVITE);
    metaPixelRoute(INVITE);
    expect(pageViews()).toBe(1);
  });

  it("a token page reached while fbevents.js is still loading sends nothing; the next clean page is counted", () => {
    metaPixelRoute("/gift-guides");
    runIdle();
    expect(fbScripts()).toHaveLength(1);
    window.history.replaceState(null, "", SANTA);
    metaPixelRoute(SANTA);
    // The script arrives on the reveal page: init and PageView would read this address, so neither is sent.
    loadFb();
    expect(w.fbq?.queue).toEqual([]);
    window.history.replaceState(null, "", "/gift-guides/her");
    metaPixelRoute("/gift-guides/her");
    expect(w.fbq?.queue.map((a) => a[0])).toEqual(["set", "init", "track"]);
    expect(pageViews()).toBe(1);
  });

  it("a page whose referrer is a token page never starts the pixel (fbevents.js sends the referrer as rl=)", () => {
    Object.defineProperty(document, "referrer", { value: `https://www.louisianahelpr.com${INVITE}`, configurable: true });
    try {
      window.history.replaceState(null, "", "/login");
      metaPixelRoute("/login");
      runIdle();
      metaPixelRoute("/rentals");
      runIdle();
      expect(w.fbq).toBeUndefined();
      expect(fbScripts()).toHaveLength(0);
    } finally {
      Reflect.deleteProperty(document, "referrer");
    }
    expect(document.referrer).not.toContain("LHSECRETTOKEN");
  });

  it("stays dark when the visitor opens a token page while the page is going idle", () => {
    metaPixelRoute("/gift-guides");
    expect(idleCallbacks).toHaveLength(1);
    window.history.replaceState(null, "", SANTA);
    runIdle();
    expect(w.fbq).toBeUndefined();
    expect(fbScripts()).toHaveLength(0);
  });

  it("turns automatic events off before init, so fbevents.js sends nothing on its own from a token page", () => {
    metaPixelRoute("/");
    runIdle();
    loadFb();
    expect(w.fbq?.queue.slice(0, 2)).toEqual([
      ["set", "autoConfig", false, META_PIXEL_ID],
      ["init", META_PIXEL_ID],
    ]);
  });

  it("the router listener passes the query, so /login?redirect=<invite> is caught", () => {
    render(
      <MemoryRouter initialEntries={[LOGIN_INVITE]}>
        <MetaPixelRoutes />
      </MemoryRouter>,
    );
    runIdle();
    expect(idleCallbacks).toHaveLength(0);
    expect(w.fbq).toBeUndefined();
  });

  it("every route in App.tsx with a :token param is caught, literal and inside a sign-in redirect", () => {
    const app = blankComments(readFileSync("src/App.tsx", "utf8"));
    const tokenRoutes = [...app.matchAll(/<Route\s+path="([^"]*:token[^"]*)"/g)].map((m) => m[1]);
    expect(tokenRoutes.length).toBeGreaterThan(1);
    for (const route of tokenRoutes) {
      const url = route.replace(/:code\b/g, "a1b2c3d4e5").replace(/:token\b/g, "LHSECRETTOKEN").replace(/:\w+/g, "x1");
      expect(carriesSecretToken(url), route).toBe(true);
      expect(carriesSecretToken(`/login?redirect=${encodeURIComponent(url)}`), route).toBe(true);
    }
    expect(carriesSecretToken("/gift-guides/secret-santa")).toBe(false);
    expect(carriesSecretToken("/gift-guides/her")).toBe(false);
  });
});

/**
 * SEQ-01 (12-27): fbevents.js sends the whole address and cannot be told not to, so on an address with a parameter of
 * ours it is never asked: the page is counted by one image request that names the path and nothing else.
 */
describe("Meta Pixel: never our own query", () => {
  // eslint-disable-next-line no-restricted-syntax -- a test of what the website sends; it never leaves this process
  const HERE = window.location.origin;
  const sent: string[] = [];
  class FakeImage { set src(v: string) { sent.push(v); } }
  beforeEach(() => { sent.length = 0; vi.stubGlobal("Image", FakeImage); });
  afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
  const go = (address: string) => {
    window.history.replaceState(null, "", address);
    metaPixelRoute(window.location.pathname, window.location.search);
  };

  it("counts the path once, without loading fbevents.js, and starts it on the next clean page", () => {
    go("/login?redirect=%2Fprofile%3Ftab%3Dsecurity");
    runIdle();
    expect(fbScripts()).toHaveLength(0);
    expect(sent).toHaveLength(1);
    const q = new URL(sent[0]).searchParams;
    expect([q.get("id"), q.get("ev"), q.get("dl")]).toEqual([META_PIXEL_ID, "PageView", `${HERE}/login`]);
    expect(sent[0]).not.toMatch(/redirect|security/);
    go("/gift-guides");
    runIdle();
    loadFb();
    expect(pageViews()).toBe(1);
    // Started: a later address with a query still goes without it.
    go("/profile?tab=earnings");
    expect(pageViews()).toBe(1);
    expect(sent).toHaveLength(2);
    expect(new URL(sent[1]).searchParams.get("dl")).toBe(`${HERE}/profile`);
  });

  it("an ad click with a parameter of ours still tells Meta which click it was, and nothing else", () => {
    go("/signup?ref=ABC123&fbclid=IwAR0abc");
    runIdle();
    expect(fbScripts()).toHaveLength(0);
    const q = new URL(sent[0]).searchParams;
    expect(q.get("fbc")).toMatch(/^fb\.1\.\d{13}\.IwAR0abc$/);
    expect(q.get("dl")).toBe(`${HERE}/signup`);
    expect(sent[0]).not.toContain("ABC123");
  });

  it("a query that appears while fbevents.js loads is not sent either", () => {
    go("/gift-guides");
    runIdle();
    go("/search?q=lost+dog");
    loadFb();
    expect(w.fbq?.queue).toEqual([]);
    expect(sent.map((s) => new URL(s).searchParams.get("dl"))).toEqual([`${HERE}/search`]);
  });

  it("Meta's click id, campaign labels and a page anchor go through fbevents.js as before", () => {
    go("/gift-guides?fbclid=abc&utm_source=fb#deals");
    runIdle();
    loadFb();
    expect(pageViews()).toBe(1);
    expect(sent).toEqual([]);
  });
});
