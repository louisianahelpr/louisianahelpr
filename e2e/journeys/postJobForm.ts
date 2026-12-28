import { expect, type Page } from "@playwright/test";
import { isoDayIn, pickCalendarDay } from "../calendarPicker";

/**
 * Driving the Post a job form, shared by the marketplace journey (J2,
 * 02-marketplace.spec.ts) and the slow-network suite (e2e/slow-network, Q68),
 * so the rural-network run posts through exactly the form J2 proves, never a
 * hand-rolled copy of it.
 */

export const ZONE = "America/Chicago";
/** A start slot `minutesAhead` from now in Louisiana time, rounded up to the form's 5-minute grid. */
export function slotAhead(minutesAhead: number) {
  const t = new Date(Math.ceil((Date.now() + minutesAhead * 60_000) / 300_000) * 300_000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
      .formatToParts(t)
      .map((p) => [p.type, p.value]),
  );
  // hh24 is for the NATIVE <input type="time"> (see pickStartTime): hour12:false
  // renders midnight as "24", which no native time field accepts, so ask for
  // hourCycle h23 explicitly rather than deriving it from the 12-hour parts.
  const hh24 = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
  // `isoDay` is what the calendar itself is keyed by (td[data-day]); the
  // month/day strings are for human-readable annotations only. See
  // e2e/calendarPicker.ts for why a regex over the day label cannot be used.
  return { at: t, isoDay: isoDayIn(t, ZONE), monthDay: `${parts.month} ${parts.day}`, hour: parts.hour, minute: parts.minute, ampm: parts.dayPeriod as "AM" | "PM", hh24 };
}

export type Slot = ReturnType<typeof slotAhead>;

/** The Post form's optional fields start folded (OptionalExtras.tsx): open one fold by its test id, once. */
export async function openFold(page: Page, testId: "post-job-extras" | "post-job-more-options") {
  const header = page.getByTestId(testId).locator(":scope > button");
  await expect(header, `the ${testId} fold is not on screen`).toBeVisible({ timeout: 30_000 });
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header, `the ${testId} fold did not open`).toHaveAttribute("aria-expanded", "true");
}

/** Louisiana wall-clock minutes since midnight, written out here rather than imported from the app. */
export function louisianaMinutesNow(now: Date = new Date()): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return Number(p.hour) * 60 + Number(p.minute);
}

/**
 * The app closes TODAY on Post a job once its soonest allowed start (now + 2 h
 * notice + 10 min, up to the next half hour) is after 9:00 PM, i.e. after 6:50 PM
 * in Louisiana (F19 / Q2438, src/lib/sameDayJob.ts sameDayStartTime). Restated
 * here, never imported, so the test does not grade the app with its own rule.
 */
export const TODAY_CLOSES_AFTER_MIN = 18 * 60 + 50;

/**
 * Why `slot` cannot be posted on this clock, or null when it can: a slot on
 * Louisiana's today while today is closed. For a slot ~2 h out (J2's, which J5's
 * ladder needs: helper_mark_on_the_way refuses before start - 2 h on the server)
 * that is every run between about 6:50 and 9:55 PM CT; after that the slot falls
 * on tomorrow, which is open.
 */
export function slotDeadWindow(slot: Slot, now: Date = new Date()): string | null {
  if (slot.isoDay !== isoDayIn(now, ZONE) || louisianaMinutesNow(now) <= TODAY_CLOSES_AFTER_MIN) return null;
  return (
    `no slot is both selectable and walkable between 6:50 and 9:55 PM CT; re-run outside this window. ` +
    `The slot is ${slot.isoDay} ${slot.hh24} CT (today), but today is closed on Post a job after 6:50 PM (start after 9:00 PM, ` +
    `sameDayStartTime), and J5's ladder needs a start within 2 h (helper_mark_on_the_way).`
  );
}

/**
 * Set the post-job start time on whichever control this viewport renders.
 *
 * The form has TWO real start-time controls, and which one exists is a
 * viewport decision, not a preference:
 *
 *   web desktop (>=900px, not native) → a native <input type="time" step=300>
 *   everything else                   → the Hour / Minute wheels + AM-PM radios
 *
 * TimePickerWheel.tsx:192 (`if (isWebDesktop && variant === "auto")`), gated by
 * useIsWebDesktop (`!isNativePlatform && matchMedia("(min-width: 900px)")`);
 * LogisticsSection.tsx:408 passes the default variant, so the post-job form is
 * on that fork. Landed 2026-09-07 and narrowed to `variant === "auto"` on
 * 2026-09-11 — this spec still drove only the wheels.
 *
 * That is why e2e-journeys (#1595) was red in BOTH engines from 2026-09-14:
 * rotationFor() deals the scenario row by weekday, not by project, and on a
 * `desktop-1440` day this step waited 20s for a `listbox` named "Hour" that
 * the desktop form does not render — taking the apply / hire / do-the-job
 * specs down with it (they chain off the job this one posts).
 *
 * Drive the control that is on screen. Never force `variant="wheels"` in the
 * app to suit the test.
 */
export async function pickStartTime(page: Page, slot: ReturnType<typeof slotAhead>) {
  const native = page.locator('input[type="time"][aria-label="Start time"]');
  if (await native.count()) {
    await native.fill(slot.hh24);
    await expect(native, "the native time field did not take the value").toHaveValue(slot.hh24);
    return;
  }
  // Board 45: the common times are chips; "Other time" opens the wheel.
  const other = page.getByRole("radio", { name: "Other time" });
  if (await other.isVisible().catch(() => false)) await other.click();
  await page.getByRole("listbox", { name: "Hour" }).getByRole("option", { name: slot.hour, exact: true }).click();
  await page.getByRole("listbox", { name: "Minute" }).getByRole("option", { name: slot.minute, exact: true }).click();
  await page.getByRole("radiogroup", { name: "AM or PM" }).getByRole("radio", { name: slot.ampm }).click();
}

/**
 * Screens 1 and 2 of 5 (boards 23, 44): the category (the Home group, then Cleaning), then title, description and (optionally) one photo. Ends on
 * screen 3, the price.
 */
export async function fillJobDetails(page: Page, title: string, photoPath?: string) {
  // Screen 1 shows the 8 groups; Home opens its categories (1b), and a category tap goes on (owner 2026-10-21).
  // Scoped to <main>: at 1440 the signed-in sidebar also has "Home" and "Homes" buttons.
  await page.getByRole("main").getByRole("button", { name: /^Home/ }).first().click();
  await page.getByRole("button", { name: "Cleaning", exact: true }).click();
  await page.getByRole("textbox", { name: "Job Title *" }).fill(title);
  await page.getByRole("textbox", { name: "Description *" }).fill(
    "Automated journey test. Not a real job; created and removed by the test suite. Please ignore.",
  );
  if (photoPath) {
    await page.locator("input[type=file][accept='image/*']").first().setInputFiles(photoPath);
    await expect(page.getByRole("button", { name: "Remove photo" }).first(), "the chosen photo never appeared in the form").toBeVisible({ timeout: 30_000 });
  }
  await page.getByRole("button", { name: "Continue", exact: true }).click();
}

/**
 * Step 2 of 3 (board 45): address, a parish-less ZIP and the date/time, then Continue to the budget (owner 11-20 put
 * When before Budget; Q1816: the journeys and slow-network still filled the budget first and timed out on "What will
 * you pay?"), then the budget. Returns the Review your post button once it is enabled. ZIP is required, and a
 * Louisiana ZIP derives a parish, which fires the helper fan-out. 99999
 * resolves to no parish (get_parish_for_zip -> null), so the job is posted
 * with parish null, the same guard prod-lifecycle uses.
 */
export async function fillLogistics(page: Page, slot: Slot, allowReport: (message: RegExp, why: string) => void, dollars = "25") {
  await expect(page.getByRole("heading", { name: "When and where?" })).toBeVisible({ timeout: 20_000 });
  // Board 45: a poster with a past job gets that address pre-chosen; this journey needs its own.
  const elsewhere = page.getByRole("radio", { name: /Somewhere else/ });
  if (await elsewhere.isVisible().catch(() => false)) await elsewhere.click();
  // Friction 4 (2026-10-21): one address search box; "Enter it yourself" opens the four fields, the
  // path this journey needs for the parish-less ZIP 99999. Absent when MapKit is not ready (fields show).
  const manual = page.getByRole("button", { name: "Enter it yourself" });
  if (await manual.isVisible().catch(() => false)) await manual.click();
  await page.getByRole("combobox", { name: "Street Address" }).or(page.getByRole("textbox", { name: "Street Address" })).fill("100 Audit Way");
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "City" }).fill("Baton Rouge");
  await page.keyboard.press("Escape");
  allowReport(/ZIP 99999 resolved to no Louisiana parish/, "deliberate: keeps parish null so no real helper is notified");
  await page.getByRole("textbox", { name: "ZIP code" }).fill("99999");
  await pickCalendarDay(page, slot.isoDay, { inline: /^Day\b/i });
  await pickStartTime(page, slot);
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next, "When and where's Continue never enabled").toBeEnabled({ timeout: 20_000 });
  await next.click();
  return fillBudget(page, dollars);
}

/** Step 3 of 3 (board 3, after When and where since owner 11-20): the budget. Returns the Review your post button. */
export async function fillBudget(page: Page, dollars = "25") {
  await expect(page.getByRole("heading", { name: "What will you pay?" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("textbox", { name: "Job budget in dollars" }).fill(dollars);
  const review = page.getByRole("button", { name: /Review your post/ });
  await expect(review, "the submit button never became Review your post").toBeEnabled({ timeout: 20_000 });
  return review;
}

/**
 * Press the review step's pay button and land on Stripe's OWN page, the one members pay on.
 *
 * Since JOB-109 (2026-12-24) a member the `embedded_checkout` switch covers, which is only the test accounts, gets
 * Stripe's form inside a "Pay securely" sheet instead: create-payment answers a client secret and no url, and the
 * journey failed on "posting did not reach a Stripe Checkout Session" (e2e-journeys 51782713182). This takes the way
 * out the app itself offers when Stripe's form cannot load ("Pay on Stripe's page"), so the chain keeps paying through
 * the page every real member sees. The sheet drawing its form is slow-network's pay-start.
 *
 * Returns create-payment's last answer and the Checkout address it named (empty when it named none).
 */
export async function pressToStripesPage(page: Page, allowReport: (message: RegExp, why: string) => void): Promise<string> {
  const answered = () =>
    page.waitForResponse((r) => r.url().includes("/functions/v1/create-payment") && r.request().method() === "POST", { timeout: 60_000 });
  const read = async (r: Awaited<ReturnType<typeof answered>>) =>
    ((await r.json().catch(() => ({}))) as { url?: string; client_secret?: string });
  const STRIPE_JS = "https://js.stripe.com/**";
  allowReport(/Stripe\.js/i, "deliberate: Stripe.js is held off so the sheet offers Stripe's own page");
  await page.route(STRIPE_JS, (route) => route.abort());
  let first: { url?: string; client_secret?: string };
  try {
    const [resp] = await Promise.all([answered(), page.getByRole("button", { name: /Continue to secure checkout|Post job/i }).click()]);
    first = await read(resp);
    if (!first.client_secret) return first.url ?? "";
    await expect(page.locator("[data-embedded-checkout]"), "the server answered an in-site payment and no sheet opened").toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Pay on Stripe's page" }), "the sheet that could not load Stripe's form offers no other way to pay").toBeVisible({ timeout: 60_000 });
  } finally {
    // Stripe's own page needs Stripe.js.
    await page.unroute(STRIPE_JS);
  }
  const [hosted] = await Promise.all([answered(), page.getByRole("button", { name: "Pay on Stripe's page" }).click()]);
  return (await read(hosted)).url ?? "";
}
