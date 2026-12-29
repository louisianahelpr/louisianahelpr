import type { APIRequestContext, Browser, BrowserContext, CDPSession, Locator, Page, Route } from "@playwright/test";
import {
  test,
  expect,
  assertHealthy,
  getSession,
  newUserContext,
  rest,
  sessionsAvailable,
  skipUncovered,
  E2E_TITLE_MARKER,
  SUPABASE_URL,
  type Session,
} from "../journeys/fixtures";
import { fillJobDetails, fillLogistics, slotAhead, ZONE } from "../journeys/postJobForm";
import { ensureFundedOpenJob } from "../prod-audit/fundedOpenJob";
import { COLD_LOAD_BUDGET_MS, HANG_MS, NETWORK_3G, PROGRESS_GRACE_MS, stepTitle } from "./steps";
import { FORM_PASSWORD, answerPasswordGrantWithMintedSession, mintedSignInAvailable } from "../helpers/mintedPasswordGrant";
import { searchFeed } from "../feedSearch";
import { STRIPE_EMBEDDED_FORM_FRAME, stripeFormDrawnIn } from "../stripeCheckoutForm.mjs";

/**
 * Q68 — SLOW AND PATCHY NETWORKS (rural Louisiana).
 *
 * The core journey steps (steps.ts), each run twice against this commit's
 * local build and the REAL backend with the shared E2E accounts:
 *
 *   · 3g    Chrome's DevTools "3G" throttle on the page (CDP). Every wait
 *           longer than PROGRESS_GRACE_MS must show progress by then, and
 *           nothing may sit silent for HANG_MS.
 *   · drop  the connection drops mid-action, two ways:
 *             offline  the device is offline when the user presses: the app
 *                      must SAY it is offline, and nothing is written;
 *             lost     the request reaches the server and is processed, and
 *                      the RESPONSE is lost on the wire. The user sees an
 *                      error, presses again, and the server must hold the
 *                      write EXACTLY ONCE (the idempotency check).
 *
 * Chromium only (CDP throttling); nightly in .github/workflows/slow-network.yml,
 * 1 worker. Rows carry E2E_TITLE_MARKER and are swept by
 * scripts/e2e/prod-lifecycle-sweeper.mjs before and after the run.
 * Guard: src/test/slowNetworkCoversEverySteps.test.ts.
 *
 * @mutate-exempt Runs only against prod with PLAYWRIGHT_POSTER/HELPER_EMAIL+_PASSWORD (GitHub secrets) and drives shared accounts, funds via Stripe test mode and posts rows; a mutation run is many such runs. Its STRUCTURE is guarded by src/test/slowNetworkCoversEverySteps.test.ts (5 @mutate lines, all red 2026-09-23: a step or mode dropped, the exactly-once check removed, a throttle removed, a fake route, the 1-worker wiring). GAP, stated plainly: written 2026-09-23 in a session with no prod access, so it has not yet been SEEN failing live; by code read post/pay-start/message drop were expected red (docs/OPEN.md Q267, Q268), fixed by cloud/q267-q270-retries (client keys + migration 20260923181707), which the first nightly run after it lands will confirm or refute.
 */

// Q1421: this spec types a real password into the login form, and a trace
// copies the auth request body verbatim into a PUBLIC CI artifact. No trace.
test.use({ trace: "off" });

const RUN = Date.now().toString(36).slice(-6);

// ─── network control ──────────────────────────────────────────────────────────

async function throttle3g(ctx: BrowserContext, page: Page): Promise<CDPSession> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { ...NETWORK_3G });
  test.info().annotations.push({ type: "network", description: `3G: ${JSON.stringify(NETWORK_3G)}` });
  return cdp;
}

/**
 * The next request matching `match` reaches the server (route.fetch), and
 * its RESPONSE is then dropped as a disconnect: the server did the write, the
 * client never hears. Once only; later requests pass through.
 */
async function loseNextResponse(page: Page, urlGlob: string, method = "POST") {
  let done = false;
  const fired = { at: 0, status: 0 };
  await page.route(urlGlob, async (route: Route) => {
    if (done || route.request().method() !== method) return route.continue().catch(() => {});
    done = true;
    const resp = await route.fetch().catch(() => null);
    fired.at = Date.now();
    fired.status = resp?.status() ?? 0;
    test.info().annotations.push({
      type: "network-drop",
      description: `response LOST after the server answered ${fired.status}: ${route.request().url().slice(0, 140)}`,
    });
    await route.abort("internetdisconnected");
  });
  return fired;
}

/**
 * Tap away the error toasts, as a person reads and closes them. They are bottom-anchored (toastPlacement.test.tsx) and
 * sit over the in-flow button once it is scrolled to the bottom edge; the harness's click retries keep the pointer over
 * a toast, which pauses Sonner's timer, so unread they never leave (slow-network 44194371146 on Post, 51749233192 on Pay).
 */
async function closeErrorToasts(page: Page) {
  const closeToast = page.getByRole("button", { name: "Close toast" });
  // A toast may leave by itself while its X is being tapped (51001544987: "element was detached from the DOM", then no
  // toast left). That is the state wanted, so a failed tap only counts when a toast is still there to tap.
  for (let i = 0; i < 5 && (await closeToast.count()) > 0; i++) {
    await closeToast.first().click({ timeout: 5_000 }).catch(async (e: unknown) => {
      if ((await closeToast.count()) > 0) throw e;
    });
  }
  await expect(page.locator("[data-sonner-toast][data-type=error]"), "the error toasts close when their X is tapped").toHaveCount(0, { timeout: 10_000 });
}

/** The page's own Log in button. The HTML draws an inert copy of /login (data-lh-shell) until the app takes over: 52466566408 met both. */
const loginButton = (page: Page) => page.locator('button[type="submit"]:not([data-lh-shell] *)');

/**
 * The payment form is really there: Stripe's own page, or (JOB-109, 2026-12-24: a member the embedded_checkout switch
 * covers, which the test accounts are) Stripe's form drawn inside the "Pay securely" sheet: a card field, the Card
 * choice that opens one, or Pay (stripeFormDrawnIn). An open sheet with none of them does
 * not count: on a slow phone that is exactly the hang this looks for.
 */
async function paymentFormShown(page: Page): Promise<boolean> {
  if (new URL(page.url()).hostname === "checkout.stripe.com") return true;
  const sheet = page.frameLocator("[data-embedded-checkout] iframe").first();
  for (const form of [sheet, sheet.frameLocator(STRIPE_EMBEDDED_FORM_FRAME).first()]) if (await stripeFormDrawnIn(form)) return true;
  return false;
}

// ─── progress ─────────────────────────────────────────────────────────────────

/** What on screen says "working on it", or null. Runs in the page. */
function progressOnScreen(): string | null {
  const vis = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0";
  };
  const indicator = [
    ...document.querySelectorAll(
      '[aria-busy="true"], [role="progressbar"], .animate-spin, .animate-pulse, [data-loading="true"], [data-skeleton], .skeleton',
    ),
  ].find(vis);
  if (indicator) return `indicator:${indicator.getAttribute("role") || indicator.className.toString().slice(0, 40)}`;
  const busy = [...document.querySelectorAll("button")].find(
    (b) => vis(b) && (b.disabled || b.getAttribute("aria-disabled") === "true") && /…|\.\.\./.test(b.textContent || ""),
  );
  if (busy) return `busy-button:${(busy.textContent || "").trim().slice(0, 40)}`;
  const text = document.body?.innerText || "";
  const m = /\b(Loading|Sending|Posting|Processing|Applying|Logging In|Uploading|Starting checkout|Taking you to secure checkout)[^\n]{0,24}(…|\.\.\.)/i.exec(text);
  return m ? `busy-text:${m[0].slice(0, 40)}` : null;
}

/**
 * Start an action and wait for its outcome, sampling the screen every 150ms.
 * A wait longer than PROGRESS_GRACE_MS must have shown progress by then; no
 * wait may exceed HANG_MS. Every wait is annotated with its numbers.
 */
async function waitShowsProgress(page: Page, label: string, start: () => Promise<unknown>, done: () => Promise<boolean>, opts: { coldLoad?: boolean } = {}) {
  const t0 = Date.now();
  const kicked = start().catch((e: unknown) => e);
  let firstProgress: { ms: number; what: string } | null = null;
  let doneMs = -1;
  while (Date.now() - t0 < HANG_MS) {
    if (await done().catch(() => false)) {
      doneMs = Date.now() - t0;
      break;
    }
    if (!firstProgress) {
      const what = await page.evaluate(progressOnScreen).catch(() => null);
      if (what) {
        firstProgress = { ms: Date.now() - t0, what };
        // What the user saw, not just that a selector matched (LOOK AT IT).
        // Written to the output dir too: a buffer attachment reaches only the
        // HTML report, and the uploaded artifact is test-results (run 35940421547
        // detected Apply progress but shipped no picture of it).
        const shot = await page
          .screenshot({ path: test.info().outputPath(`progress-${label.replace(/[^A-Za-z0-9]+/g, "-")}.png`) })
          .catch(() => null);
        if (shot) await test.info().attach(`progress-${label}`, { body: shot, contentType: "image/png" });
      }
    }
    await page.waitForTimeout(150);
  }
  await kicked;
  const line = `${label}: done=${doneMs < 0 ? `NO (>${HANG_MS}ms)` : `${doneMs}ms`} progress=${firstProgress ? `${firstProgress.ms}ms ${firstProgress.what}` : "never"}`;
  test.info().annotations.push({ type: "wait", description: line });
  console.log(`[wait] ${line}`);
  expect(doneMs, `${label}: hung silently — no outcome within ${HANG_MS}ms on 3G (${line})`).toBeGreaterThanOrEqual(0);
  if (opts.coldLoad) {
    expect(doneMs, `${label}: cold load took over ${COLD_LOAD_BUDGET_MS}ms on 3G (${line})`).toBeLessThanOrEqual(COLD_LOAD_BUDGET_MS);
  } else if (doneMs > PROGRESS_GRACE_MS) {
    expect(
      firstProgress && firstProgress.ms <= PROGRESS_GRACE_MS + 300,
      `${label}: waited ${doneMs}ms on 3G with no progress shown in the first ${PROGRESS_GRACE_MS}ms (${line})`,
    ).toBe(true);
  }
}

const visible = (l: Locator) => () => l.first().isVisible();
const OFFLINE_COPY = /offline|no connection|connection trouble|check your (signal|connection)|network/i;

async function expectOfflineSaid(page: Page, where: string) {
  await expect(page.getByText(OFFLINE_COPY).first(), `${where}: the app never said it was offline`).toBeVisible({ timeout: 15_000 });
}

async function count(api: APIRequestContext, s: Session, pathAndQuery: string): Promise<number> {
  const r = await api.get(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, { headers: rest(s) });
  expect(r.ok(), `count ${pathAndQuery}: ${r.status()} ${await r.text()}`).toBe(true);
  return ((await r.json()) as unknown[]).length;
}

/** The idempotency assertion: after a lost response and a retry, the server holds the write once. */
async function expectExactlyOnce(api: APIRequestContext, s: Session, pathAndQuery: string, what: string) {
  await expect
    .poll(() => count(api, s, pathAndQuery), { timeout: 30_000, message: `${what}: never written at all` })
    .toBeGreaterThan(0);
  const n = await count(api, s, pathAndQuery);
  test.info().annotations.push({ type: "idempotency", description: `${what}: ${n} row(s) after lost response + retry` });
  expect(n, `${what}: a retry after a lost response wrote it ${n} times`).toBe(1);
}

// ─── fixtures ─────────────────────────────────────────────────────────────────

const avail = sessionsAvailable();
test.skip(!avail.ok, avail.why);

// NOT serial: every step stands alone, so one red step (a finding) never hides the next.

async function posterPage(browser: Browser, request: APIRequestContext) {
  const poster = await getSession(request, "poster");
  // Louisiana time: its post leg picks a CT day, and pickCalendarDay refuses a
  // context on another zone (e2e/calendarPicker.ts).
  const ctx = await newUserContext(browser, poster, { timezoneId: ZONE });
  const page = await ctx.newPage();
  return { poster, ctx, page };
}

function jobTitle(tag: string) {
  // Title max is 32 characters: marker (19) + " N" + tag + run id.
  return `${E2E_TITLE_MARKER} N${tag}${RUN}`.slice(0, 32);
}

function removeJobsTitled(api: APIRequestContext, poster: Session, title: string) {
  return async () => {
    const r = await api.delete(
      `${SUPABASE_URL}/rest/v1/jobs?customer_id=eq.${poster.user.id}&title=eq.${encodeURIComponent(title)}&payment_status=eq.unpaid&select=id`,
      { headers: rest(poster, { Prefer: "return=representation" }) },
    );
    if (!r.ok()) throw new Error(`delete ${title}: ${r.status()} ${await r.text()}`);
  };
}

/** Post a job form up to the checkout step, on whatever network the page has. */
async function fillToCheckout(page: Page, title: string, allowReport: (m: RegExp, why: string) => void) {
  await page.goto("/post-job");
  await expect(page.getByRole("heading", { name: "What do you need done?" })).toBeVisible({ timeout: 60_000 });
  await fillJobDetails(page, title);
  // Three days out: no day-of ladder here, and never "today" at any hour.
  const review = await fillLogistics(page, slotAhead(3 * 24 * 60), allowReport);
  await review.click();
  // F304 (owner 2026-11-11): a plain job's review card is "You pay $N" (data-plain-you-pay) with no
  // "Payment breakdown" heading; only a job with lines to break down keeps the heading. Either is the review step.
  await expect(page.getByText(/Payment breakdown/i).or(page.locator("[data-plain-you-pay]")).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("checkbox", { name: /checked the details above/i }).click();
  return page.getByRole("button", { name: /Continue to secure checkout|Post job/i });
}

// ─── sign-in ──────────────────────────────────────────────────────────────────

/**
 * The poster's address. The form is driven for real; its password grant is
 * answered with a session minted for this account (Q1420: Supabase Auth
 * CAPTCHA refuses a CI build's grant), so no password is read or typed.
 */
function posterCreds() {
  const email = process.env.PLAYWRIGHT_POSTER_EMAIL;
  if (!mintedSignInAvailable(email)) {
    skipUncovered("Slow-network sign-in not run", "PLAYWRIGHT_POSTER_EMAIL or the service-role key is not set: the sign-in grant cannot be answered with a minted session.");
  }
  return { email: email!, password: FORM_PASSWORD };
}

test(stepTitle("sign-in", "3g"), async ({ browser, journey }) => {
  const creds = posterCreds();
  const ctx = await newUserContext(browser, null);
  const page = journey.track("guest", await ctx.newPage());
  await throttle3g(ctx, page);
  // ~2.5 s: a 3G round trip for the grant (a routed answer skips the throttle).
  await answerPasswordGrantWithMintedSession(page, creds.email, { delayMs: 2_500 });
  await waitShowsProgress(page, "cold load /login", () => page.goto("/login", { waitUntil: "commit" }), visible(page.locator("#email")), { coldLoad: true });
  await page.locator("#email").fill(creds.email);
  await page.locator("#password").fill(creds.password);
  await waitShowsProgress(page, "Log in", () => loginButton(page).click(), async () => /\/(home|complete-profile)/.test(page.url()));
  await assertHealthy(page, "signed in on 3G", { settleMs: 60_000 });
  await journey.milestone(page, "signin-3g");
  await ctx.close();
});

test(stepTitle("sign-in", "drop"), async ({ browser, journey }) => {
  const creds = posterCreds();
  let ctx = await newUserContext(browser, null);
  let page = journey.track("guest", await ctx.newPage());
  await answerPasswordGrantWithMintedSession(page, creds.email);
  await page.goto("/login");
  await page.locator("#email").fill(creds.email);
  await page.locator("#password").fill(creds.password);

  await test.step("offline when pressing Log in: says so", async () => {
    await ctx.setOffline(true);
    await loginButton(page).click();
    await expectOfflineSaid(page, "Log in while offline");
    await ctx.setOffline(false);
  });
  await test.step("response lost after the server signed in: a retry still lands signed in", async () => {
    journey.allowReport(/sign.?in|auth|fetch|network|load failed/i, "deliberate: the sign-in response is dropped on the wire");
    // Fresh signed-out context: the offline press can still sign in (run
    // 35935392919's trace: the password grant answered 200 while the context
    // was set offline, and /home followed a moment after the URL check).
    await ctx.close();
    ctx = await newUserContext(browser, null);
    page = journey.track("guest", await ctx.newPage());
    // The server signs in (a session is minted) and that answer is lost on the
    // wire; the next press is answered.
    await answerPasswordGrantWithMintedSession(page, creds.email, { dropFirst: true });
    await page.goto("/login");
    await page.locator("#email").fill(creds.email);
    await page.locator("#password").fill(creds.password);
    await loginButton(page).click();
    await expect(page.getByText(OFFLINE_COPY).first(), "a lost sign-in response left no message").toBeVisible({ timeout: 30_000 });
    await expect(loginButton(page)).toBeEnabled({ timeout: 30_000 });
    await loginButton(page).click();
    await page.waitForURL(/\/(home|complete-profile)/, { timeout: 60_000 });
    await assertHealthy(page, "signed in after a lost response");
  });
  await ctx.close();
});

// ─── browse ───────────────────────────────────────────────────────────────────

/**
 * The list answered: a job card (its title is an h2, JobQuietRow), or the empty state's own words. Never "any h2" alone:
 * with no open jobs the only h2 was the lazy "How it works" under the empty state, so the wait ran on after the answer
 * was already on screen (51001544987, 2026-12-22: "job cards: waited 1695ms ... progress=never"), and today's empty
 * page has no h2 at all.
 */
const jobsAnswered = (page: Page) =>
  page.getByRole("heading", { level: 2 }).or(page.getByText("No open jobs right now.", { exact: true })).first();

test(stepTitle("browse", "3g"), async ({ browser, journey }) => {
  const ctx = await newUserContext(browser, null);
  const page = journey.track("guest", await ctx.newPage());
  await throttle3g(ctx, page);
  const heading = page.getByRole("heading", { name: "Jobs", exact: true, level: 1 });
  await waitShowsProgress(page, "cold load /browse", () => page.goto("/browse", { waitUntil: "commit" }), visible(heading), { coldLoad: true });
  await waitShowsProgress(page, "job cards", async () => {}, visible(jobsAnswered(page)));
  await assertHealthy(page, "browse on 3G", { settleMs: 60_000 });
  await journey.milestone(page, "browse-3g");
  await ctx.close();
});

test(stepTitle("browse", "drop"), async ({ browser, journey }) => {
  const ctx = await newUserContext(browser, null);
  const page = journey.track("guest", await ctx.newPage());
  await page.goto("/browse");
  await expect(jobsAnswered(page)).toBeVisible({ timeout: 45_000 });
  await ctx.setOffline(true);
  await expectOfflineSaid(page, "Browse after the connection dropped");
  await journey.milestone(page, "browse-offline");
  await ctx.setOffline(false);
  await expect(page.getByText(OFFLINE_COPY).first(), "the offline notice stayed after the connection came back").toBeHidden({ timeout: 30_000 });
  await page.reload();
  await expect(jobsAnswered(page), "Browse did not recover once back online").toBeVisible({ timeout: 45_000 });
  await assertHealthy(page, "browse recovered");
  await ctx.close();

  // Q332: COLD, nothing cached. The connection drops before the job list has
  // landed. Measured before the fix: skeletons to +23.5 s, then "Nothing
  // today, neighbor." (a false empty state) under "Showing the last data we
  // have". The screen must say it is offline, with no skeleton left waiting.
  await test.step("cold, nothing cached: offline before the list lands", async () => {
    const cold = await newUserContext(browser, null);
    await cold.route(/\/rest\/v1\/open_jobs_browse\?select=id%2Ctitle/, async (r) => {
      await new Promise((z) => setTimeout(z, 4_000));
      await r.continue().catch(() => {});
    });
    const p = journey.track("guest", await cold.newPage());
    await p.goto("/browse", { waitUntil: "domcontentloaded" });
    await expect(p.getByRole("heading", { name: "Jobs", exact: true, level: 1 })).toBeVisible({ timeout: 45_000 });
    await cold.setOffline(true);
    await expect(p.getByText(/Open jobs will load here as soon as you.re back online/), "cold offline /browse: no offline state").toBeVisible({ timeout: 10_000 });
    await p.waitForTimeout(5_000);
    expect(await p.locator('[aria-busy="true"]').count(), "cold offline /browse: a skeleton is still waiting for nothing").toBe(0);
    await expect(p.getByText(/No open jobs right now/), "cold offline /browse: claimed there are no jobs").toHaveCount(0);
    await journey.milestone(p, "browse-offline-cold");
    await cold.setOffline(false);
    await expect(jobsAnswered(p), "cold /browse did not load once back online").toBeVisible({ timeout: 45_000 });
    await cold.close();
  });
});

// ─── post ─────────────────────────────────────────────────────────────────────

test(stepTitle("post", "3g"), async ({ browser, request, journey }) => {
  test.setTimeout(15 * 60_000);
  const { poster, ctx, page } = await posterPage(browser, request);
  journey.track("poster", page);
  const title = jobTitle("p");
  journey.cleanup("remove the 3G post", removeJobsTitled(request, poster, title));
  await throttle3g(ctx, page);
  const submit = await fillToCheckout(page, title, journey.allowReport);
  const q = `jobs?customer_id=eq.${poster.user.id}&title=eq.${encodeURIComponent(title)}&select=id`;
  // Done = the job row exists; the payment hand-off after it is pay-start's.
  await waitShowsProgress(page, "Continue to payment (job insert)", () => submit.click(), async () => (await count(request, poster, q)) > 0);
  await journey.milestone(page, "post-3g-submitted");
  await ctx.close();
});

test(stepTitle("post", "drop"), async ({ browser, request, journey }) => {
  test.setTimeout(10 * 60_000);
  const { poster, ctx, page } = await posterPage(browser, request);
  journey.track("poster", page);
  const title = jobTitle("q");
  journey.cleanup("remove the dropped posts", removeJobsTitled(request, poster, title));
  const q = `jobs?customer_id=eq.${poster.user.id}&title=eq.${encodeURIComponent(title)}&select=id`;
  const submit = await fillToCheckout(page, title, journey.allowReport);

  await test.step("offline when pressing: says so, writes nothing", async () => {
    await ctx.setOffline(true);
    await submit.click();
    await expectOfflineSaid(page, "Post while offline");
    await ctx.setOffline(false);
    expect(await count(request, poster, q), "a job was written while the device was offline").toBe(0);
  });
  await test.step("insert response lost, user presses again: exactly one job", async () => {
    journey.allowReport(/job|post|fetch|network|failed/i, "deliberate: the job insert response is dropped on the wire");
    await loseNextResponse(page, `${SUPABASE_URL}/rest/v1/jobs**`);
    await closeErrorToasts(page); // the offline press's own message, still over the button
    await submit.click();
    await expect(submit, "the post button never came back after a lost response (hang)").toBeEnabled({ timeout: 60_000 });
    // Q270: the lost response is a rejected fetch while navigator.onLine is
    // true, so requireOnline() never sees it. It must read as connection
    // trouble, never the browser's raw text.
    await expect(page.getByText(/Connection trouble/i).first(), "Q270: a dropped post showed no connection copy").toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Failed to fetch|Load failed|NetworkError|TypeError/i), "Q270: raw fetch error shown to the user").toHaveCount(0);
    await closeErrorToasts(page);
    await submit.click();
    await expectExactlyOnce(request, poster, q, "jobs row");
  });
  await ctx.close();
});

// ─── apply ────────────────────────────────────────────────────────────────────

async function helperOnFixture(browser: Browser, request: APIRequestContext) {
  const poster = await getSession(request, "poster");
  const helper = await getSession(request, "helper");
  const { job, log } = await ensureFundedOpenJob(request, browser, poster, helper);
  test.info().annotations.push({ type: "fixture", description: log.join(" · ") });
  return { poster, helper, job };
}

async function openApplyDialog(page: Page, jobTitleText: string) {
  await page.goto("/jobs");
  await searchFeed(page, jobTitleText);
  const esc = jobTitleText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await page.getByRole("button", { name: new RegExp(`View .*${esc}`) }).first().click();
  const dialog = page.getByRole("dialog").first();
  const apply = dialog.getByRole("button", { name: /^(Apply now|Try again)$/ });
  await expect(apply).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole("textbox").first().fill(`Slow network ${RUN}: I can do this one.`);
  return apply;
}

function withdrawApplication(api: APIRequestContext, helper: Session, jobId: string) {
  return async () => {
    const r = await api.delete(`${SUPABASE_URL}/rest/v1/applications?job_id=eq.${jobId}&helper_id=eq.${helper.user.id}&select=id`, {
      headers: rest(helper, { Prefer: "return=representation" }),
    });
    if (!r.ok()) throw new Error(`withdraw: ${r.status()} ${await r.text()} (ensureFundedOpenJob retires an applied fixture next run)`);
  };
}

test(stepTitle("apply", "3g"), async ({ browser, request, journey }) => {
  test.setTimeout(15 * 60_000);
  const { helper, job } = await helperOnFixture(browser, request);
  journey.cleanup("withdraw the 3G application", withdrawApplication(request, helper, job.id));
  const ctx = await newUserContext(browser, helper);
  const page = journey.track("helper", await ctx.newPage());
  await throttle3g(ctx, page);
  const apply = await openApplyDialog(page, job.title);
  const q = `applications?job_id=eq.${job.id}&helper_id=eq.${helper.user.id}&select=id`;
  await waitShowsProgress(page, "Apply now", () => apply.click(), async () => (await count(request, helper, q)) > 0);
  await expect(page.getByText(/applied|application sent|you're in/i).first(), "no visible confirmation after applying on 3G").toBeVisible({ timeout: 60_000 });
  await journey.milestone(page, "apply-3g");
  await ctx.close();
});

test(stepTitle("apply", "drop"), async ({ browser, request, journey }) => {
  test.setTimeout(10 * 60_000);
  const { helper, job } = await helperOnFixture(browser, request);
  journey.cleanup("withdraw the dropped application", withdrawApplication(request, helper, job.id));
  const ctx = await newUserContext(browser, helper);
  const page = journey.track("helper", await ctx.newPage());
  let apply = await openApplyDialog(page, job.title);
  const q = `applications?job_id=eq.${job.id}&helper_id=eq.${helper.user.id}&select=id`;

  await test.step("offline when pressing: says so, writes nothing", async () => {
    await ctx.setOffline(true);
    await apply.click();
    await expectOfflineSaid(page, "Apply while offline");
    await ctx.setOffline(false);
    expect(await count(request, helper, q), "an application was written while offline").toBe(0);
  });
  await test.step("RPC response lost, user presses again: exactly one application", async () => {
    journey.allowReport(/appl|fetch|network|failed/i, "deliberate: the apply response is dropped on the wire");
    // An offline press before the app has confirmed it is offline goes out, fails, and takes the sheet down (Dashboard-
    // Dialogs: "Submitting takes the whole sheet down"); pressing again then means opening the job again. When the app
    // already knew, the sheet stays up and is pressed where it is.
    const sheetGone = await apply.waitFor({ state: "hidden", timeout: 3_000 }).then(() => true, () => false);
    if (sheetGone) apply = await openApplyDialog(page, job.title);
    const lost = await loseNextResponse(page, `${SUPABASE_URL}/rest/v1/rpc/apply_to_job**`);
    await apply.click();
    // The offline step's own "Couldn't send" toast (and its Retry) may still be
    // up: pressing that one raced a second apply against the in-flight first
    // (run 35935392919). Wait for THIS attempt's response to be lost, then take
    // the newest Retry.
    await expect.poll(() => lost.at, { timeout: 60_000, message: "the apply request never reached the server" }).toBeGreaterThan(0);
    // The dialog closes on press (optimistic apply); a failure on the wire
    // answers with a "Couldn’t send your application through" toast whose
    // Retry is the user's way back (seen in run 35931277278's trace).
    const retry = page.getByRole("button", { name: /^Retry$/ }).last();
    await expect(retry, "a lost apply response left no Retry (hang or silent)").toBeVisible({ timeout: 60_000 });
    await retry.click();
    await expectExactlyOnce(request, helper, q, "applications row");
    // Q269: the retry of an apply that DID land is told it worked, not
    // "already applied" straight after being told it failed.
    await expect(page.getByText(/Application sent/i).first(), "the retry of an apply that landed was not confirmed").toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/already applied/i), "retry after a lost apply response said 'already applied' after saying it failed").toHaveCount(0);
  });
  await ctx.close();
});

// ─── message ──────────────────────────────────────────────────────────────────

/** Poster ↔ applicant thread on the funded fixture (is_party_to_job admits an applicant). */
async function posterThread(browser: Browser, request: APIRequestContext) {
  const { poster, helper, job } = await helperOnFixture(browser, request);
  const has = await count(request, helper, `applications?job_id=eq.${job.id}&helper_id=eq.${helper.user.id}&select=id`);
  if (!has) {
    // Harness set-up, not the step under test: the thread needs an applicant.
    const r = await request.post(`${SUPABASE_URL}/rest/v1/rpc/apply_to_job`, {
      headers: rest(helper),
      data: { p_job_id: job.id, p_message: `Slow network ${RUN}` },
    });
    if (!r.ok()) skipUncovered("Slow-network message thread", `could not make helper-e2e an applicant on ${job.id}: ${r.status()} ${await r.text()}`);
  }
  const ctx = await newUserContext(browser, poster, { timezoneId: ZONE });
  const page = await ctx.newPage();
  await page.goto(`/messages?jobId=${job.id}&userId=${helper.user.id}`);
  const box = page.getByRole("textbox", { name: "Type a message" });
  await expect(box, "the poster ↔ applicant thread did not open").toBeVisible({ timeout: 60_000 });
  // On a phone the return key adds a line and only Send sends (ComposerField, FTU-0459).
  const send = page.getByRole("button", { name: "Send message", exact: true });
  return { poster, helper, job, ctx, page, box, send };
}

test(stepTitle("message", "3g"), async ({ browser, request, journey }) => {
  test.setTimeout(15 * 60_000);
  const t = await posterThread(browser, request);
  journey.cleanup("withdraw the thread's application", withdrawApplication(request, t.helper, t.job.id));
  journey.track("poster", t.page);
  await throttle3g(t.ctx, t.page);
  const text = `3G hello ${RUN}`;
  await t.box.fill(text);
  const q = `messages?job_id=eq.${t.job.id}&sender_id=eq.${t.poster.user.id}&content=eq.${encodeURIComponent(text)}&select=id`;
  await waitShowsProgress(t.page, "Send message", () => t.send.click(), async () => (await count(request, t.poster, q)) > 0);
  await expect(t.page.getByText(text).first()).toBeVisible();
  await journey.milestone(t.page, "message-3g");
  await t.ctx.close();
});

test(stepTitle("message", "drop"), async ({ browser, request, journey }) => {
  test.setTimeout(10 * 60_000);
  const t = await posterThread(browser, request);
  journey.cleanup("withdraw the thread's application", withdrawApplication(request, t.helper, t.job.id));
  journey.track("poster", t.page);
  const text = `Dropped hello ${RUN}`;
  const q = `messages?job_id=eq.${t.job.id}&sender_id=eq.${t.poster.user.id}&content=eq.${encodeURIComponent(text)}&select=id`;

  await test.step("offline when sending: says so, writes nothing", async () => {
    await t.ctx.setOffline(true);
    await t.box.fill(text);
    await t.send.click();
    await expectOfflineSaid(t.page, "Send while offline");
    await t.ctx.setOffline(false);
    expect(await count(request, t.poster, q), "a message was written while offline").toBe(0);
  });
  await test.step("insert response lost, user taps Retry: exactly one message", async () => {
    journey.allowReport(/message|fetch|network|failed/i, "deliberate: the message insert response is dropped on the wire");
    const lost = await loseNextResponse(t.page, `${SUPABASE_URL}/rest/v1/messages**`);
    const retry = t.page.getByRole("button", { name: /Retry sending|tap to (retry|try again)/i }).first();
    // The offline press either left the words in the box or took them as a "Not sent" message. Typing them again beside
    // that message is a SECOND message, and both then landed, each once (52471932841: two rows, two send keys).
    if (await t.box.inputValue()) await t.send.click();
    else await retry.click();
    await expect.poll(() => lost.at, { message: "the send never reached the server", timeout: 60_000 }).toBeGreaterThan(0);
    await expect(retry, "a lost send left no retry affordance (silent)").toBeVisible({ timeout: 60_000 });
    await retry.click();
    await expectExactlyOnce(request, t.poster, q, "messages row");
  });
  await t.ctx.close();
});

// ─── pay start ────────────────────────────────────────────────────────────────

test(stepTitle("pay-start", "3g"), async ({ browser, request, journey }) => {
  test.setTimeout(15 * 60_000);
  const { poster, ctx, page } = await posterPage(browser, request);
  journey.track("poster", page);
  const title = jobTitle("s");
  journey.cleanup("remove the 3G pay-start job", removeJobsTitled(request, poster, title));
  const submit = await fillToCheckout(page, title, journey.allowReport);
  await throttle3g(ctx, page);
  // Stops at Stripe's door: pay START, nothing is charged.
  await waitShowsProgress(page, "Continue to payment → Stripe Checkout", () => submit.click(), () => paymentFormShown(page));
  await ctx.close();
});

test(stepTitle("pay-start", "drop"), async ({ browser, request, journey }) => {
  test.setTimeout(10 * 60_000);
  const { poster, ctx, page } = await posterPage(browser, request);
  journey.track("poster", page);
  const title = jobTitle("t");
  journey.cleanup("remove the dropped pay-start jobs", removeJobsTitled(request, poster, title));
  const submit = await fillToCheckout(page, title, journey.allowReport);
  const q = `jobs?customer_id=eq.${poster.user.id}&title=eq.${encodeURIComponent(title)}&select=id`;

  await test.step("offline when pressing: says so, starts nothing", async () => {
    await ctx.setOffline(true);
    await submit.click();
    await expectOfflineSaid(page, "Pay while offline");
    await ctx.setOffline(false);
    expect(await count(request, poster, q), "a job was written while offline").toBe(0);
  });

  journey.allowReport(/payment|checkout|fetch|network|failed|orphan/i, "deliberate: the create-payment response is dropped on the wire");
  const firstInsert = page.waitForResponse((r) => r.url().startsWith(`${SUPABASE_URL}/rest/v1/jobs`) && r.request().method() === "POST", { timeout: 60_000 });
  await loseNextResponse(page, `${SUPABASE_URL}/functions/v1/create-payment**`);
  await closeErrorToasts(page);
  await submit.click();
  const firstJobId = ((await (await firstInsert).json().catch(() => ({}))) as { id?: string }).id;
  // A payment failure clears the "I've checked the details above" consent on purpose
  // (useJobSubmit), so the person ticks it again before retrying, as they must.
  const consent = page.getByRole("checkbox", { name: /checked the details above/i });
  await expect(consent, "the checkout step never came back after a lost create-payment response (hang)").toBeVisible({ timeout: 60_000 });
  // Read the box only once the attempt has settled: it is still ticked while
  // "Processing…" shows and is cleared ~2s later (run 35931277278 read it
  // ticked, skipped the tick, and then waited on a button that never re-armed).
  await expect(page.getByRole("button", { name: /Processing/i }), "the pay attempt never settled after a lost create-payment response (hang)").toHaveCount(0, { timeout: 60_000 });
  // Wait for the app to clear it, never read it once: a tick read just before the clear left the next press asking for the
  // tick, and no second payment start ever reached the server (52471932841, production logs 07:34 to 07:36Z).
  await expect(consent, "a failed payment start never cleared the consent").not.toBeChecked({ timeout: 60_000 });
  await consent.click();
  await expect(consent).toBeChecked();
  await expect(submit, "the pay button never came back after a lost create-payment response (hang)").toBeEnabled({ timeout: 60_000 });
  await closeErrorToasts(page);
  const secondStart = page.waitForRequest((r) => r.url().includes("/functions/v1/create-payment") && r.method() === "POST", { timeout: 60_000 });
  await submit.click();
  await secondStart;
  await expect.poll(() => paymentFormShown(page), { message: "the retry never reached Stripe's payment form", timeout: 120_000 }).toBe(true);
  // Idempotency: the retry must pay for the SAME job, not post a second one
  // whose first Checkout Session stays live for a job the client deleted.
  await expectExactlyOnce(request, poster, q, "jobs row behind the Checkout Session");
  const rows = (await (await request.get(`${SUPABASE_URL}/rest/v1/${q}`, { headers: rest(poster) })).json()) as Array<{ id: string }>;
  expect(rows[0]?.id, "the retry paid for a NEW job, not the one the first press created").toBe(firstJobId);
  await ctx.close();
});
