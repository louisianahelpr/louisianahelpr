import { test, expect, installSupabaseMocks, seedAuthedSession, mockRpc, FAKE_CUSTOMER, FAKE_HELPER, type FakeUser } from "./fixtures";
import { FEATURE_SWITCH_KEYS } from "../../src/config/featureSwitches";
import { appendFileSync } from "node:fs";

/**
 * WHAT ONE COLD LOAD OF EACH SCREEN ASKS THE SERVER (request budgets, 2026-12-29; owner rule: nothing slow for users).
 *
 * The nightly suites count requests over a whole run, so a read added to every page shows up days later as "51 per test
 * over 35.8", with nothing naming it. Four of the reads behind that run were the same request sent twice on one page
 * load. Here each signed-in screen is loaded once on a mocked backend, and:
 *   - no request (method, URL and body) may go out twice;
 *   - the screen may not ask for more than its number below. The numbers are this file's own measurement on these mocks
 *     (every feature switch on, as the shared test accounts have), not production's: adding a read a screen needs
 *     means raising its number in the same change, where a reviewer sees it.
 * PROBE_OUT=<file> also writes each screen's requests, in order, for finding what a new one is.
 */
const MAX: Record<string, number> = {
  "/home": 61,
  "/jobs": 41,
  "/jobs?tab=posted": 24,
  "/messages": 30,
  "/profile": 44,
  "/profile?tab=settings": 21,
  "/post-job": 26,
  "/declutter": 23,
};
/**
 * The one repeat left. /jobs reads the platform settings for the viewer's fee (useDashboardData) and for the one-time
 * setup fee in take-home pay (useOnboardingFee): both are money on the card, so joining them waits for a money review.
 */
// @two-way e2e/happy-path/reads-per-screen.spec.ts:toEqual(KNOWN_TWICE[route] ?? [])
const KNOWN_TWICE: Record<string, string[]> = { "/jobs": ["POST /rest/v1/rpc/get_public_platform_settings {}"] };
const PEOPLE: [string, FakeUser][] = [["customer", FAKE_CUSTOMER], ["helper", FAKE_HELPER]];
/** The bell counts and the to-do badge reads about a second after the page; nothing new starts after its 5 s cap. */
const WATCH_MS = 7_000;

const answer = (body: unknown) => ({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
const arrays = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, [] as unknown[]]));

for (const [who, user] of PEOPLE) {
  for (const [route, max] of Object.entries(MAX)) {
    test(`${who} ${route}: no read twice, at most ${max}`, async ({ page, context, baseURL }) => {
      await seedAuthedSession(context, user, baseURL ?? "");
      await installSupabaseMocks(page, {
        user,
        seed: true,
        rules: [
          mockRpc("feature_switches_for_me", Object.fromEntries(FEATURE_SWITCH_KEYS.map((k) => [k, true]))),
          mockRpc("features_open_to_everyone", ["declutter"]),
          mockRpc("rpc_ensure_my_handle", '"smoke"'),
        ],
      });
      // These two answer by what was asked for, in the shape production sends; anything else makes the app fall back to
      // its old single reads, which no member's page does.
      await page.route("**/rest/v1/rpc/my_badge_reads", (r) => {
        const keys = (r.request().postDataJSON() as { p_keys: string[] }).p_keys;
        return r.fulfill(answer({ ...arrays(...keys), shop_talks_unread: [{ unread: 0 }] }));
      });
      await page.route("**/rest/v1/rpc/get_my_activity_cores", (r) => {
        const parts = (r.request().postDataJSON() as { p_parts?: string[] }).p_parts;
        const posted = arrays("posted_jobs", "poster_applications", "offer_targets");
        const applied = arrays("my_applications", "application_jobs", "direct_offers", "violations", "reviews");
        return r.fulfill(answer({
          ...arrays("open_continue_days", "active_continue_days"),
          ...(parts?.includes("applied") ? {} : posted),
          ...(!parts || parts.includes("applied") ? applied : {}),
          ...(parts?.includes("posted_lean") ? { posted_lean: true } : {}),
        }));
      });

      const sent: string[] = [];
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (u.host.endsWith(".supabase.co")) sent.push(`${r.method()} ${u.pathname}${decodeURIComponent(u.search)} ${r.postData() ?? ""}`);
      });
      await page.goto(route);
      await page.waitForTimeout(WATCH_MS);
      if (process.env.PROBE_OUT) appendFileSync(process.env.PROBE_OUT, `=== ${who} ${route} ${sent.length}\n${sent.join("\n")}\n`);

      const twice = [...new Set(sent.filter((s, i) => sent.indexOf(s) !== i))].map((s) => s.slice(0, 160));
      expect(twice, `${route} sent the same request more than once`).toEqual(KNOWN_TWICE[route] ?? []);
      expect(sent.length, `${route} asked for:\n${sent.map((s) => s.slice(0, 120)).join("\n")}`).toBeLessThanOrEqual(max);
      // The meter is attached: a page that asked for nothing measured nothing.
      expect(sent.length).toBeGreaterThan(10);
    });
  }
}
