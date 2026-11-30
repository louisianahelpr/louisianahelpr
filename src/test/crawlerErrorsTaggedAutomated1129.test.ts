/**
 * A crawler's renderer is not a person: its error rows are tagged automated, so the user-error-screen alert
 * (user_error_screen_is_real skips tags.automated) never pages it as a real guest (Q2833, Q2856, Q2857, Q2858, Q2859).
 *
 * MEASURED 2026-11-29 (read-only SQL on error_logs): every "Failed to fetch dynamically imported module" row of
 * 11-26..11-29 (27 rows, the RouteErrorBoundary screens on four gift guides and /holidays among them) carried the
 * user agent "... (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))";
 * both /25days "We couldn't load this page" rows were "... (compatible; Googlebot/2.1; +http://www.google.com/bot.html)".
 * navigator.webdriver is false in those renderers, so isAutomatedBrowser() alone missed them.
 *
 * @mutate src/lib/errorLogger.ts |     tags: isAutomatedBrowser() \|\| isKnownCrawler() ? { ...(opts.tags ?? {}), automated: true } : (opts.tags ?? {}), |     tags: isAutomatedBrowser() ? { ...(opts.tags ?? {}), automated: true } : (opts.tags ?? {}),
 * @mutate src/lib/automatedBrowser.ts | meta-webindexer\| |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchSpy = vi.hoisted(() => vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 201 })));
vi.stubGlobal("fetch", fetchSpy);
vi.mock("@/lib/sentry", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ captureException: vi.fn() }));

import { report } from "@/lib/errorLogger";
import { isCrawlerUserAgent } from "@/lib/automatedBrowser";

/** The crawlers' user agents exactly as prod error_logs stored them (2026-11-19..29). */
const MEASURED_CRAWLERS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.8103.78 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.88 Mobile Safari/537.36 (compatible; AdsBot-Google-Mobile; +http://www.google.com/mobile/adsbot.html)",
];
/** Real people's browsers from the same rows (in-app browsers included): never tagged. */
const PEOPLE = [
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.3 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D72 Safari/604.1 [FBAN/FBIOS;FBAV/569.0.0]",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 HelprApp",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
];

type Row = { message: string; tags: Record<string, unknown> };
const setUA = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
const rowsSent = async (): Promise<Row[]> => {
  await new Promise((r) => setTimeout(r, 300));
  return fetchSpy.mock.calls.flatMap((c) => JSON.parse(String(c[1].body)) as Row[]);
};
const realUA = window.navigator.userAgent;

beforeEach(() => {
  Object.defineProperty(window, "location", { value: new URL("https://www.louisianahelpr.com/gift-guides/black-friday"), writable: true });
  fetchSpy.mockClear();
});
afterEach(() => setUA(realUA));

describe("crawler user agents", () => {
  it("every measured crawler is recognised, and no person's browser is (inventory floor)", () => {
    expect(MEASURED_CRAWLERS.length).toBeGreaterThan(4);
    for (const ua of MEASURED_CRAWLERS) expect(isCrawlerUserAgent(ua), ua).toBe(true);
    for (const ua of PEOPLE) expect(isCrawlerUserAgent(ua), ua).toBe(false);
  });

  it("a crawler's error-screen row lands tagged automated (the alert then skips it)", async () => {
    setUA(MEASURED_CRAWLERS[0]);
    report(new TypeError("Failed to fetch dynamically imported module: https://www.louisianahelpr.com/assets/GiftGuides-CVH1R8Vv.js"), {
      tags: { source: "RouteErrorBoundary", kind: "user-error-screen", screen: "/gift-guides/black-friday" },
    });
    const rows = await rowsSent();
    expect(rows).toHaveLength(1);
    expect(rows[0].tags.automated).toBe(true);
  });

  it("a person's row is not tagged (the floor)", async () => {
    setUA(PEOPLE[0]);
    report(new Error("a real bug on the guide"), { tags: { source: "RouteErrorBoundary", kind: "user-error-screen", screen: "/gift-guides/her" } });
    const rows = await rowsSent();
    expect(rows).toHaveLength(1);
    expect(rows[0].tags.automated).toBeUndefined();
  });
});
