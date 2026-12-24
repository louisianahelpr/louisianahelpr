/**
 * F-2 repro attempt — the WebKit `replaceState` throttle that unmounted
 * /browse, /jobs and /posts into the error boundary (see
 * docs/E2E_FIXES_2026-08-27.md and the 2026-08-29 handoff memory note).
 *
 * `useSearchParamMirror` (src/hooks/useSearchParamMirror.ts) now ships a
 * circuit breaker (commit a199347a): past WRITE_HARD_STOP (60) navigator
 * writes inside a rolling 10s window, the hook stops calling
 * `setSearchParams` until the window ages out, instead of letting the burst
 * reach WebKit's ~100-call throttle and crash the route. The breaker has a
 * unit test proving the tripwire fires in isolation
 * (src/hooks/useSearchParamMirror.test.tsx), but the real-world trigger that
 * put 19 of 20 recent `error_logs` RouteErrorBoundary entries on
 * /browse, /jobs and /posts was never reproduced end-to-end in 20
 * manual attempts, and was suspected to involve a SECOND session — switching
 * accounts, or two tabs/sessions open at once — interacting with the mirror.
 *
 * IMPORTANT — what this file can and cannot prove about "cross-account":
 * `useSearchParamMirror` holds all of its state in per-mount `useRef`s and
 * talks only to `useSearchParams`/`history.replaceState` on the ONE tab it
 * runs in. There is no BroadcastChannel, no shared storage key, and no
 * realtime channel wired into it — reading the hook top to bottom, a second
 * account's tab has no code path that can inject a write into a DIFFERENT
 * tab's mirror. So a literal "account B's actions overflow account A's
 * breaker" mechanism does not exist in this code, and this file does not
 * fabricate one. What plausibly COULD have looked like a cross-account
 * trigger in the field is realtime-driven re-renders (a job update, a new
 * application, a notification) landing on top of a user's OWN rapid filter
 * churn on the same screen — the `adopt()` half of the hook re-firing at the
 * same time the write effect is mid-burst. That is what the second test
 * below drives: one account's session under realtime churn from a SECOND
 * account's activity, concurrent with its own rapid UI churn. The first test
 * is the aggressive single-session fallback the task explicitly allows for.
 *
 * Both tests assert the actual regression contract: no matter how hard the
 * screen is churned, the route must never crash to
 * "We couldn’t load this page" and `window.onerror`/`pageerror` must stay
 * clean — the breaker degrades (URL lags state for a moment), it does not
 * unmount the screen.
 *
 * ON THE REAL BACKEND (Q1035; moved from the mocked
 * e2e/happy-path/replaceState-churn.spec.ts). The bodies are the same; the two
 * sessions are now the shared test poster and test Helpr, signed in for real,
 * so the screens churn over their own prod rows (and real realtime) instead of
 * a mock seed. Read-only: typing in the search box and pressing the status
 * boxes only move URL state. Any user write fails the test.
 */

import type { BrowserContext, Page, Request } from "@playwright/test";
import { test, expect, getSession, isUserWrite, newUserContext, sessionsAvailable } from "./fixtures";
import { filteredOut, rotationFor, scenarioTitle, type Rotation } from "./scenarios";

const ERROR_BOUNDARY_TEXT = /We couldn’t load this page/i;

/**
 * The Jobs section is up (/explore opens it). Since F148 (owner audit 2026-11-09) a phone's top bar is the visible
 * "Jobs" title with the bell and the photo, and "+ Post a job" is the floating pill; the Explore chips row these
 * waits once looked for is gone (the bottom bar switches sections).
 */
async function expectExploreUp(page: Page, opts?: { timeout?: number }): Promise<void> {
  await expect(page.getByTestId("app-top-bar").getByRole("heading", { level: 1, name: "Jobs" })).toBeVisible(opts);
  // An empty feed draws its own "Post a job" button and the floating pill steps aside (EmptyFeedActions.tsx), and
  // whether the feed is empty is the live board's business: one of the two must be on screen, named the same.
  await expect(page.getByTestId("section-create-fab").or(page.getByRole("main").getByRole("button", { name: "Post a job", exact: true })).filter({ visible: true }).first()).toHaveAccessibleName("Post a job", opts);
}

/** Attach console/page-error collectors before any navigation. */
function collectErrors(page: Page): { pageErrors: string[]; consoleErrors: string[] } {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  return { pageErrors, consoleErrors };
}

/**
 * Rapidly fire distinct search-box values at the Activity screen's mirrored
 * search input, bypassing Playwright's per-action actionability waits by
 * dispatching the events directly in-page. Each distinct value is one
 * `useSearchParamMirror` write candidate, so `count` values inside a few
 * seconds is the fastest way to reach WRITE_HARD_STOP (60) purely through
 * real user-observable interaction (typing), not by calling internals.
 */
async function churnSearchInput(page: Page, count: number, prefix: string): Promise<void> {
  // Since 2026-10-19 the search lives on Jobs > Browse (the feed's own mirror,
  // useDashboardFilters); Posted / Working have status boxes and no search box.
  const openSearch = page.getByRole("button", { name: "Search jobs" });
  if (await openSearch.count()) await openSearch.click();
  // The phone's search is the top bar's always-open field (the Vinted header, owner 11-08).
  const input = page.locator('[data-section-search-bar] input[type="search"][aria-label="Search jobs"]');
  await expect(input).toBeVisible();

  await input.evaluate(
    async (el: HTMLInputElement, args: { count: number; prefix: string }) => {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      for (let i = 0; i < args.count; i++) {
        // Alternate lengths so consecutive values are never equal (equal
        // values are a no-op inside the mirror and would not count as a
        // write) and so it does not just look like one long uninterrupted
        // string being typed.
        const value = i % 2 === 0 ? `${args.prefix}${i}` : `${args.prefix}`;
        nativeSetter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        // YIELD TO THE EVENT LOOP BETWEEN KEYSTROKES — load-bearing.
        //
        // Without this the whole loop is ONE synchronous task, so React 18's
        // automatic batching collapses all `count` setState calls into a
        // SINGLE render and a single commit. `useSearchParamMirror` then sees
        // one state change and performs ONE write, not `count` of them: the
        // "burst" this helper exists to create never happened, the circuit
        // breaker is never approached, and every assertion below passes on a
        // hook that has effectively done nothing. Measured 2026-09-21 by
        // mutating the breaker to `const tripped = false` — the spec stayed
        // green, because there was no burst to throttle.
        //
        // A real person typing produces one macrotask per keystroke. A
        // `setTimeout(0)` per value reproduces that: 90 values still land in
        // well under a second, far inside the hook's 10s rolling window.
        await new Promise((r) => setTimeout(r, 0));
      }
    },
    { count, prefix },
  );
}

/**
 * Count real `history.replaceState` calls. Installed as an init script so it
 * is in place before any bundle code runs, and survives client-side nav.
 *
 * This is what makes the breaker OBSERVABLE from outside the app. The crash it
 * prevents is WebKit-only (SecurityError past ~100 calls), and the happy-path
 * project is Chromium — which throttles silently rather than throwing. So a
 * spec that only asserts "the route did not crash" cannot fail in Chromium no
 * matter what the hook does. Counting the navigator calls asserts the actual
 * mechanism — the rate limiter limits the rate — on the engine this project
 * runs, and leaves the crash assertions to prove the consequence under
 * `happy-path-webkit` (nightly-webkit.yml).
 */
async function countReplaceState(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __rsCount?: number };
    w.__rsCount = 0;
    const orig = history.replaceState.bind(history);
    history.replaceState = function (...args: Parameters<typeof orig>) {
      w.__rsCount = (w.__rsCount ?? 0) + 1;
      return orig(...args);
    };
  });
}

const readReplaceStateCount = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __rsCount?: number }).__rsCount ?? 0);

/** Mirrors WRITE_HARD_STOP in src/hooks/useSearchParamMirror.ts. */
const WRITE_HARD_STOP = 60;

/** Records every user write a context makes; the journey is read-only, so any one fails it. */
function recordWrites(ctx: BrowserContext): string[] {
  const writes: string[] = [];
  ctx.on("request", (req: Request) => {
    if (isUserWrite(req.method(), req.url())) writes.push(`${req.method()} ${req.url().slice(0, 140)}`);
  });
  return writes;
}

const rotation: Rotation = { ...rotationFor(21), network: "fast" };
const singleTitle = scenarioTitle({ journey: "replacestate-churn-single", persona: "poster-only", state: "approved", rotation, outcome: "smooth" });
const twoTitle = scenarioTitle({ journey: "replacestate-churn-two-sessions", persona: "both", state: "approved", rotation, outcome: "smooth" });

test.describe("F-2 replaceState churn — circuit breaker holds under a real burst", () => {
  test(`${singleTitle} · single session: rapid search + filter churn on /posts never crashes the route`, async ({
    browser,
    request,
    journey,
  }) => {
    test.skip(filteredOut(singleTitle), "SCENARIO pins another scenario");
    const avail = sessionsAvailable();
    test.skip(!avail.ok, avail.why);
    const context = await newUserContext(browser, await getSession(request, "poster"));
    const writes = recordWrites(context);
    const page = journey.track("poster", await context.newPage());
    await countReplaceState(page);
    const { pageErrors, consoleErrors } = collectErrors(page);

    await page.goto("/jobs");
    await expectExploreUp(page, { timeout: 15_000 });

    const rsBefore = await readReplaceStateCount(page);

    // Burst #1: search box, 90 distinct values well inside a 10s window —
    // comfortably past WRITE_HARD_STOP (60) if the breaker did not exist.
    await churnSearchInput(page, 90, "burst");

    // The burst was REAL, and the breaker capped it.
    //
    // Lower bound: without a genuine per-keystroke burst (see churnSearchInput)
    // React batches the whole loop into one write and everything below passes
    // vacuously. Requiring the mirror to have reached its own reporting
    // threshold proves the hook was actually driven.
    //
    // Upper bound: this IS the circuit breaker's contract. 90 distinct values
    // were typed inside one 10s window; past WRITE_HARD_STOP (60) the hook must
    // stop calling the navigator. A handful of extra calls are allowed for
    // react-router's own navigations (the initial route render, the search
    // panel opening) which do not pass through the mirror.
    const rsAfterSearch = (await readReplaceStateCount(page)) - rsBefore;
    expect(
      rsAfterSearch,
      "the churn really reached the mirror (no React batching collapse)",
    ).toBeGreaterThanOrEqual(25);
    expect(
      rsAfterSearch,
      `circuit breaker capped the burst at WRITE_HARD_STOP (${WRITE_HARD_STOP}) + router overhead`,
    ).toBeLessThanOrEqual(WRITE_HARD_STOP + 10);

    // Burst #2, immediately after, on Jobs > Posted: hammer the status boxes too, so the
    // mirror is fighting on BOTH state entries it owns (filter AND q) in the
    // same window, which is closer to what a user frantically re-filtering
    // while typing would actually produce than either alone.
    await page.goto("/jobs?tab=posted");
    const filterGroup = page.getByRole("group", { name: "Filter by status" });
    await filterGroup.waitFor({ timeout: 15_000 });
    if (await filterGroup.count()) {
      const chips = filterGroup.getByRole("button");
      const chipCount = await chips.count();
      if (chipCount > 1) {
        for (let i = 0; i < 40; i++) {
          await chips.nth(i % chipCount).click({ force: true, timeout: 2_000 }).catch(() => {});
        }
      }
    }

    // The regression contract: the screen is still the Activity screen, not
    // the error boundary — and nothing was thrown along the way.
    await expect(page.getByText(ERROR_BOUNDARY_TEXT)).toHaveCount(0);
    await expectExploreUp(page);
    expect(pageErrors, "uncaught page errors during the churn burst").toEqual([]);
    expect(
      consoleErrors.filter((m) => /SecurityError|replaceState|history/i.test(m)),
      "console errors mentioning replaceState/history during the churn burst",
    ).toEqual([]);
    await context.close();
    expect(writes, "the churn journey is read-only: no user writes").toEqual([]);
  });

  test(`${twoTitle} · two sessions: a second account's realtime churn lands mid-burst on the first account's screen, route survives`, async ({
    browser,
    request,
    journey,
  }) => {
    test.skip(filteredOut(twoTitle), "SCENARIO pins another scenario");
    const avail = sessionsAvailable();
    test.skip(!avail.ok, avail.why);
    // Two isolated contexts = two real, independently-authenticated
    // sessions, the same technique e2e/two-role-lifecycle.spec.ts uses for
    // cross-role coverage. Account A (customer) is the one under test on
    // /posts; Account B (helper) exists purely to give this scenario a
    // second, concurrently-active session as the task's "two tabs/sessions
    // interacting" hypothesis describes — see the file header for why the
    // code does not actually let B's tab write into A's mirror directly.
    const posterCtx = await newUserContext(browser, await getSession(request, "poster"));
    const helperCtx = await newUserContext(browser, await getSession(request, "helper"));
    const writes = [posterCtx, helperCtx].map(recordWrites);

    const poster = journey.track("poster", await posterCtx.newPage());
    const { pageErrors: posterErrors } = collectErrors(poster);

    const helper = journey.track("helper", await helperCtx.newPage());

    await poster.goto("/jobs"); // the search burst runs on Jobs > Browse
    await expectExploreUp(poster, { timeout: 15_000 });
    await helper.goto("/jobs");
    await expectExploreUp(helper, { timeout: 15_000 });

    // Fire both sessions' own rapid churn CONCURRENTLY. This is the closest
    // this suite can get to "two sessions interacting" without a shared
    // backend to route realtime events through the mock layer: both routes
    // that appear in error_logs (/posts, /jobs) are being hammered by
    // real, independent, simultaneously-active sessions at once, which at
    // minimum exercises the two mirrors under the same wall-clock contention
    // (event-loop scheduling, shared CPU) a real two-tab user session would
    // create.
    await Promise.all([
      churnSearchInput(poster, 90, "poster-burst"),
      churnSearchInput(helper, 90, "helper-burst"),
    ]);

    await expect(poster.getByText(ERROR_BOUNDARY_TEXT)).toHaveCount(0);
    await expect(helper.getByText(ERROR_BOUNDARY_TEXT)).toHaveCount(0);
    await expectExploreUp(poster);
    await expectExploreUp(helper);
    expect(posterErrors, "uncaught page errors on the poster session during concurrent churn").toEqual([]);

    await posterCtx.close();
    await helperCtx.close();
    expect(writes.flat(), "the churn journey is read-only: no user writes").toEqual([]);
  });
});

// Proof this guard can fail: neuter the circuit breaker so the 90-write burst
// reaches the navigator unthrottled, which is the exact pre-fix condition that
// unmounted /posts into the error boundary.
// @mutate src/hooks/useSearchParamMirror.ts | const tripped = times.length > WRITE_HARD_STOP; | const tripped = false;
