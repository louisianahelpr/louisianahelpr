import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normalizeDeepLinkUrl } from "@/lib/deepLinkRoute";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

/**
 * Every path the AASA claims must be servable BY THE WEB, not just by the app.
 *
 * `src/lib/deepLinkRoute.ts` states the invariant in its own header — "All
 * allowed paths in AASA must either match an App.tsx route or normalize to one
 * here" — and it was false for five patterns at once: `/j/*`, `/u/*`, `/m/*`,
 * `/messages/*` and `/post-job/*` were claimed and normalized, but no route in
 * `src/App.tsx` matched any of them, so on the web all five fell through to
 * `path="*"` and rendered NotFound.
 *
 * That is the wrong half of the contract to have working. AASA only routes
 * into the app for someone who ALREADY HAS the app; the recipient of a texted
 * short link is by construction the person most likely not to. They got the
 * 404, and nothing recorded it — Apple hands the URL to Safari silently when
 * the app is absent (see the header of `scripts/aasa-link-census.mjs` on why
 * this class of rot is invisible from both client and server).
 *
 * So this test is deliberately STATIC and lives in vitest rather than in the
 * deployment probe: it costs milliseconds, needs no network, and fails on the
 * commit that introduces the drift instead of on the deploy that ships it.
 *
 * It checks three things:
 *   1. every non-excluded `paths` claim resolves to a registered route,
 *   2. `paths` and `components` describe the same list (they are two
 *      representations of one decision, and Apple reads `components` on iOS 13+
 *      while older tooling and every human reads `paths`), and
 *   3. every `NOT` rule precedes every claim — a first-match-wins list where an
 *      exclusion sits below a wildcard is an exclusion that does nothing.
 */

const repoRoot = resolve(__dirname, "../..");
const aasa = JSON.parse(
  readFileSync(resolve(repoRoot, "public/.well-known/apple-app-site-association"), "utf8"),
);
const appSrc = readFileSync(resolve(repoRoot, "src/App.tsx"), "utf8");

const detail = aasa.applinks.details[0];
const paths: string[] = detail.paths;
const components: { "/": string; "?"?: Record<string, string>; exclude?: boolean }[] = detail.components;
/**
 * FTU-0002: a claim scoped to a query ("?") has no legacy `paths` form (legacy paths match the path only), and
 * neither does the bare exclusion of the same path right below it. The pair lives in `components` alone, which is
 * all iOS 13+ reads (the app's floor is iOS 15). Pinned exactly below, so this cannot quietly widen.
 */
const queryScoped = (c: (typeof components)[number], i: number): boolean =>
  !!c["?"] || (c.exclude === true && i > 0 && !!components[i - 1]["?"] && components[i - 1]["/"] === c["/"]);
const legacyComponents = components.filter((c, i) => !queryScoped(c, i));

/**
 * Every `path=` registered in the router, MINUS the `*` catch-all. Matching the
 * catch-all is precisely the failure this test exists to catch, so it must not
 * count as a match.
 */
const registered = [...appSrc.matchAll(/<Route\s+path="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((p) => p !== "*");

/** React Router path pattern → regex over a concrete pathname. */
function routeMatcher(pattern: string): RegExp {
  const body = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\/\*$/, "(?:/.*)?")
    .replace(/:[A-Za-z0-9_]+/g, "[^/]+");
  return new RegExp(`^${body}$`);
}
const matchers = registered.map(routeMatcher);
const isRegistered = (pathname: string) => matchers.some((re) => re.test(pathname));

/**
 * A concrete URL for a claim. Apple's `*` matches any characters including
 * `/`, but one segment is the shape every link we actually mint uses, and it
 * is the shape the normalizer's own regexes are written against.
 */
const SAMPLE_SEGMENT = "sample-id";
const concrete = (claim: string) => claim.replace(/\*/g, SAMPLE_SEGMENT);

/** Addresses the database links to that no claim covers, each with why ("x" stands for an id). */
// @two-way src/test/aasaRouteParity.test.ts:toEqual(Object.keys(OPENS_IN_THE_BROWSER).sort())
const NOT_OPEN_YET = "the section is not open to the public yet (docs/NOT-LAUNCHED.md); claiming it is its launch's job";
const OPENS_IN_THE_BROWSER: Record<string, string> = {
  "/account-banned": "an account state, not a place: the app itself sends a banned member there",
  "/rentals": NOT_OPEN_YET,
  "/rentals/listings/x": NOT_OPEN_YET,
  "/rentals/requests/x": NOT_OPEN_YET,
  "/shops": NOT_OPEN_YET,
  "/shops/dashboard": NOT_OPEN_YET,
  "/shops/mine": NOT_OPEN_YET,
  "/shops/orders": NOT_OPEN_YET,
  "/shops/x": NOT_OPEN_YET,
};

// @mutate src/App.tsx | <Route path="/jobs/:id" | <Route path="/jobsx/:id"
describe("AASA ↔ router parity", () => {
  const claims = paths.filter((p) => !p.startsWith("NOT "));

  /**
   * FLOOR. Every assertion below is per-claim, so an AASA file whose `paths`
   * array was emptied or renamed would pass all of them vacuously — and an
   * empty AASA is precisely the deploy in which no universal link opens the
   * app at all. 17 claims since Q194 (2026-09-23), 25 since HA-03 (2026-11-23); the floor is the count minus
   * headroom, not the count, so adding one is not a test edit.
   */
  it("the AASA actually claims something", () => {
    expect(claims.length).toBeGreaterThan(22);
    expect(legacyComponents.length).toBe(paths.length);
  });

  /**
   * THE WEB HALF, and the one that was broken.
   *
   * On the web nothing calls `normalizeDeepLinkUrl` unless a <Route> matched
   * first and mounted something that does — the normalizer runs off Capacitor's
   * `appUrlOpen`, which never fires in a browser. So web reachability is
   * exactly "React Router matches the claimed path", with no normalizer in the
   * loop. Asserting the NORMALIZED path instead would have passed on the broken
   * router (`/j/x` normalizes to `/jobs/x`, which has always been a route) and
   * missed every one of the six patterns this test was written for.
   */
  it.each(claims)("claim %s matches a <Route> in src/App.tsx", (claim) => {
    const pathname = concrete(claim);
    expect(
      isRegistered(pathname),
      `${claim} is claimed in AASA but ${pathname} matches no <Route>, so on the web it falls through to path="*" and renders the in-app 404`,
    ).toBe(true);
  });

  /**
   * THE APP HALF. A claim the normalizer refuses (`null`) or hands back
   * verbatim onto a nonexistent route is dead inside the app instead.
   */
  it.each(claims)("claim %s normalizes onto a real route", (claim) => {
    const target = normalizeDeepLinkUrl(`https://louisianahelpr.com${concrete(claim)}`);
    expect(target, `${claim} is claimed but normalizeDeepLinkUrl returns null`).not.toBeNull();
    const pathname = (target as string).split(/[?#]/, 1)[0];
    expect(
      isRegistered(pathname),
      `${claim} normalizes to ${pathname}, which matches no <Route> in src/App.tsx`,
    ).toBe(true);
  });

  it("paths and components describe the same list, in the same order", () => {
    expect(legacyComponents.map((c) => (c.exclude ? `NOT ${c["/"]}` : c["/"]))).toEqual(paths);
    // The only query-scoped entries: the confirm link's token_hash claim, then the bare page's exclusion (FTU-0002).
    expect(components.filter(queryScoped).map((c) => `${c.exclude ? "NOT " : ""}${c["/"]}${c["?"] ? `?${Object.keys(c["?"]).join("&")}` : ""}`))
      .toEqual(["/signup-pending?token_hash", "NOT /signup-pending"]);
  });

  it("every NOT rule precedes every claim", () => {
    // First-match-wins: an exclusion listed after a broader claim never runs.
    // (Mirrors the deployment probe's check, but at commit time.)
    const firstClaim = paths.findIndex((p) => !p.startsWith("NOT "));
    const lastExclusion = paths.reduce(
      (acc, p, i) => (p.startsWith("NOT ") ? i : acc),
      -1,
    );
    expect(lastExclusion).toBeLessThan(firstClaim);
  });

  /**
   * App audit 11-23 HA-03: the file stopped at the September list, so every Declutter email button (See the item, See
   * your order, See your sale), a shared /u/ profile, /book/, /tips/, /search and /helprs opened Safari, often signed
   * out, instead of the app. Each launched area's member entry points are claimed. /shops/* stays out while Shops is
   * not launched (docs/NOT-LAUNCHED.md); claiming it is the launch's job.
   */
  // @mutate public/.well-known/apple-app-site-association |           "/declutter/item/*",\n | \n
  it("HA-03: Declutter, shared profiles, booking, tips, search and Find a Helpr open the app", () => {
    const launched = ["/declutter", "/declutter/item/*", "/declutter/sell", "/u/*", "/book/*", "/tips/*", "/search", "/helprs"];
    expect(launched.filter((p) => !claims.includes(p))).toEqual([]);
    expect(claims.filter((p) => p.startsWith("/shops"))).toEqual([]);
  });

  /**
   * IPH-10 (audit 2026-12-27): quotes opened to everyone and their emails link to /quotes/send/<id> and
   * /quotes?request=, which nothing here claimed, so the taps opened Safari, often signed out. The lists above are kept
   * by hand; this reads the links the DATABASE writes (the last definition of every function) and holds each one to
   * a claim, an exclusion, or a reason below. Exact both ways.
   */
  // @mutate public/.well-known/apple-app-site-association |           "/quotes/send/*",\n | \n
  it("IPH-10: every address a database function links to opens the app, or is listed with why it does not", () => {
    const apple = (pattern: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    const claimed = (path: string) => paths.some((p) => apple(p.replace(/^NOT /, "")).test(path));
    const linked = new Set<string>();
    for (const def of effectiveDefs(resolve(repoRoot, "supabase/migrations")).values()) {
      for (const m of blankSqlComments(def.stmt).matchAll(/'(\/[a-z][a-z0-9_-]*(?:\/[a-z0-9_-]+)*\/?)(?=['?#])/g)) {
        if (isRegistered(m[1].replace(/\/$/, "/x"))) linked.add(m[1].replace(/\/$/, "/x"));
      }
    }
    expect(linked.size).toBeGreaterThan(15);
    expect(linked.has("/quotes/send/x")).toBe(true);
    expect([...linked].filter((p) => !claimed(p)).sort()).toEqual(Object.keys(OPENS_IN_THE_BROWSER).sort());
  });

  it("the excluded auth paths stay excluded", () => {
    // Not a style preference — a gated decision, and the gate is not the hash
    // fix that landed in c538e318. supabase-js reads the fragment only inside
    // detectSessionInUrl, which runs at client CONSTRUCTION (app boot from
    // capacitor://localhost/, long before appUrlOpen delivers the link), so
    // claiming these would render the reset form with `ready=true` and NO
    // session, and updateUser({password}) would fail with "Auth session
    // missing" AFTER the user typed a new password. The precondition is an
    // explicit setSession() from the fragment on the native deep-link path.
    // Delete this test in the same commit that adds it — not before.
    expect(paths).toContain("NOT /reset-password");
    // The signup-confirmation landing (Signup.tsx emailRedirectTo) — it was
    // /account-pending until Q193 deleted that screen. FTU-0002: the BARE page
    // (GoTrue's link, session in the fragment) stays excluded, in components,
    // directly under the one claim on it: the scanner-safe link, whose
    // token_hash rides in the query and is spent by verifyOtp in whichever
    // client shows the page. No legacy `paths` entry claims it at all.
    const pending = components.filter((c) => c["/"] === "/signup-pending");
    expect(pending).toHaveLength(2);
    expect(pending[0]["?"]).toEqual({ token_hash: "?*" });
    expect(pending[0].exclude).toBeUndefined();
    expect(pending[1].exclude).toBe(true);
    expect(pending[1]["?"]).toBeUndefined();
    expect(components.indexOf(pending[1])).toBe(components.indexOf(pending[0]) + 1);
    expect(paths.filter((p) => p.replace(/^NOT /, "").startsWith("/signup-pending"))).toEqual([]);
  });
});
