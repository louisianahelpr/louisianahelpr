import type { APIRequestContext, Page } from "@playwright/test";

import { ANON, SUPABASE_URL, announceUncovered, test, expect, assertHealthy, getSession, newUserContext, sessionsAvailable } from "./fixtures";
import { filteredOut, rotationFor, scenarioTitle } from "./scenarios";
import { clickOrSayWhatMoves } from "./clickDiagnostics";
import { HELPER_E2E_ID, POSTER_E2E_ID } from "./throwaway";
import { ensureBrowseFixture } from "../../scripts/e2e/browseFixture.mjs";
import { EMPTY_MARKETPLACE_ALLOWED_BEFORE_LAUNCH } from "../prelaunch";
import { searchFeed } from "../feedSearch";
import { JOB_CATEGORY_GROUPS } from "../../src/lib/jobCategoryGroups";

/**
 * Journey 1 — discovery.
 *
 * GUEST (web): the list, a job, and the sign-in prompt. The web guest title bar
 * deliberately has NO search / filter / sort / map (owner's call, recorded at
 * DashboardGuest.tsx "no route to the map at all"), so this journey asserts
 * that absence rather than pretending to drive it, and drives search, filter,
 * sort and map as a SIGNED-IN visitor, where they live.
 */

const rotation = rotationFor(0);

/**
 * THE FUNDED FLOOR — read from the view BEFORE the UI is blamed for an empty feed.
 *
 * This journey used to fail "guest Browse listed no jobs" and leave the reader
 * to work out why. It cost a full investigation to learn the answer was not the
 * app at all: prod had 115 `open` jobs and every one of them sat at
 * payment_status='abandoned', while `open_jobs_browse` admits a row only at
 * payment_status IN ('escrow','payout_pending','released') (read live with
 * pg_get_viewdef). The view was right, the app was right, and a logged-out
 * visitor really did see an empty marketplace.
 *
 * So the count is taken from the same view the feed reads, as anon, first:
 *   floor = 0  → prod itself is dark. Failed here, in one line, naming the
 *                cause, instead of 45s later as a mystery UI red. The uptime
 *                probe calls this DOWN too (scripts/uptime-check.mjs).
 *   floor > 0  → any empty feed after this is the CLIENT dropping rows the
 *                database served, which is a completely different bug.
 *
 * This journey still does not OWN a fixture of its own, because a poster token
 * cannot create one: `enforce_poster_jobs_money_lock` (verified live) refuses
 * any payment_status write where auth.uid() = jobs.customer_id, so reaching
 * 'escrow' needs the Stripe-sandbox checkout leg. See the report in
 * docs/OPEN.md — until that lands, this is the honest diagnosis, not a guarantee.
 */
async function fundedFloor(api: APIRequestContext): Promise<number> {
  const res = await api.get(`${SUPABASE_URL}/rest/v1/open_jobs_browse?select=id`, {
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, Prefer: "count=exact", Range: "0-0" },
  });
  expect(res.ok(), `open_jobs_browse is not readable as a guest (HTTP ${res.status()}) — the marketplace cannot render for anyone logged out`).toBeTruthy();
  const total = Number((res.headers()["content-range"] ?? "").split("/")[1]);
  expect(Number.isFinite(total), "open_jobs_browse returned no exact count").toBeTruthy();
  return total;
}

const guestTitle = scenarioTitle({ journey: "browse", persona: "new", state: "approved", rotation, outcome: "smooth" });
/**
 * Leave the filter sheet closed, whether or not the app closed it itself.
 *
 * Picking a Feed view CLOSES the sheet on its own — verified live on prod
 * (local preview, WebKit, 2026-09-15: the dialog was gone within 100ms of the
 * "Map" tap). The old line read `if (await d.isVisible()) await
 * d.getByRole(close).click()`, which is a race with exactly that: the read can
 * land in the last visible frame, and the click then waits 20s for a button
 * that detached ("element was detached from the DOM, retrying" — e2e-journeys
 * 34927100318, both engines). Waiting for "hidden" first makes a sheet that
 * closes itself the fast path, and still fails if a sheet refuses to close.
 */
async function closeFilterSheet(page: Page) {
  const sheet = page.getByRole("dialog");
  if (await sheet.isHidden().catch(() => true)) return;
  const closedItself = await sheet
    .waitFor({ state: "hidden", timeout: 1_500 })
    .then(() => true)
    .catch(() => false);
  if (closedItself) return;
  await sheet.getByRole("button", { name: /close filters|show .*|done|apply/i }).first().click();
  await expect(sheet, "the filter sheet would not close").toBeHidden({ timeout: 10_000 });
}

// Shown able to fail on the guest marketplace's own identity: the spec asserts
// an <h1> reading "Jobs" (owner 11-21: "just name it jobs") is visible, because a guest who cannot see the
// page heading cannot tell the marketplace rendered at all. Retitling the
// PublicHeaderPage reds it.
// @mutate src/pages/home/DashboardGuest.tsx | title={countLabel ? `${tr("nav.jobs")} (${countLabel})` : tr("nav.jobs")} | title="Find Work"

test(guestTitle, async ({ browser, request, journey }) => {
  test.skip(filteredOut(guestTitle), "SCENARIO pins another scenario");
  const ctx = await newUserContext(browser, null, { rotation });
  const page = journey.track("guest", await ctx.newPage());

  // Ported from the mocked happy-path/customer-post-job.spec.ts (Q1035): the landing paints and its sign-up
  // action (the close's primary, owner redesign 2026-10-20: "Create your free account") reaches a working
  // /signup form. Read-only: nothing is typed or submitted.
  await test.step("guest lands on / and its sign-up action opens /signup", async () => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Helpr/i);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 45_000 });
    const signUp = page.getByRole("link", { name: /create your free account/i }).first();
    await expect(signUp, "the landing has no Create your free account link").toBeVisible({ timeout: 30_000 });
    await signUp.click();
    await page.waitForURL("**/signup", { timeout: 30_000 });
    await expect(page.locator("input").first(), "/signup rendered no form").toBeVisible({ timeout: 30_000 });
    await assertHealthy(page, "guest /signup");
  });

  let floor = 0;
  await test.step("prod is serving a funded marketplace at all", async () => {
    floor = await fundedFloor(request);
    if (floor === 0) {
      announceUncovered(
        "Guest marketplace is DARK",
        "open_jobs_browse returned 0 rows: every open job is unfunded (payment_status not in escrow/payout_pending/released), " +
          "so a logged-out visitor sees an empty marketplace. This is a PROD DATA condition, not a UI regression — do not go " +
          "looking in the browse components. Fund a job (Stripe test mode) or restore the seeded funded rows.",
      );
    }
    if (floor === 0 && EMPTY_MARKETPLACE_ALLOWED_BEFORE_LAUNCH) return;
    expect(floor, "open_jobs_browse served 0 rows — prod's guest marketplace is empty; see the note above, this journey owns no fixture of its own").toBeGreaterThan(0);
  });

  if (floor === 0 && EMPTY_MARKETPLACE_ALLOWED_BEFORE_LAUNCH) {
    // Before launch prod is empty by the owner's choice (e2e/prelaunch.ts):
    // the guest must still get the marketplace and its designed empty state,
    // never a blank page or an error.
    await test.step("guest opens Browse and sees the empty marketplace", async () => {
      await page.goto("/browse");
      await expect(page.getByRole("heading", { name: "Jobs", exact: true, level: 1 })).toBeVisible({ timeout: 45_000 });
      await expect(page.getByText("No open jobs right now.")).toBeVisible({ timeout: 45_000 });
      await assertHealthy(page, "guest /browse (empty before launch)");
      await journey.milestone(page, "guest-browse-empty");
    });
    await ctx.close();
    return;
  }

  await test.step("guest opens Browse and sees real jobs", async () => {
    await page.goto("/browse");
    await expect(page.getByRole("heading", { name: "Jobs", exact: true, level: 1 })).toBeVisible({ timeout: 45_000 });
    const cards = page.getByRole("heading", { level: 2 });
    await expect(cards.first()).toBeVisible({ timeout: 45_000 });
    expect(await cards.count(), `open_jobs_browse served ${floor} row(s) but guest Browse rendered none — the CLIENT dropped rows the database returned`).toBeGreaterThan(0);
    await assertHealthy(page, "guest /browse");
    // Owner 12-21 (quiet list): a guest gets the filter button too: "Filter" on the phone's tab row, "Filters" on the desktop title row (BrowseFiltersButton short).
    await expect(page.getByRole("button", { name: /^Filters?( \(|$)/ }).first(), "guest Browse has no Filter button").toBeVisible();
    await journey.milestone(page, "guest-browse");
  });

  await test.step("guest taps a job, sees it, and is asked to create an account, keeping the job", async () => {
    // JOBS-29 (lead 2026-10-31): a guest tap shows the job first (GuestJobPreview: title, category, parish,
    // pay after fees), then "Sign up to apply" goes to sign-up carrying the job, so the job opens after signing in.
    await page.getByRole("heading", { level: 2 }).first().click();
    const preview = page.locator("[data-guest-job-preview]");
    await expect(preview, "tapping a job as a guest did not show the job").toBeVisible({ timeout: 30_000 });
    // The preview names the pay as the card does, after fees (GuestJobPreview GUEST_PAY_LABEL, 11-11), never "Budget":
    // e2e-journeys 44101977703 (2026-11-17) still waited for "Budget" on a preview that read "You'd earn after fees".
    await expect(preview.getByText("You'd earn after fees")).toBeVisible();
    await preview.getByRole("button", { name: "Sign up to apply" }).click();
    await expect(page, "tapping a job as a guest did not prompt sign-up").toHaveURL(/\/signup\?redirect=%2Fjobs%2F[0-9a-f-]{36}/, { timeout: 30_000 });
    // Board 55 (owner 10-20): the sign-up heading is "Create your account".
    await expect(page.getByRole("heading", { name: /create (your )?account/i })).toBeVisible({ timeout: 20_000 });
    await assertHealthy(page, "guest sign-up prompt");
    await journey.milestone(page, "guest-signup-prompt");
  });

  await test.step("guest switches to Log in and the job intent survives", async () => {
    await page.getByRole("link", { name: /^log in$/i }).or(page.getByRole("button", { name: /^log in$/i })).last().click();
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
    await expect(page.getByRole("textbox", { name: /email/i }).first()).toBeVisible({ timeout: 20_000 });
    await assertHealthy(page, "guest log in");
    await journey.milestone(page, "guest-login");
  });
  await ctx.close();
});

const authedTitle = scenarioTitle({ journey: "browse", persona: "helper-only", state: "approved", rotation, outcome: "smooth" });
test(authedTitle, async ({ browser, request, journey }) => {
  test.skip(filteredOut(authedTitle), "SCENARIO pins another scenario");
  const avail = sessionsAvailable();
  test.skip(!avail.ok, avail.why);
  const emptyBeforeLaunch = EMPTY_MARKETPLACE_ALLOWED_BEFORE_LAUNCH && (await fundedFloor(request)) === 0;
  test.skip(emptyBeforeLaunch, "prod marketplace is empty before launch (owner 2026-10-01, e2e/prelaunch.ts); search/filter/sort need jobs");
  const helper = await getSession(request, "helper");
  // Q946/Q1429 (owner, 2026-10-07): the helper always has ONE Cleaning job to
  // find, whatever the public marketplace holds: the durable is_seed fixture
  // scripts/e2e/browseFixture.mjs keeps open, funded in the database only, and
  // free of a leftover application from this helper (an applied-to job leaves
  // their feed). Without it the Cleaning filter below had nothing to show
  // (e2e-journeys 37926437936 and 37996630522: zero cards on /home?cat=cleaning).
  // The ids are source constants and the key comes from the environment only:
  // the earlier wiring sent ids from the session cache file over HTTP, which
  // CodeQL flags (js/file-access-to-http #462/#463, c7b95d774).
  expect(helper.user.id, "the helper session is not helper-e2e, whose id the browse fixture is kept for").toBe(HELPER_E2E_ID);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? null;
  expect(serviceKey, "the browse fixture needs the service-role key (CI secret SUPABASE_SERVICE_ROLE_KEY, or export it locally)").toBeTruthy();
  await ensureBrowseFixture({ supabaseUrl: SUPABASE_URL, serviceKey: serviceKey!, posterId: POSTER_E2E_ID, helperId: HELPER_E2E_ID });
  const ctx = await newUserContext(browser, helper, { rotation });
  const page = journey.track("helper", await ctx.newPage());
  // The signed-in card's words are its name since 11-06 (no aria-label, WCAG 2.5.3): read its title and chip.
  const cards = page.locator('[data-feed-card][role="button"]');

  let total = 0;
  await test.step("signed-in Browse lists jobs", async () => {
    // The feed is Jobs > Browse since 2026-10-19 (Q2205); /home is the dashboard.
    await page.goto("/jobs");
    await expect(cards.first()).toBeVisible({ timeout: 60_000 });
    total = await cards.count();
    await assertHealthy(page, "/jobs browse");
    await journey.milestone(page, "helper-browse");
  });

  await test.step("search narrows the feed", async () => {
    const firstName = ((await cards.first().locator(".job-card-title").textContent()) ?? "").trim();
    expect(firstName, "the first card has no title").toBeTruthy();
    const word = firstName.split(/\s+/).find((w) => w.length >= 5) ?? firstName.split(/\s+/)[0];
    // Phone: the permanent row; desktop: the feed strip's field behind its magnifier (see e2e/feedSearch.ts).
    await searchFeed(page, "zzqxj-no-such-job");
    const box = page.locator('input[aria-label="Search jobs"]').filter({ visible: true }).first();
    await expect(cards, "a nonsense search still listed jobs").toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByText(/no jobs match|no (results|matches)/i).filter({ visible: true }).first(), "no empty-state copy for a search with no results").toBeVisible();
    await assertHealthy(page, "search with no results");
    await journey.milestone(page, "search-empty");
    await box.fill(word);
    await expect(cards.first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_000);
    await assertHealthy(page, "search with a hit");
    await expect(cards.first(), "search hit rendered and then vanished").toBeInViewport();
    for (const label of await cards.evaluateAll((els) => els.map((e) => (e.querySelector(".job-card-title")?.textContent ?? "").trim()))) {
      expect.soft(label.toLowerCase(), `search "${word}" returned a card whose title does not contain it`).toContain(word.toLowerCase());
    }
    await journey.milestone(page, "search-hit");
    await page.getByRole("button", { name: /close search|clear search/i }).first().click();
    await expect(page.getByRole("button", { name: "Filters" }).first()).toBeVisible();
    await expect(cards).toHaveCount(total, { timeout: 20_000 });
  });

  await test.step("filter by category, then sort by pay", async () => {
    await page.getByRole("button", { name: "Filters" }).first().click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await assertHealthy(page, "filter sheet");
    await journey.milestone(page, "filter-sheet");
    const sort = sheet.getByRole("group", { name: "Sort results" });
    await clickOrSayWhatMoves(sort.getByRole("button", { name: /high/i }).first());
    await expect(sort.getByRole("button", { name: /high/i }).first()).toHaveAttribute("aria-pressed", "true");
    await closeFilterSheet(page);
    const prices = await cards.evaluateAll((els) =>
      els.map((e) => Number(/\$\s*([\d,]+)/.exec(e.querySelector(".money-chip")?.textContent ?? "")?.[1]?.replace(/,/g, "") ?? "NaN")),
    );
    expect(prices.length).toBeGreaterThan(0);
    expect(prices, "Highest pay did not order the feed by price").toEqual([...prices].sort((a, b) => b - a));
    await journey.milestone(page, "sorted-by-pay");

    await page.getByRole("button", { name: "Filters" }).first().click();
    const cat = page.getByRole("dialog").getByRole("group", { name: "Filter by category" });
    await expect(cat).toBeVisible();
    // The sheet's Category is the 8 Post a job groups since owner 2026-10-21 (jobCategoryGroups.ts: "the group a poster
    // picks is the group a Helpr filters by"); e2e-journeys 44101977703 (2026-11-17) still looked for a "Cleaning" chip.
    // Cleaning sits in Home, so Home is chosen and every card left must name one of Home's categories.
    const home = JOB_CATEGORY_GROUPS.find((g) => g.id === "home");
    expect(home?.items.length ?? 0, "the Home group holds categories").toBeGreaterThan(1);
    const homeWords = new RegExp(home!.items.map((i) => i.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
    await cat.getByRole("button", { name: home!.label, exact: true }).first().click();
    await closeFilterSheet(page);
    await expect(cards.first()).toBeVisible({ timeout: 20_000 });
    for (const label of await cards.evaluateAll((els) => els.map((e) => e.textContent ?? ""))) {
      expect.soft(label, "a job outside Home survived the Home filter").toMatch(homeWords);
    }
    await assertHealthy(page, "category filter");
    await journey.milestone(page, "filtered-cleaning");
  });

  await test.step("switch to the map and back", async () => {
    await page.getByRole("button", { name: "Filters" }).first().click();
    const view = page.getByRole("dialog").getByRole("radiogroup", { name: "Feed view" });
    await view.getByRole("radio", { name: "Map" }).click();
    await closeFilterSheet(page);
    await expect(page.locator("[class*='mapkit'], canvas, [aria-label*='map' i]").first(), "the map view never rendered").toBeVisible({ timeout: 45_000 });
    await assertHealthy(page, "map view", { settleMs: 30_000 });
    await journey.milestone(page, "map-view");
    await page.getByRole("button", { name: "Filters" }).first().click();
    await page.getByRole("dialog").getByRole("radiogroup", { name: "Feed view" }).getByRole("radio", { name: "List" }).click();
    // Picking a view closes the sheet (see closeFilterSheet), so Clear All is
    // one more trip in — it used to be reachable in the same sheet visit.
    await closeFilterSheet(page);
    // leave the account the way we found it: list view, no filters
    await page.getByRole("button", { name: /^Filters/ }).first().click();
    const clear = page.getByRole("dialog").getByRole("button", { name: /clear|reset/i }).first();
    if (await clear.isVisible().catch(() => false)) await clear.click();
    await page.waitForTimeout(500);
    if (await page.getByRole("dialog").isVisible().catch(() => false)) await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    await expect(cards, "Clear All did not restore the full feed").toHaveCount(total, { timeout: 20_000 });
  });

  await test.step("open a job from signed-in Browse", async () => {
    await cards.first().click();
    await expect(page.getByRole("dialog").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("dialog").getByRole("button", { name: /apply|offer|interested/i }).first()).toBeVisible({ timeout: 20_000 });
    await assertHealthy(page, "signed-in job detail");
    await journey.milestone(page, "helper-job-detail");
  });
  await ctx.close();
});
