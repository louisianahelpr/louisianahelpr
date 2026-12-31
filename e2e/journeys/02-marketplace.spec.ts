import { mkdtempSync, writeFileSync } from "node:fs";
import { BUCKET_LABEL, type ActivityBucket, type WorkingChip } from "../../src/lib/activityBuckets";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from "@playwright/test";
import {
  test,
  expect,
  assertHealthy,
  announceUncovered,
  getSession,
  newUserContext,
  payCheckoutSession,
  rest,
  sessionsAvailable,
  stripeModeFromCheckoutUrl,
  ANON,
  E2E_TITLE_MARKER,
  PNG_1PX,
  SUPABASE_URL,
  type Session,
} from "./fixtures";
// The teardown's third disposition, shared with scripts/e2e/settle-stranded-escrow.mjs.
import { isSettleForwardRefusal, settleJobForward } from "../../scripts/e2e/settleForward.mjs";
import { recordOwnRunJob } from "../../scripts/e2e/ownRunJobs.mjs";
import { isoDayIn } from "../calendarPicker";
import { skipLivePay } from "../prod-audit/fundedOpenJob";
import { ageJobPastEarlyAccess } from "../ageJobPastEarlyAccess";
import { filteredOut, rotationFor, scenarioTitle } from "./scenarios";
import { cardByTitle, findChip, findPageAction, openFaceName, openPostedCard } from "./cardChips";
import { ZONE, fillJobDetails, fillLogistics, pressToStripesPage, slotAhead, slotDeadWindow } from "./postJobForm";
import { clearJobPostDraft } from "./jobPostDraft";
import { searchFeed } from "../feedSearch";

/**
 * Journeys 2–6 — the marketplace, as ONE serial chain on ONE job, because each
 * journey's starting state is the previous journey's outcome (you cannot hire
 * on a job nobody applied to). Every step is driven through the UI of the
 * account that would do it, in its own browser context.
 *
 *   J2 post (UI, photos) → My Posts → funded → Browse for the helper
 *   J3 apply with a message → poster sees applicant + notification → messages
 *      both ways with an attachment → react
 *   J4 hire → funded on both sides (Stripe TEST mode only; skipped on live)
 *   J5 start → before/after photos → complete → revision → resubmit →
 *      release → review both ways → tip
 *   J6 dispute open → withdraw
 *
 * BLAST RADIUS is prod-lifecycle's, kept deliberately:
 *   - ZIP 99999 (no parish) is entered, so `parish` stays null and the helper fan-out trigger
 *     returns on its first line;
 *   - the title carries E2E_TITLE_MARKER, so prod-lifecycle-sweeper.mjs
 *     unwinds anything a failed run strands (it runs before and after in CI,
 *     and in this file's afterAll);
 *   - the poster is a @mailinator seed account, so the job is is_seed.
 * ONE harness concession, identical to prod-lifecycle's and asserted: the
 * job's created_at is aged past the 20-minute free-tier early-access window
 * over REST, so the helper can see and apply to it now rather than in 20 min.
 *
 * PRICING MODES: the product has exactly one (`jobs.pricing_mode` CHECK allows
 * only 'set_price'; BudgetSection.tsx: "No pricing-mode picker"). The journey
 * posts that one and asserts no mode picker is offered.
 *
 * ── Shown able to fail ────────────────────────────────────────────────────
 * THE MUTATION HAS TO KILL IN J2, BEFORE THE STRIPE LEG, and that is a
 * constraint the rest of this file's shape imposes. `describe.serial` means a
 * kill in J2 SKIPS J3-J5, so the mutated half of a scoring funds nothing and
 * strands nothing; a mutation that only bit later would fund a real test-mode
 * escrow on every scoring, and `vacuity:all` runs weekly.
 *
 * So: the MIME allowlist on the post-job photo picker
 * (`useJobMediaUpload.handleImageSelect`). Dropping `image/png` from it makes
 * `safeFiles` empty for this journey's 1×1 PNG, and the only trace is a toast —
 * `imageFiles` never grows, no preview is created, and "the chosen photo never
 * appeared in the form" fails 30 seconds later, in the second step, with no job
 * row written and no card charged.
 *
 * It is also the right thing to pin here rather than anywhere else: that
 * allowlist is the whole gate between a poster's photo and a silent refusal,
 * and this journey is the ONLY check in the repo that drives a real image file
 * through the real picker, through compression, into storage and back out onto
 * a card. A type quietly dropped from that Set would refuse a large share of
 * what people attach, with nothing in CI to say so.
 */
// @mutate src/pages/post-job/useJobMediaUpload.ts | new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]) | new Set(["image/jpeg", "image/webp", "image/gif"])

const rotation = rotationFor(1);
const RUN = `${Date.now().toString(36).slice(-6)}`;
// Title max is 32 characters in the form: marker (19) + " J " + run id.
const TITLE = `${E2E_TITLE_MARKER} J ${RUN}`;

type Shared = {
  poster: Session;
  helper: Session;
  posterCtx: BrowserContext;
  helperCtx: BrowserContext;
  posterPage: Page;
  helperPage: Page;
  jobId?: string;
  funded: boolean;
  /** Set when J2 met a live Checkout Session: J3-J5 skip as justified, not as failures. */
  livePay?: string;
  fileDir: string;
};
const S = {} as Shared;

/** ZONE, slotAhead and pickStartTime live in ./postJobForm (shared with e2e/slow-network, Q68). */
/*
 * 100 MINUTES — THE ONE NUMBER THE WHOLE CHAIN CAN LIVE WITH — AND THE BUCKET
 * IS DERIVED FROM IT RATHER THAN PINNED BESIDE IT.
 *
 * Three days of red on this file were all one mistake in two directions:
 * treating the slot as a free choice and the tab names as constants.
 *
 *  - `slotAhead` takes MINUTES, so `slotAhead(100)` posts for TODAY, and the
 *    owner's 2026-09-19 reorder (`bucketFor` / `appliedActivityBucket`, via
 *    `jobIsLive`) files a job whose day has ARRIVED under "Needs You" on both
 *    sides. The Waiting/Scheduled assertions were asserting the pre-reorder
 *    rule, and J2 went red on "the new job is missing from My Posts > Waiting".
 *  - Moving the slot out to two days, then to one, satisfied those assertions
 *    and broke J5 instead, because the helper's ladder is LOCKED until two
 *    hours before the start: `JobTracking`'s `isLocked` is
 *    `Date.now() < startAt - 2h` whenever `jobs.start_time` exists. At 24h out
 *    the card renders "I'm on my way" DISABLED under the caption "Actions
 *    unlock at 9:40 PM on Sep 22" — visible, so `toBeVisible` passed, and the
 *    click that followed timed out after 20s against a disabled button.
 *
 * There is no slot that is both "a day still ahead of you" (Waiting/Scheduled)
 * and "startable now" (T-2h): the two windows do not overlap, and no amount of
 * moving the date makes them. The journey's subject is the DAY-OF LADDER — on
 * the way, arrived, working, complete — so the slot is chosen to satisfy the
 * ladder, and the bucket each tab assertion expects is derived from the slot's
 * own day with the same rule the app uses (`jobIsLive`: the job's day, in the
 * job's zone, is today). 100 < 120, so the ladder is unlocked from the instant
 * the job is posted, whatever hour the suite runs at.
 *
 * And the day-of "I'm still on" prompt is NOT part of that ladder here:
 * `helperDayOfConfirmation` counts an accept that itself happened inside the
 * 24h window as the day-before answer ("don't ask the same question twice"),
 * and in this chain J4 accepts minutes after J2 posts. So the helper's card
 * correctly offers no Still On at any slot this chain can use — see the
 * day-of step for what is asserted instead.
 */
const SLOT = slotAhead(125); // a new job needs 2 h notice (20261008190546); On My Way unlocks 5 min after posting

/**
 * Is this run's job happening TODAY in the job's own zone?
 *
 * The same question `jobIsLive` (src/components/job-card/activityFilters.ts) asks,
 * computed from this spec's own slot and the clock rather than read out of the
 * app — so the tab a job is expected on moves with the calendar instead of
 * being a literal that goes stale at midnight. Called, not captured: a run
 * that starts at 23:59 must not keep yesterday's answer.
 */
const liveToday = () => SLOT.isoDay === isoDayIn(new Date(), ZONE);
/** My Posts / My Jobs tab for this run's job before it is booked, and after. */
const waitingTab = () => (liveToday() ? "Needs You" : "Waiting") as "Needs You" | "Waiting";
const scheduledTab = () => (liveToday() ? "Needs You" : "Scheduled") as "Needs You" | "Scheduled";


/** True if the locator becomes visible within `ms` (isVisible's timeout option does not wait). */
async function appears(locator: ReturnType<Page["locator"]>, ms: number) {
  return locator.first().waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
}

/** Wait until `target` has kept its place for half a second (a list that is still arranging itself moves it). */
async function stillBox(page: Page, target: Locator) {
  await expect(target).toBeVisible({ timeout: 30_000 });
  let last = "";
  for (let i = 0, still = 0; i < 40 && still < 2; i++) {
    const box = JSON.stringify(await target.boundingBox());
    still = box === last ? still + 1 : 0;
    last = box;
    await page.waitForTimeout(250);
  }
}

async function readJob(api: APIRequestContext, session: Session, id: string) {
  const r = await api.get(
    `${SUPABASE_URL}/rest/v1/jobs?id=eq.${id}&select=id,title,status,payment_status,helper_id,parish,is_seed,created_at,stripe_session_id,helper_completed_at,response_deadline,customer_id`,
    { headers: rest(session) },
  );
  expect(r.ok(), `reading job ${id}: ${r.status()}`).toBe(true);
  const rows = await r.json();
  expect(rows, `job ${id} not readable`).toHaveLength(1);
  return rows[0];
}


/** Working has its own chips (F107): the chip a Posted-style bucket lives under there. */
const WORKING_CHIP_OF: Record<Exclude<ActivityBucket, "cancelled">, WorkingChip> = {
  needs_you: "needs_you", waiting: "applied", scheduled: "active", done: "completed",
};

/** My Posts / My Jobs status tabs: a group of buttons behind a disclosure on phones. */
async function openStatusTab(page: Page, name: "Needs You" | "Scheduled" | "Waiting" | "Done" | "Cancelled") {
  // Jobs > Posted / Working (2026-10-19, Q2205): four STATUS BOXES filter the list (tap = only that group). The
  // terminal "cancelled" bucket has no box; it is reached by its filter link, the way notifications reach it.
  const bucket = (Object.keys(BUCKET_LABEL) as Array<keyof typeof BUCKET_LABEL>).find((k) => BUCKET_LABEL[k] === name)!;
  if (bucket === "cancelled") {
    const u = new URL(page.url());
    u.searchParams.set("filter", bucket);
    await page.goto(u.pathname + u.search);
    // Working has no Cancelled chip: the filter shows All (workingChipForFilter), whose Closed group starts as one shut
    // row, so an expired offer's card is not drawn until it is opened (e2e-journeys 52564987270, "is on no tab").
    if (u.searchParams.get("tab") === "working") {
      const closed = page.locator('section[data-group="cancelled"]').getByRole("button", { expanded: false }).first();
      if (await appears(closed, 15_000)) await closed.click();
    }
    return;
  }
  const working = new URL(page.url()).searchParams.get("tab") === "working";
  const box = page.locator(`[data-status-box="${working ? WORKING_CHIP_OF[bucket] : bucket}"]`);
  await expect(box, "the status boxes never rendered").toBeVisible({ timeout: 30_000 });
  if ((await box.getAttribute("aria-pressed")) !== "true") await box.click();
  await expect(box).toHaveAttribute("aria-pressed", "true");
}

function title(journey: string, outcome: "smooth" | "revision" | "disputed", persona: "poster-only" | "helper-only" | "both" = "both") {
  return scenarioTitle({ journey, persona, state: "approved", rotation, jobType: "set-price", outcome });
}

test.describe.serial("marketplace chain", () => {
  const avail = sessionsAvailable();
  test.skip(!avail.ok, avail.why);

  test.beforeAll(async ({ browser, request }) => {
    S.poster = await getSession(request, "poster");
    S.helper = await getSession(request, "helper");
    expect(S.poster.user.id).not.toBe(S.helper.user.id);
    S.posterCtx = await newUserContext(browser, S.poster, { rotation, timezoneId: ZONE });
    S.helperCtx = await newUserContext(browser, S.helper, { rotation, timezoneId: ZONE });
    S.posterPage = await S.posterCtx.newPage();
    S.helperPage = await S.helperCtx.newPage();
    S.fileDir = mkdtempSync(join(tmpdir(), "lh-journey-"));
    writeFileSync(join(S.fileDir, "job-photo.png"), PNG_1PX);
    writeFileSync(join(S.fileDir, "attachment.png"), PNG_1PX);
    S.funded = false;
  });

  test.afterAll(async ({ request }) => {
    // Unwind with the same sweeper CI runs (poster-only token, never service-role).
    if (S.jobId) {
      try {
        const job = await readJob(request, S.poster, S.jobId);
        if (!["released", "payout_pending", "refunded"].includes(job.payment_status) && job.status !== "cancelled") {
          if (job.payment_status !== "unpaid") {
            const cancelled = await request.post(`${SUPABASE_URL}/functions/v1/create-payment`, {
              headers: rest(S.poster),
              data: { action: "cancel_escrow", jobId: S.jobId },
            });
            /* THE ANSWER IS READ. It was not, and that is the whole defect:
               a run that died after J4 left the job `accepted`/`escrow` with a
               Helpr on it, `cancel_escrow` CORRECTLY answered 409 `useCancelJob`
               (its door is an allowlist of `status = 'open'` with no helper),
               and nothing looked. Measured 2026-09-22: SIXTEEN such rows sat in
               escrow, the oldest from 2026-09-15, none with a
               `helper_completed_at` for `auto-release-payment` to find — while
               every nightly log said the job had been unwound. */
            if (!cancelled.ok()) {
              const body = await cancelled.text();
              if (isSettleForwardRefusal(cancelled.status(), body)) {
                /* HIRED AND FUNDED — settle it FORWARD, never cancel it.
                   `poster_cancel_job` here would record a `cancel_with_helper`
                   STRIKE against poster-e2e, and three of those restrict the
                   account for 7 days and break every nightly journey that signs
                   in as it. So the job is walked the rest of the way down the
                   product's own path (arrival → confirm → proof → Done →
                   release) and lands in `payout_pending` like a successful
                   run's. No strike is recorded on any leg. */
                const out = await settleJobForward({
                  base: SUPABASE_URL,
                  anon: ANON,
                  posterToken: S.poster.access_token,
                  helperToken: S.helper.access_token,
                  posterId: S.poster.user.id,
                  helperId: S.helper.user.id,
                  jobId: S.jobId,
                  log: (line: string) => test.info().annotations.push({ type: "settle-forward", description: line.trim() }),
                });
                if (!out.settled) {
                  announceUncovered(
                    "Journey job left in escrow",
                    `${S.jobId}: cancel_escrow refused it (hired and funded) and settling it forward did not ` +
                      `finish — ${out.reason}. It is still ${out.status}/${out.paymentStatus}.`,
                  );
                }
              } else {
                announceUncovered(
                  "Journey job not unwound",
                  `${S.jobId}: cancel_escrow answered ${cancelled.status()} ${body.slice(0, 200)}`,
                );
              }
            }
          } else {
            const cancelledJob = await request.post(`${SUPABASE_URL}/rest/v1/rpc/poster_cancel_job`, {
              headers: rest(S.poster),
              data: { p_job_id: S.jobId, p_reason: "E2E journey teardown" },
            });
            // Same rule as above: a refusal that nobody reads is a row nobody
            // finds. This path is the UNFUNDED one, so no strike is at stake.
            if (!cancelledJob.ok()) {
              announceUncovered(
                "Journey job not unwound",
                `${S.jobId}: poster_cancel_job answered ${cancelledJob.status()} ${(await cancelledJob.text()).slice(0, 200)}`,
              );
            }
          }
        }
      } catch (err) {
        // Not silent: announced. The CI sweeper runs after the suite as the backstop.
        announceUncovered("Journey job not unwound", `${S.jobId}: ${String(err).slice(0, 200)}`);
      }
    }
    await S.posterCtx?.close();
    await S.helperCtx?.close();
    // A post leg that stops before Review (the evening dead window fails it on purpose) leaves the typed draft on
    // the shared poster account, and an unposted draft earns a reminder (OPS-3). Q1035.
    if (S.poster) {
      try {
        await clearJobPostDraft(request, S.poster);
      } catch (err) {
        announceUncovered("Journey job-post draft not cleared", String(err).slice(0, 200));
      }
    }
  });

  const j2 = title("post", "smooth", "poster-only");
  test(j2, async ({ request, journey }) => {
    test.skip(filteredOut(j2), "SCENARIO pins another scenario");
    const page = journey.track("poster", S.posterPage);
    journey.track("helper", S.helperPage);

    await test.step("poster opens Post a job and starts fresh", async () => {
      await page.goto("/post-job");
      await expect(page.getByRole("heading", { name: "What do you need done?" })).toBeVisible({ timeout: 30_000 });
      await assertHealthy(page, "post-job form");
      expect(await page.getByText(/pricing mode|accept bids|open to offers/i).count(), "a pricing-mode picker reappeared; add each mode to this journey").toBe(0);
    });

    // Ported from the mocked happy-path/customer-post-job.spec.ts (Q1035): a group tap must advance the entry
    // screen into the form (fillJobDetails taps Home > Cleaning, then types the title). Neuter startFresh and
    // the title field never appears:
    // @mutate src/pages/post-job/useJobEntry.ts | const startFresh = ({ keepCategory = true }: { keepCategory?: boolean } = {}) => { | const startFresh = ({ keepCategory = true }: { keepCategory?: boolean } = {}) => { return;
    await test.step("fills details with a photo", async () => {
      await fillJobDetails(page, TITLE, join(S.fileDir, "job-photo.png"));
      await journey.milestone(page, "post-details-photo");
    });

    await test.step("fills logistics with a parish-less ZIP and a date, and reviews", async () => {
      // Soon, not days out: the tracker's actions unlock at T-2h, so a slot
      // inside that window is the only one J5 can walk. See the SLOT comment
      // for why the bucket assertions derive from this rather than fix it.
      // The evening dead window FAILS, never skips: a run there proves nothing about J2-J5 (lead, 2026-11-02).
      const dead = slotDeadWindow(SLOT);
      expect(dead, dead ?? "").toBeNull();
      const review = await fillLogistics(page, SLOT, journey.allowReport);
      await assertHealthy(page, "logistics");
      await journey.milestone(page, "post-form-complete");
      await review.click();
      // F304 (owner 2026-11-11): a plain job's review card is "You pay $N" (data-plain-you-pay) with no
      // "Payment breakdown" heading; only a job with lines to break down keeps the heading. Either is the review step.
      await expect(page.getByText(/Payment breakdown/i).or(page.locator("[data-plain-you-pay]")).first()).toBeVisible({ timeout: 30_000 });
      await assertHealthy(page, "checkout step");
      await journey.milestone(page, "post-checkout-step");
    });

    await test.step("continues to payment; the job exists with parish null", async () => {
      await page.getByRole("checkbox", { name: /checked the details above/i }).click();
      const answered = await pressToStripesPage(page, journey.allowReport);
      const jobs = await request.get(
        `${SUPABASE_URL}/rest/v1/jobs?customer_id=eq.${S.poster.user.id}&title=eq.${encodeURIComponent(TITLE)}&select=id`,
        { headers: rest(S.poster) },
      );
      const rows = (await jobs.json()) as Array<{ id: string }>;
      expect(rows, "the posted job was not created exactly once").toHaveLength(1);
      S.jobId = rows[0].id;
      // Recorded at once: a cancelled run's teardown sweep settles it (scripts/e2e/ownRunJobs.mjs).
      recordOwnRunJob(S.jobId);
      const job = await readJob(request, S.poster, S.jobId);
      expect(job.parish, "parish must stay null or the helper fan-out fires").toBeNull();
      expect(job.is_seed).toBe(true);

      const url = answered || page.url();
      const mode = stripeModeFromCheckoutUrl(url);
      expect(mode, `posting did not reach a Stripe Checkout Session: ${url}`).not.toBe("unknown");
      if (mode === "live") {
        // The owner's 2026-09-27 decision: journeys create checkouts but never
        // pay a live one. An unfunded job is hidden from My Posts and Browse by
        // design (src/lib/neverPaidStatuses.ts), so the rest of J2 and all of
        // J3-J5 cannot run: the one justified skip, not an uncovered failure
        // (run 36561180641 failed "missing from My Posts" here instead).
        S.livePay = `J2 posted ${S.jobId} and create-payment minted a live Checkout Session`;
        skipLivePay(S.livePay);
      }
      await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//, { timeout: 60_000 });
      await journey.milestone(page, "stripe-checkout");
      await payCheckoutSession(page);
      await expect
        .poll(async () => (await readJob(request, S.poster, S.jobId!)).payment_status, { timeout: 90_000, message: "the webhook never funded the job" })
        // Q2399: with card_hold_at_post the card is HELD ('held'); the Helpr's Accept below charges it (escrow).
        .toMatch(/^(escrow|held)$/);
      S.funded = true;
      await assertHealthy(page, "return from Stripe", { settleMs: 30_000 });
      await journey.milestone(page, "payment-return");
    });

    await test.step("poster sees the job in My Posts", async () => {
      await page.goto("/jobs?tab=posted");
      // A just-posted, funded, unapplied job is "Waiting" — nothing is on the
      // poster's desk — UNLESS its day has arrived, which since the 2026-09-19
      // reorder makes it the most live thing on the screen and files it under
      // "Needs You". My Posts opens on "Needs You"
      // (activityConstants.defaultStatusFilterFor). See the SLOT comment.
      const tab = waitingTab();
      await openStatusTab(page, tab);
      await expect(page.getByText(TITLE).first(), `the new job is missing from My Posts > ${tab}`).toBeVisible({ timeout: 60_000 });
      await assertHealthy(page, "my posts");
      await journey.milestone(page, "posts");
    });

    await test.step("helper finds it in Browse", async () => {
      test.skip(!S.funded, "unfunded jobs are not in Browse by design (payment_status gate)");
      // Harness concession (prod-lifecycle's): age past the 20-min early-access
      // window, as the service role since created_at is server-owned (Q1189, #2436).
      await ageJobPastEarlyAccess(SUPABASE_URL, S.jobId!, "the marketplace job");
      const hp = S.helperPage;
      // The feed is Jobs > Browse since 2026-10-19 (Q2205); /home is the dashboard.
      await hp.goto("/jobs");
      // Browse renders its search with the feed, not over the skeleton; on the
      // `slow` row (every backend call held 3-8s) it was still skeleton at the
      // old 20s timeout (run 35957628804). searchFeed handles both widths.
      await searchFeed(hp, RUN, { timeout: 60_000 });
      await expect(hp.getByRole("button", { name: new RegExp(`View .*${RUN}`) }), "the helper cannot find the funded job in Browse").toBeVisible({ timeout: 60_000 });
      await assertHealthy(hp, "helper browse finds job");
      await journey.milestone(hp, "helper-browse-finds-job");
    });
  });

  const j3 = title("apply", "smooth");
  test(j3, async ({ request, journey }) => {
    test.skip(filteredOut(j3), "SCENARIO pins another scenario");
    if (S.livePay) skipLivePay(`J3 needs J2's funded job — ${S.livePay}`);
    test.skip(!S.jobId, "J2 did not create a job");
    test.skip(!S.funded, "unfunded jobs cannot be found or applied to (Stripe not in test mode); announced in J2");
    const hp = journey.track("helper", S.helperPage);
    const pp = journey.track("poster", S.posterPage);
    const NOTE = `Journey note ${RUN}: I can do this one.`;

    await test.step("helper opens the job and applies with a note", async () => {
      await hp.goto("/jobs");
      await searchFeed(hp, RUN, { timeout: 60_000 });
      // The search draws "Save this search" above the list and drops the other groups, so the card moves just after the
      // words land. On WebKit (runs 52530810836, 52564987270) the tap then reached the card (its warm-up read was sent)
      // but the sheet never opened. Tap once the card is still; one tap only, so a tap the app loses is still a failure.
      const row = hp.getByRole("button", { name: new RegExp(`View .*${RUN}`) });
      await expect(hp, "the search never reached the address").toHaveURL(/[?&]q=/, { timeout: 30_000 });
      await stillBox(hp, row);
      await row.click();
      const dialog = hp.getByRole("dialog").filter({ hasText: RUN }).first();
      await expect(dialog, "a tap on the job card did not open the job sheet").toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByRole("button", { name: "Apply now" })).toBeVisible({ timeout: 30_000 });
      // Ported from the mocked happy-path/helper-apply.spec.ts (Q1035): the Apply CTA must WORK, not just draw.
      // A permanently disabled one renders exactly like a live one; this is ApplyBody's own submit (the
      // footer CTA is never mounted while the inline apply form shows).
      // @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx | disabled={applyLoading \|\| underAge \|\| timeBlocked} | disabled={true}
      await expect(dialog.getByRole("button", { name: "Apply now" }), "the Apply affordance renders but is disabled").toBeEnabled();
      await dialog.getByRole("textbox").first().fill(NOTE);
      await journey.milestone(hp, "apply-dialog-filled");
      await dialog.getByRole("button", { name: "Apply now" }).click();
      await expect
        .poll(
          async () => {
            const r = await request.get(
              `${SUPABASE_URL}/rest/v1/applications?job_id=eq.${S.jobId}&helper_id=eq.${S.helper.user.id}&select=id,status,message`,
              { headers: rest(S.helper) },
            );
            return ((await r.json()) as Array<{ status: string; message: string }>)[0]?.status ?? "none";
          },
          { timeout: 30_000, message: "the application row never appeared" },
        )
        .toBe("pending");
      await expect(hp.getByText(/applied|application sent|you're in/i).first(), "no visible confirmation after applying").toBeVisible({ timeout: 30_000 });
      await assertHealthy(hp, "after apply");
      await journey.milestone(hp, "applied");
    });

    await test.step("helper sees the application in My Jobs", async () => {
      await hp.goto("/jobs?tab=working");
      await openStatusTab(hp, "Waiting");
      await expect(hp.getByText(TITLE).first(), "the applied job is missing from the helper's My Jobs").toBeVisible({ timeout: 30_000 });
      await assertHealthy(hp, "helper my jobs");
      await journey.milestone(hp, "helper-jobs-applied");
    });

    await test.step("poster gets a notification for the application", async () => {
      // The Inbox holds notifications since owner 11-15; the icon opens whichever tab was used last, so the tab is named.
      await pp.goto("/home");
      await expect(pp.getByTestId("top-bar-inbox").first(), "no Inbox on Home").toBeVisible({ timeout: 30_000 });
      await pp.goto("/messages?tab=notifications");
      await expect(pp.getByText(new RegExp(`(applied|application).*${RUN}|${RUN}.*(applied|application)`, "i")).first(), "no notification about the application").toBeVisible({ timeout: 60_000 });
      await assertHealthy(pp, "notifications");
      await journey.milestone(pp, "poster-notification");
    });

    await test.step("poster sees the applicant with the note", async () => {
      await pp.goto("/jobs?tab=posted");
      await openStatusTab(pp, "Needs You");
      await expect(pp.getByText(TITLE).first(), "the job with an applicant is not in My Posts > Needs You").toBeVisible({ timeout: 60_000 });
      // Ported from the mocked happy-path/customer-sees-application.spec.ts (Q1035): on the list FACE the count
      // lives on the one button that acts on it, "Review 1 applicant", and nowhere else on this job's card (no
      // "1 applicant" chip, no "1 applicant · pick someone" pill, no "1 applied" caption), and no status stripe.
      // Scoped to this run's card: the shared poster seat can hold other runs' jobs with their own counts.
      // The count comes from useActivityData's applicantCounts tally; drop it and the button is gone:
      // @mutate src/hooks/useActivityData.ts | applicantCounts[a.job_id] = (applicantCounts[a.job_id] \|\| 0) + 1; |
      const reviewButton = /^Review \d+ applicants?$/;
      const card = pp.locator("div")
        .filter({ has: pp.getByText(TITLE, { exact: true }) })
        .filter({ has: pp.getByRole("button", { name: reviewButton }) })
        .last();
      await expect(card.getByRole("button", { name: "Review 1 applicant", exact: true }), "the face's one button does not carry the applicant count").toBeVisible({ timeout: 30_000 });
      const counted = card.getByText(/\d+\s+applicants?\b/i);
      await expect(counted, "the applicant count is stated more than once on the card").toHaveCount(1);
      expect(await counted.evaluate((el) => el.closest("button")?.textContent?.trim() ?? null), "the count is not the button's").toBe("Review 1 applicant");
      await expect(card.getByText(/\d+\s+applied\b/i), "a 'N applied' caption came back on the card").toHaveCount(0);
      await expect(pp.locator("[data-status-stripe]"), "the per-card status stripe came back").toHaveCount(0);
      await pp.getByText(TITLE).first().click();
      // The title opens the job page (the face links to /jobs/:id, owner 2026-10-31), whose lead is "See applicants (1)"
      // since 2026-11-18. Wait for that page: "Review 1 applicant" is the LIST's button, and pressing it while the page
      // was leaving worked only when the press won the race (e2e-journeys 52498542610 lost it).
      await expect(pp, "the title did not open the job page").toHaveURL(/\/jobs\/[0-9a-f-]{36}/, { timeout: 30_000 });
      await pp.getByRole("button", { name: /^See applicants \(1\)$/ }).first().click();
      const panel = pp.getByRole("region", { name: new RegExp(`Applicants for`) }).or(pp.getByRole("dialog")).first();
      // The applicant card's Hire is spoken "Hire <name>" since JOBS3-51 (4ef54651f8); the old "Select <name>" is gone:
      // e2e-journeys 41599679895's snapshot shows button "Hire Hallie H." in region "Applicants for ...".
      await expect(panel.getByRole("button", { name: /^Hire / }).first(), "no Hire button for the applicant").toBeVisible({ timeout: 30_000 });
      await expect(panel.getByText(NOTE).first(), "the applicant's note is not shown to the poster").toBeVisible();
      await assertHealthy(pp, "applicants panel");
      await journey.milestone(pp, "applicants-panel");
    });
  });

  const j4 = title("hire-and-message", "smooth");
  test(j4, async ({ browser, request, journey }) => {
    test.skip(filteredOut(j4), "SCENARIO pins another scenario");
    if (S.livePay) skipLivePay(`J4 needs J2's funded job — ${S.livePay}`);
    test.skip(!S.jobId || !S.funded, "needs J2's funded job and J3's application");
    const hp = journey.track("helper", S.helperPage);
    const pp = journey.track("poster", S.posterPage);

    await test.step("poster hires the applicant", async () => {
      const panel = pp.getByRole("region", { name: /Applicants for/ }).or(pp.getByRole("dialog")).first();
      if (!(await panel.getByRole("button", { name: /^Hire / }).first().isVisible().catch(() => false))) {
        await pp.goto("/jobs?tab=posted");
        await openStatusTab(pp, "Needs You");
        await pp.getByText(TITLE).first().click();
        await pp.getByRole("button", { name: "Review 1 applicant", exact: true }).first().click();
      }
      await panel.getByRole("button", { name: /^Hire / }).first().click();
      // Hiring is an OFFER with a response deadline; the helper then accepts.
      // The sheet is titled "Hire <first name>" (hireBoard29: DialogHero title={`Hire ${them}`}),
      // and the deadline is its "Response deadline" picker. e2e-journeys 41621990983 (both
      // legs) waited for the retired "Set a response deadline" heading while this sheet was open.
      const sheet = pp.getByRole("dialog").filter({ has: pp.getByRole("heading", { name: /^Offer the job to / }) });
      await expect(sheet, "the hire sheet did not open").toBeVisible({ timeout: 20_000 });
      await expect(sheet.getByRole("combobox", { name: "Response deadline" }), "the hire sheet asks for no response deadline").toBeVisible();
      // FTU-0260: the optional message opens from its link.
      await sheet.getByRole("button", { name: /Add a message/ }).click();
      await sheet.getByPlaceholder(/Say something to/).fill(`Offer for ${RUN}: see you Tuesday.`);
      await journey.milestone(pp, "offer-sheet");
      await sheet.getByRole("button", { name: "Send offer" }).click();
      await expect(sheet, "the hire sheet is still open after Hire").toBeHidden({ timeout: 20_000 });
      await assertHealthy(pp, "offer sent");
      await journey.milestone(pp, "offer-sent");
    });

    /*
     * TIME TRAVEL: THE OFFER'S DEADLINE (was time-travel.spec.ts's
     * "UNCOVERED: Offer expiring" placeholder, which could never run: it needs
     * an offer on a funded job, and this is the one moment the suite has one).
     * `accept_application` stamps jobs.response_deadline; OfferedActions counts
     * down to it and, once it passes, takes Accept and Decline away and says the
     * job went back out (`expire_unanswered_offers` acts on the same instant).
     */
    await test.step("time travel: the offer counts down to its deadline, then is gone", async () => {
      const job = await readJob(request, S.poster, S.jobId!);
      expect(job.response_deadline, "the offer carries no response_deadline; accept_application stamps one").toBeTruthy();
      const deadline = Date.parse(job.response_deadline);
      await atClock(browser, S.helper, new Date(deadline - 90_000), async (page) => {
        const c = await card(page, "/jobs?tab=working", "Needs You");
        // The answer clock reads "<time> left to accept" since the offer
        // cards share one clock panel (CountdownRows, Q1399, 2026-10-07). This
        // leg needs a funded job, so it sat skipped in LIVE mode and still
        // looked for DeadlineCountdown's old "1m remaining" when it ran again
        // (nightly-red #2436, e2e-journeys 38749234414 / 38882683467).
        await expect(c.getByText("1m left to accept").first(), "90s before the deadline the offer does not read 1m left to accept").toBeVisible({ timeout: 45_000 });
        // An answer-by that runs to the start leaves nothing to reopen, so the note says that instead (JOB-181,
        // OfferedActions answerRunsToStart). Both say there is no strike; this fixture's job starts soon.
        await expect(c.getByText(/If you don't answer in time, the job reopens to everyone\. No strike\.|Answer before the job starts\. No strike either way\./).first(), "the offer does not say what silence does").toBeVisible();
        expect(await findChip(page, c, /^Accept\b/, 20_000), "Accept is not offered before the deadline").not.toBeNull();
        await assertHealthy(page, "offer 90s before its deadline");
        await journey.milestone(page, "tt-offer-1m-left");
      });
      await atClock(browser, S.helper, new Date(deadline + 60_000), async (page) => {
        // An expired offer leaves Needs You for Cancelled the moment its card
        // says so (owner, 2026-10-03; appliedActivityBucket's offerHasExpired).
        // This leg first ran on a funded job after that rule and looked only
        // at the four live tabs (nightly-red #2436, e2e-journeys 39004547274:
        // "is on no /jobs tab").
        const c = await card(page, "/jobs?tab=working", "Cancelled");
        await expect(c.getByText("This offer has expired").first(), "a minute past the deadline the offer does not say it expired").toBeVisible({ timeout: 45_000 });
        expect(await findChip(page, c, /^Accept\b/, 5_000), "Accept is still offered after the deadline, where respond refuses it").toBeNull();
        await assertHealthy(page, "offer a minute past its deadline");
        await journey.milestone(page, "tt-offer-expired");
      });
    });

    await test.step("helper accepts the offer", async () => {
      await hp.goto("/jobs?tab=working");
      await openStatusTab(hp, "Needs You");
      await expect(hp.getByText(TITLE).first(), "the offer is not in the helper's Needs You").toBeVisible({ timeout: 60_000 });
      await hp.getByText(TITLE).first().click();
      await journey.milestone(hp, "helper-sees-offer");
      await hp.getByRole("button", { name: /^Accept/ }).first().click();
      const confirm = hp.getByRole("alertdialog").or(hp.getByRole("dialog")).getByRole("button", { name: /accept|confirm|yes/i }).last();
      if (await appears(confirm, 5_000)) await confirm.click();
      await expect
        .poll(async () => (await readJob(request, S.poster, S.jobId!)).helper_id, { timeout: 30_000, message: "hire never set helper_id" })
        .toBe(S.helper.user.id);
      // The poster's Hire already set helper_id: the Accept is done only once its capture_hold
      // charged a held card (Q2399), so the funded check below never reads 'held' mid-capture.
      await expect
        .poll(async () => (await readJob(request, S.poster, S.jobId!)).payment_status, { timeout: 45_000, message: "the Helpr's Accept never charged the held card" })
        .toBe("escrow");
      await assertHealthy(hp, "after accepting");
      await journey.milestone(hp, "offer-accepted");
    });

    await test.step("the job shows as funded and hired on both sides", async () => {
      const job = await readJob(request, S.poster, S.jobId!);
      expect(job.payment_status).toBe("escrow");
      // Booked and confirmed is "Scheduled" on both sides — unless the day has
      // arrived, in which case both sides file it under "Needs You" (see the
      // SLOT comment). One derivation, both cards: the poster's `bucketFor`
      // and the helper's `appliedActivityBucket` ask `jobIsLive` the same way.
      const tab = scheduledTab();
      await pp.goto("/jobs?tab=posted");
      await openStatusTab(pp, tab);
      await expect(pp.getByText(TITLE).first(), `the hired job is not in the poster's ${tab} tab`).toBeVisible({ timeout: 30_000 });
      await pp.getByText(TITLE).first().click();
      const posterMoney = await pp.getByText(/held|funded|secured|escrow|protected|paid/i).filter({ visible: true }).count();
      test.info().annotations.push({ type: "funded-indicator", description: `poster ${tab} card money copy matches: ${posterMoney}` });
      await journey.milestone(pp, "poster-scheduled-funded");
      await hp.goto("/jobs?tab=working");
      await openStatusTab(hp, tab);
      await expect(hp.getByText(TITLE).first(), `the hired job is not in the helper's ${tab} tab`).toBeVisible({ timeout: 30_000 });
      await hp.getByText(TITLE).first().click();
      const helperMoney = await hp.getByText(/held|funded|secured|escrow|protected|guaranteed/i).filter({ visible: true }).count();
      test.info().annotations.push({ type: "funded-indicator", description: `helper ${tab} card money copy matches: ${helperMoney}` });
      await assertHealthy(hp, "helper scheduled");
      await journey.milestone(hp, "helper-scheduled-funded");
    });

    await test.step("poster messages the helper with an attachment", async () => {
      // The poster's Message is the JOB PAGE's (posterPageActions: "Message <first name>"; the Manage job screen and
      // the card's live controls moved there, owner 2026-10-31). A booked card's face carries only its step ("I'm still
      // on"), so e2e-journeys 41642598669 found no Message on the card. The job page draws ONE row of buttons
      // ([data-job-row="poster"]); with a step due, Message is beside it or in that row's "More options" sheet
      // ([data-row-options="poster"]; JobPageActionRow), which findPageAction opens.
      await pp.goto(`/jobs/${S.jobId}`);
      await expect(pp.locator('[data-job-row="poster"]'), "the hired job's page draws no poster buttons").toBeVisible({ timeout: 30_000 });
      const message = await findPageAction(pp, "poster", /^Message\b/, 30_000);
      expect(message, "the hired job's page offers no Message, on its row or in More options").not.toBeNull();
      await message!.click();
      await expect(pp).toHaveURL(/\/messages/, { timeout: 30_000 });
      const box = pp.getByRole("textbox", { name: "Type a message" });
      await expect(box).toBeVisible({ timeout: 30_000 });
      await pp.locator("input[type=file]").first().setInputFiles(join(S.fileDir, "attachment.png"));
      await expect(pp.getByRole("button", { name: "Remove attachment" })).toBeVisible({ timeout: 20_000 });
      await box.fill(`Poster hello ${RUN}`);
      // On a phone the return key adds a line; only Send sends (ComposerField, FTU-0459).
      await pp.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(pp.getByText(`Poster hello ${RUN}`).first()).toBeVisible({ timeout: 30_000 });
      await expect(pp.locator("img[src*='message-attachments'], img[alt*='attachment' i]").first(), "the attachment did not render in the thread").toBeVisible({ timeout: 30_000 });
      await assertHealthy(pp, "poster thread");
      await journey.milestone(pp, "poster-message-attachment");
    });

    await test.step("helper receives it, replies, and reacts", async () => {
      await hp.goto("/messages");
      await hp.getByText(new RegExp(`Poster hello ${RUN}|${RUN}`)).first().click();
      await expect(hp.getByText(`Poster hello ${RUN}`).first()).toBeVisible({ timeout: 30_000 });
      const box = hp.getByRole("textbox", { name: "Type a message" });
      await box.fill(`Helper reply ${RUN}`);
      await hp.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(hp.getByText(`Helper reply ${RUN}`).first()).toBeVisible({ timeout: 30_000 });
      const bubble = hp.locator("[data-msg-id]").filter({ hasText: `Poster hello ${RUN}` }).first().locator(":scope > div").first();
      // Long-press opens the message action sheet (useLongPress).
      const bb = (await bubble.boundingBox())!;
      await hp.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await hp.mouse.down();
      await hp.waitForTimeout(900);
      await journey.milestone(hp, "message-long-press-held");
      await hp.mouse.up();
      await journey.milestone(hp, "message-action-sheet");
      await hp.getByRole("button", { name: /^React with / }).first().click();
      await expect(hp.getByRole("button", { name: /^Remove your .* reaction/ }).first(), "the reaction did not stick on the message").toBeVisible({ timeout: 20_000 });
      await assertHealthy(hp, "helper thread");
      await journey.milestone(hp, "helper-reply-react");
    });

    await test.step("poster sees the reply and the reaction", async () => {
      await expect(pp.getByText(`Helper reply ${RUN}`).first(), "the helper's reply never reached the poster").toBeVisible({ timeout: 60_000 });
      await expect(pp.getByRole("button", { name: /^(?:React with |.*reaction)/ }).first(), "the helper's reaction is not shown to the poster").toBeVisible({ timeout: 60_000 });
      await journey.milestone(pp, "poster-sees-reply");
    });

    await test.step("poster pins the conversation (swipe right)", async () => {
      await pp.goto("/messages");
      const title = pp.getByText(TITLE).first();
      // 60s, not 30s. This is the FIRST paint of a whole screen against prod —
      // `/rest/v1/messages` for every thread on the account, then pins,
      // archives, blocks and five RPCs on top — and it is the only assertion
      // in this file that waits for one. The 30s it had was under-provisioned
      // against this suite's own convention (60s wherever a step waits for the
      // backend to catch up) and measurably so: in run 35691377627 the base
      // `/rest/v1/messages` query alone took 43.8s and the list painted at
      // ~05:43:04, about a second after the 30s budget expired. The assertion
      // is unchanged — the thread must still be listed; only the budget now
      // matches what the screen actually costs. If prod was slow the journey
      // fixture says so in a `prod-latency` annotation.
      await expect(title, "the job conversation is missing from the poster's inbox").toBeVisible({ timeout: 60_000 });
      // The swipeable row: innermost element holding both the job title and its Pin/Unpin trail.
      const row = pp.locator("div").filter({ has: title }).filter({ has: pp.getByText(/^(Pin|Unpin)$/) }).last();
      await expect(row.getByText("Pin", { exact: true }), "the conversation started out pinned").toHaveCount(1);
      await swipeRight(pp, title);
      await expect(row.getByText("Unpin", { exact: true }), "a right swipe past the threshold did not pin the conversation").toHaveCount(1, { timeout: 10_000 });
      await expect(pp.getByRole("heading", { name: /Hide this conversation/i }), "the pin swipe opened the archive dialog").toHaveCount(0);
      await assertHealthy(pp, "inbox after pin");
      await journey.milestone(pp, "pinned");
      // Pins are per-device (src/lib/pinnedConversations); swipe back so the shared account is left as found.
      await swipeRight(pp, title);
      await expect(row.getByText("Pin", { exact: true })).toHaveCount(1, { timeout: 10_000 });
    });
  });

  /**
   * A human-paced right swipe on an inbox row (SwipeableConversationRow:
   * framer-motion drag="x", SWIPE_THRESHOLD 90px).
   *
   * journeys-webkit run 36298505707 (2026-09-27, slow rotation): the old
   * gesture read the row box on the frame the list painted and then moved 170px
   * in ~54ms (mouseDown 626117 -> mouseUp 626237 in the trace). WebKit read it
   * as a TAP: no thread_pins write was sent and the poster landed inside the
   * thread (failure-poster.png). So: wait until the row stops moving, drag at
   * finger speed, hold before release, and fail with the real reason if the
   * gesture was taken as a tap.
   */
  async function swipeRight(page: Page, target: Locator) {
    let box = await target.boundingBox();
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(400);
      const next = await target.boundingBox();
      if (box && next && Math.abs(next.x - box.x) < 1 && Math.abs(next.y - box.y) < 1) break;
      box = next;
    }
    expect(box, "the inbox row has no box to swipe").toBeTruthy();
    const y = box!.y + box!.height / 2;
    const x0 = box!.x + 10;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(x0 + i * 15, y);
      await page.waitForTimeout(20);
    }
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(page, "the swipe was read as a tap and opened the conversation").toHaveURL(/\/messages\/?(\?.*)?$/, { timeout: 2_000 });
  }

  /** The in-app location rationale; this journey's helper always says Not now. */
  async function declineLocation(page: Page) {
    const notNow = page.getByRole("button", { name: "Not now" });
    for (let i = 0; i < 3 && (await page.getByRole("button", { name: "Share location" }).isVisible().catch(() => false)); i++) {
      await notNow.first().click();
      await page.waitForTimeout(500);
    }
  }

  /** Open this run's card on a tab and return it. */
  async function card(page: Page, path: "/jobs?tab=posted" | "/jobs?tab=working", tab: "Needs You" | "Scheduled" | "Waiting" | "Done" | "Cancelled", reload = true) {
    if (reload) await page.goto(path);
    await page.waitForTimeout(1_500);
    await declineLocation(page);
    // The card's face is a LINK "Open <title>" to /jobs/:id (MineJobFace, on Posted AND Working cards); the level-2
    // heading this looked for went with the face rebuild (cardChips.cardByTitle; e2e-journeys 41553090940).
    const face = page.getByRole("link", { name: openFaceName(TITLE) });
    // The expected tab first; the job's bucket is recorded when it is elsewhere,
    // because which tab a job sits in is itself something a user relies on.
    const order = [tab, ...(["Needs You", "Scheduled", "Waiting", "Done", "Cancelled"] as const).filter((t) => t !== tab)];
    let found = "";
    for (const t of order) {
      await openStatusTab(page, t);
      if (await appears(face, t === tab ? 15_000 : 5_000)) {
        found = t;
        break;
      }
    }
    expect(found, `${TITLE} is on no ${path} tab`).not.toBe("");
    if (found !== tab) test.info().annotations.push({ type: "bucket", description: `${path}: expected ${tab}, found ${found}` });
    const c = cardByTitle(page, TITLE);
    // OPEN it in place, proved by its "Close <title>" chevron (MineJobFace onCollapse). Clicking the title no longer
    // opens a card: it goes to the job page (owner 2026-10-31).
    const close = c.getByRole("button", { name: `Close ${TITLE}`, exact: true });
    if (await close.isVisible().catch(() => false)) return c;
    if (path === "/jobs?tab=posted") {
      // The face's "More options" opens a Posted card. A face with none (its one button is the stage's own move, such
      // as "Report no-show") stays shut; the caller's findChip reads that face row.
      if (!(await openPostedCard(page, TITLE))) test.info().annotations.push({ type: "card", description: `${path} ${found}: no More options on the face; left shut` });
    } else {
      // A Working face's one button may BE the step ("I'm on my way"), so it is never pressed to open the card: the
      // app's own link opens it in place, in whichever bucket it is (useOpenWorkingDeepLink; JobListPage resolves ?job=).
      await page.goto(`/jobs?tab=working&job=${S.jobId}&open=1`);
      await declineLocation(page);
      await expect(close, `${TITLE}'s Working card did not open from tab=working&job=&open=1`).toBeVisible({ timeout: 45_000 });
      // The ladder ("I'm on my way", "I've arrived", "Mark it done") lives in the open card's tracker
      // (trackerControlsNeedAnExpandedCard). A cancelled card (the expired offer) is off the path and draws none, and a
      // Done card draws none on the Helpr's side by design (trackerMounts.ts appliedCardMountsTracker: accepted, open,
      // in_progress, revision_requested, disputed only; the poster's card keeps it).
      if (found !== "Cancelled" && found !== "Done") await expect(c.locator("[data-job-progress]").first(), `${TITLE}'s open Working card shows no tracker`).toBeVisible({ timeout: 30_000 });
    }
    return c;
  }

  /**
   * TIME TRAVEL ON THIS CHAIN'S OWN STATE. The same account in a SEPARATE
   * context whose browser clock is fixed at `at` (page.clock), for the
   * boundaries that need a funded, hired job — e2e/journeys/time-travel.spec.ts
   * cannot make one, and this chain has one at exactly the right moments. The
   * chain's own pages are never moved. Read-only: nothing is pressed.
   *
   * The stored session expiry is restated against the moved clock, as
   * time-travel.spec.ts's openAt does: with the clock hours ahead supabase-js
   * would refresh on load, and a refresh rotates the token under the chain's
   * own contexts. The server still validates the JWT's real `exp`.
   */
  async function atClock(browser: Browser, who: Session, at: Date, fn: (page: Page) => Promise<void>) {
    const session = { ...who, expires_at: Math.floor(at.getTime() / 1000) + 3600 };
    const ctx = await newUserContext(browser, session, { timezoneId: ZONE });
    try {
      await ctx.clock.setFixedTime(at);
      await fn(await ctx.newPage());
    } finally {
      await ctx.close();
    }
  }

  /** Press a visible control by name, then prove the screen is not an error. */
  async function press(page: Page, scope: ReturnType<Page["locator"]>, name: RegExp, where: string) {
    const deadline = Date.now() + 45_000;
    let btn = (await findChip(page, scope, name, 45_000)) ?? scope.getByRole("button", { name }).first();
    await expect(btn, `${where}: no "${name}" control`).toBeVisible({ timeout: 45_000 });
    /* A CHIP IN THE MORE PANEL CAN VANISH UNDER US. The panel is a Radix
       popover; a card re-render closes it, and the locator findChip returned
       then matches nothing. Run 36298505707 read exactly that as "Tip is on
       the card but DISABLED" (the call log said "element(s) not found").
       isEnabled throws when the element is gone: re-open and re-find it,
       and keep the disabled wait below for a control that is really there. */
    while (Date.now() < deadline) {
      const enabled = await btn.isEnabled({ timeout: 2_000 }).catch(() => null);
      if (enabled) break;
      if (enabled === null) {
        btn = (await findChip(page, scope, name, Math.max(1_000, deadline - Date.now()))) ?? scope.getByRole("button", { name }).first();
      } else {
        await page.waitForTimeout(1_000);
      }
    }
    /* VISIBLE IS NOT PRESSABLE, and on this card the difference is a whole
       product rule. Every step of the helper's ladder renders DISABLED until
       two hours before the start (`JobTracking`'s `isLocked`), and the poster's
       arrival box renders disabled until the helper has marked themselves
       there (`posterConfirmationRung`'s `enabled`). Without this line
       `btn.click()` swallowed both as a bare `locator.click: Timeout 20000ms`
       naming no control and no rule — which is how a 24h-out slot read as a
       broken tracker for a day. Same wait, named. */
    await expect(btn, `${where}: "${name}" is on the card but DISABLED (a lock or an unmet gate, not a missing control)`).toBeEnabled({ timeout: 45_000 });
    await btn.click();
    await page.waitForTimeout(1_000);
    await declineLocation(page);
    await assertHealthy(page, where);
  }

  const j5 = title("do-the-job", "revision");
  test(j5, async ({ browser, request, journey }) => {
    /* THE LADDER UNLOCKS AT START - 2 H, and J2 had to post at least 2 h ahead (the posting notice), so the job is
       posted 125-130 min out (SLOT: 125, rounded UP to 5 min) and On My Way unlocks 5-10 min after J2. When the chain
       gets here sooner, the helper waits for the app's own unlock time ("This button turns on at <time>", JobTracking
       isLocked; the server's helper_mark_on_the_way refuses before it too) instead of failing on a locked button:
       e2e-journeys 41665299005 reached it at 2h 3m out, under "This button turns on at 9:45 AM". The wait is added to
       the budget, never taken out of the steps. */
    const unlockWait = Math.max(0, SLOT.at.getTime() - 2 * 3_600_000 + 15_000 - Date.now());
    test.setTimeout(12 * 60_000 + unlockWait);
    test.skip(filteredOut(j5), "SCENARIO pins another scenario");
    if (S.livePay) skipLivePay(`J5 needs J4's hired, funded job — ${S.livePay}`);
    test.skip(!S.jobId || !S.funded, "needs J4's hired, funded job");
    const hp = journey.track("helper", S.helperPage);
    const pp = journey.track("poster", S.posterPage);

    await test.step("day-of confirm, where the app asks for it", async () => {
      /* THE APP DOES NOT ASK IT TWICE, and this journey is the case where it
         has already been answered.

         `HelperTrackerPanel`'s `gateActive` withholds the ladder and portals
         "I'm still on" into the row only while `helperDayOfConfirmation` is
         null — and that helper counts an accept that itself landed inside the
         job day's 24h window AS the day-before answer ("don't ask the same
         question twice", JobConfirmation). J4 accepts minutes after J2 posts,
         so on every slot this chain can use the answer is already in and the
         row opens straight at "I'm on my way".

         Both branches are kept because which one runs is a product rule, not a
         constant, and the branch that runs is recorded either way. What is
         asserted unconditionally is the thing that actually went wrong: the
         control the row offers must be PRESSABLE, not merely painted. A
         24h-out slot rendered "I'm on my way" disabled under "Actions unlock
         at 9:40 PM on Sep 22" and this assertion passed on it. */
      const c = await card(hp, "/jobs?tab=working", scheduledTab());
      // The Helpr's day-of confirm is "Confirm you'll be at the job" (JobConfirmation HELPER_CONFIRM_LABEL; it shows
      // just "Confirm", the full words are its name) and opens the "Confirm you'll be there" sheet. It was "I'm still
      // on"; e2e-journeys 41653294881 (both legs) saw the open card offer only "Confirm you'll be at the job".
      const stillOn = c.getByRole("button", { name: /^Confirm you'll be at the job$/ }).first();
      const onWay = c.getByRole("button", { name: /I'm on my way/ }).first();
      await expect(stillOn.or(onWay).first(), "the helper card offers neither Confirm you'll be at the job nor I'm on my way").toBeVisible({ timeout: 45_000 });
      await expect(
        stillOn.or(onWay).first(),
        "the helper card's day-of control is painted but disabled — the tracker is locked until two hours before the start (JobTracking's isLocked), so this slot is too far out for the journey to walk",
      ).toBeEnabled({ timeout: 45_000 });
      if (await stillOn.isVisible()) {
        test.info().annotations.push({ type: "path", description: "the day-before prompt was offered and taken" });
        await stillOn.click();
        const yes = hp.getByRole("button", { name: /Yes, I'll be there/i });
        if (await appears(yes, 5_000)) await yes.click();
        /* The POSTER's half of the same control, and it is "I'm still on"
           there too (JobConfirmation's `isOwner` branch). There is no "Confirm
           This Job" button anywhere in `src/`: that string is JobTracking's
           STEP ACTION phrasing for `job_confirmed`, a step the tracker's
           next-step block explicitly skips because JobConfirmation owns it. It
           is pressed when offered rather than required — the poster's window
           is the narrower of the two (`hoursUntilJob > -12` from the job's
           midnight, against the helper's -24), so on an evening job it has
           already closed while the helper's is still open. */
        const pc = await card(pp, "/jobs?tab=posted", scheduledTab());
        const posterStillOn = pc.getByRole("button", { name: /Confirm it's still on/ }).first();
        if (await appears(posterStillOn, 10_000)) {
          await press(pp, pc, /Confirm it's still on/, "poster confirm");
          const py = pp.getByRole("button", { name: /Yes, it's still on/i });
          if (await appears(py, 5_000)) await py.click();
          await assertHealthy(pp, "poster day-of confirm");
        } else {
          test.info().annotations.push({ type: "path", description: "the poster's day-of window (-12h) has closed; helper's (-24h) has not" });
        }
      } else {
        test.info().annotations.push({ type: "path", description: "the accept itself answered the day-of question (helperDayOfConfirmation); the row opens at On My Way" });
      }
      await journey.milestone(hp, "helper-ready-to-go");
    });

    await test.step("helper heads over and arrives; poster confirms arrival", async () => {
      const untilUnlock = SLOT.at.getTime() - 2 * 3_600_000 + 15_000 - Date.now();
      if (untilUnlock > 0) {
        test.info().annotations.push({ type: "unlock-wait", description: `${Math.round(untilUnlock / 1000)}s until On My Way unlocks (start - 2 h)` });
        await hp.waitForTimeout(untilUnlock);
      }
      let c = await card(hp, "/jobs?tab=working", scheduledTab(), untilUnlock > 0);
      await press(hp, c, /I'm on my way/, "on my way");
      // The location rationale on the way: this helper declines here (en-route
      // tracking is optional).
      if (await appears(hp.getByRole("button", { name: "Share location" }), 8_000)) {
        await journey.milestone(hp, "location-rationale");
        await declineLocation(hp);
      }
      await journey.milestone(hp, "on-my-way");
      // ARRIVAL NEEDS A REAL LOCATION AT THE SITE (VN-33, owner: "both required
      // … no fallback"). mark_helper_arrival refuses a missing or far location
      // and writes nothing, so the helper's browser is placed at the job's own
      // coordinates and SHARES its location at the "I've arrived" tap. The
      // poster's confirmation below is the second half of the rule, not a
      // substitute for the first.
      const site = await request.get(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${S.jobId}&select=latitude,longitude`, { headers: rest(S.poster) });
      expect(site.ok(), `reading the job's coordinates: ${site.status()}`).toBe(true);
      const [{ latitude, longitude }] = (await site.json()) as Array<{ latitude: number | null; longitude: number | null }>;
      await hp.context().grantPermissions(["geolocation"]);
      // A job with no coordinates has nothing to measure against and the RPC
      // accepts any real fix; Lafayette stands in for that case.
      const at = { latitude: Number(latitude ?? 30.2241), longitude: Number(longitude ?? -92.0198) };
      await hp.context().setGeolocation(at);
      // DOES THIS BROWSER HAND OUT THE MOCKED POSITION? Asked the way the app
      // asks (JobTracking getLocationOutcome: getCurrentPosition, 15 s,
      // maximumAge 30 s). e2e-journeys 41685221879 (2026-11-03), journeys-webkit:
      // the app's arrival RPC carried no coordinates at all ({p_job_id} only,
      // verdict basis "no_location"), sent 1.5 s after the tap with no explainer
      // shown, so the browser's getCurrentPosition errored at once although
      // grantPermissions + setGeolocation ran 2 s earlier; chromium verified on
      // the same code, and Playwright WebKit on macOS returns the mock in 0-1 ms.
      // When the browser gives no fix, the harness puts the SAME coordinates
      // behind navigator.geolocation for this page and says so; the app's own
      // permission check, getCurrentPosition call, RPC and the server's verdict
      // below are unchanged and still asserted. A browser that DOES give a fix
      // here while the app still sends none is an app bug, and the poll below
      // fails naming it.
      const geoProbe = await hp.evaluate(
        () =>
          new Promise<string>((resolve) =>
            navigator.geolocation.getCurrentPosition(
              (p) => resolve(`fix ${p.coords.latitude},${p.coords.longitude}`),
              (e) => resolve(`error ${e.code} ${e.message}`),
              { timeout: 15_000, maximumAge: 30_000 },
            ),
          ),
      );
      test.info().annotations.push({ type: "geolocation-probe", description: `${test.info().project.name}: ${geoProbe}` });
      if (!geoProbe.startsWith("fix ")) {
        test.info().annotations.push({ type: "geolocation-stub", description: `${test.info().project.name} gave no mocked fix (${geoProbe}); the same coordinates are served from navigator.geolocation on this page` });
        await hp.evaluate(({ latitude: lat, longitude: lng }) => {
          const position = () => ({ coords: { latitude: lat, longitude: lng, accuracy: 10, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() }) as unknown as GeolocationPosition;
          const geo = navigator.geolocation;
          Object.defineProperty(geo, "getCurrentPosition", { configurable: true, value: (ok: PositionCallback) => setTimeout(() => ok(position()), 0) });
          Object.defineProperty(geo, "watchPosition", { configurable: true, value: (ok: PositionCallback) => (setTimeout(() => ok(position()), 0), 1) });
          Object.defineProperty(geo, "clearWatch", { configurable: true, value: () => {} });
        }, at);
      }
      c = await card(hp, "/jobs?tab=working", scheduledTab(), false);
      const arriveBtn = c.getByRole("button", { name: /I've arrived/ }).first();
      await expect(arriveBtn, `arrived: no "I've arrived" control`).toBeVisible({ timeout: 45_000 });
      // Same rule as `press`: painted is not pressable on this rail.
      await expect(arriveBtn, `arrived: "I've arrived" is on the card but DISABLED`).toBeEnabled({ timeout: 45_000 });
      await arriveBtn.click();
      const share = hp.getByRole("button", { name: "Share location" });
      if (await appears(share, 8_000)) await share.click();
      await expect.poll(
        async () => {
          const r = await request.get(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${S.jobId}&select=helper_arrival_verified_at`, { headers: rest(S.poster) });
          return r.ok() ? Boolean(((await r.json()) as Array<{ helper_arrival_verified_at: string | null }>)[0]?.helper_arrival_verified_at) : false;
        },
        { timeout: 45_000, message: `the arrival was never server-verified (this browser's own geolocation probe: ${geoProbe})` },
      ).toBe(true);
      await assertHealthy(hp, "arrived");
      await journey.milestone(hp, "arrived-gps");
      c = await card(pp, "/jobs?tab=posted", "Needs You");
      await press(pp, c, /Confirm they've arrived/, "poster confirms arrival");
      await journey.milestone(pp, "poster-confirmed-arrival");
    });

    await test.step("helper works the job: before photo, start, after photo, request payout", async () => {
      // The card shows ONE next thing at a time; follow it the way a helper does.
      // Harness concession (prod-lifecycle's): the payout request unlocks 30
      // minutes after work started — COALESCE(poster_confirmed_working_at,
      // helper_arrived_at) — so the poster's working stamp is backdated rather
      // than waited on. helper_arrived_at itself can no longer be backdated:
      // only mark_helper_arrival writes it (20260915044137).
      {
        // Named column with the representation (20260915045110): bare
        // `return=representation` is `RETURNING *` and is refused.
        const r = await request.patch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${S.jobId}&select=id`, {
          headers: rest(S.poster, { Prefer: "return=representation" }),
          data: { poster_confirmed_working_at: new Date(Date.now() - 40 * 60_000).toISOString() },
        });
        expect(r.ok(), `backdating poster_confirmed_working_at: ${r.status()} ${await r.text()}`).toBe(true);
      }
      const seen: string[] = [];
      /* The "Mark this job complete?" confirm (JobTracking's BrandConfirmDialog, role alertdialog; its button reads
         "Mark it done", owner 2026-09-14; was "Yes, I'm Done"), taken the way the helper does. */
      const confirmDone = async () => {
        const yes = hp.getByRole("alertdialog").getByRole("button", { name: "Mark it done", exact: true });
        await expect(yes, "Mark it done opened no confirmation").toBeVisible({ timeout: 15_000 });
        await journey.milestone(hp, "request-payout-confirm");
        await yes.click();
        // The done write asks for location on its way out (JobTracking's
        // updateStatus → getLocation), and "Not now" is deliberately NOT
        // remembered — usePermissionRationale only marks a kind confirmed
        // when the person says yes — so the rationale comes back here even
        // though Start working already declined it once. e2e-journeys
        // 34927100318 (2026-09-15) left that dialog open: every button had been pressed,
        // `helper_completed_at` was never written, and the failure shot shows
        // the "Location" alertdialog still up. Answer it, the same way the
        // helper does everywhere else in this journey.
        await hp.getByRole("button", { name: "Share location" }).waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
        await declineLocation(hp);
        await expect(yes).toBeHidden({ timeout: 30_000 });
      };
      for (let i = 0; i < 8; i++) {
        const c = await card(hp, "/jobs?tab=working", "Needs You");
        // "Before photo" / "After photo" — the PhotoProofCaptureChip labels.
        // These read "Add a before photo" / "Add an after photo" until
        // 2026-09-21, which is PhotoProofStep's title; that panel has ZERO call
        // sites in src/, so this loop was watching for words nothing renders.
        // The same stale pair had already cost the production money loop a
        // 30-second timeout that read like a broken completion flow. Guarded
        // now by src/test/e2eExactLocatorsMatchRealCopy.test.ts.
        // PHOTO FIRST (owner 2026-10-08, primaryPhotoAsk): on a one-Helpr job the owed photo IS the row's primary,
        // a JobStepPrimaryButton named "Take before photo" / "Take after photo" (photoPrimaryLabel), so the exact
        // text "Before photo" is not on the card at all then; the chip form is "Before photo — add the before photo
        // for this job". Either, as a BUTTON; once a photo exists the chip reads "Before (1)" and neither matches.
        // This job asks for proof: J2 never turns require_photo_proof off (photoProofRequired defaults true).
        const before = c.getByRole("button", { name: /^(?:Take )?before photo\b/i }).first();
        const after = c.getByRole("button", { name: /^(?:Take )?after photo\b/i }).first();
        const start = c.getByRole("button", { name: /^Start working$/ });
        // "Mark it done" (owner, 2026-09-14; was "Request My Payout"). Since
        // VN-21 the tracker's Done CTA is the card's ONE primary and the
        // same-label PayoutPrimary stands down, so there is one; `.first()`
        // stays as a guard. It opens the "Mark This Job Complete?"
        // confirmation this step expects (its button reads "Mark it done",
        // owner 2026-09-14; was "Yes, I'm Done").
        const payout = c.getByRole("button", { name: /^Mark it done$/ }).first();
        await expect(before.or(after).or(start).or(payout).first(), `helper card offers no next step (so far: ${seen.join(" > ")})`).toBeVisible({ timeout: 45_000 });
        if (await before.isVisible() || await after.isVisible()) {
          const label = (await before.isVisible()) ? "Before" : "After";
          seen.push(`${label} photo`);
          /* THE CHIP IS THE TRIGGER — there is no "Add photo" button.
             That was `PhotoProofStep`'s full-width button, the same removed
             panel the two stale `getByText` literals above were fixed for on
             2026-09-21; only half the locator was corrected. The card renders
             `PhotoProofCaptureChip` in the action row, and the chip's own
             `onClick` opens the dialog (PhotoProof, `chip` branch). Its
             accessible name is "<label> — add the <type> photo for this job",
             so it is matched by prefix, and it stops matching entirely once a
             photo exists (the label becomes "Before (1)"). */
          await (label === "Before" ? before : after).click();
          const dialog = hp.getByRole("dialog").filter({ hasText: `${label} photos` });
          await expect(dialog).toBeVisible();
          await dialog.locator('input[type="file"]').setInputFiles(join(S.fileDir, "job-photo.png"));
          await dialog.getByRole("button", { name: "Upload" }).click();
          await expect(dialog, `${label} photo dialog never closed`).toBeHidden({ timeout: 45_000 });
          await expect(
            label === "Before" ? before : after,
            `the ${label.toLowerCase()} photo ask is still on the card 30s after the upload dialog closed`,
          ).toBeHidden({ timeout: 30_000 });
          await journey.milestone(hp, `${label.toLowerCase()}-photo-uploaded`);
          /* AFTER PHOTOS, THEN DONE IN ONE STEP (owner 11-01, HelperPhotoAsk afterThenDone): finishing the after-photo
             upload at the Working step asks the tracker for Mark done, whose confirmation opens by itself. Take it
             there, as the helper does; when it does not open (a gate still closed) the loop reloads and finds the
             card's own next step. */
          if (label === "After" && (await appears(hp.getByRole("alertdialog").getByRole("button", { name: "Mark it done", exact: true }), 15_000))) {
            seen.push("Mark it done (after the after photo)");
            await confirmDone();
            break;
          }
          await assertHealthy(hp, `${label} photo`);
        } else if (await start.isVisible()) {
          seen.push("Start working");
          await start.click();
          // Start working asks for location while it saves; decline, then let the save land.
          await hp.getByRole("button", { name: "Share location" }).waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
          await declineLocation(hp);
          await expect(c.getByText(/Saving your update/), "Start working never finished saving").toBeHidden({ timeout: 45_000 });
          await expect(c.getByRole("button", { name: /^Start working$/ }), "Start working did not advance the tracker").toBeHidden({ timeout: 45_000 });
          await assertHealthy(hp, "start working");
          await journey.milestone(hp, "working");
        } else {
          seen.push("Mark it done");
          const payoutButtons = await c.getByRole("button", { name: /^Mark it done$/ }).count();
          test.info().annotations.push({ type: "payout-cta-count", description: String(payoutButtons) });
          await payout.click();
          await confirmDone();
          break;
        }
      }
      test.info().annotations.push({ type: "helper-path", description: seen.join(" > ") });
      await expect.poll(async () => Boolean((await readJob(request, S.poster, S.jobId!)).helper_completed_at), { timeout: 30_000, message: `completion never recorded (path: ${seen.join(" > ")})` }).toBe(true);
      /* THE SUBMISSION MOVES THE CARD, so the sentence has to be looked for
         where the card now is. `appliedActivityBucket` files an in-progress job
         with `helper_completed_at` and no `poster_completed_at` under WAITING
         ("waiting on the other party by definition"), and the sentence lives
         inside that card's `SubmittedStep`. This used to be a page-level
         `getByText` on whatever tab the loop happened to leave open, which
         after the move renders the job nowhere at all — "element(s) not found",
         reading as missing copy on a job that had completed perfectly. */
      const submitted = await card(hp, "/jobs?tab=working", "Waiting");
      await expect(
        submitted.getByText(/Waiting for the person who posted this job|Marked complete/).first(),
        "the helper's card does not say the submission is with the poster",
      ).toBeVisible({ timeout: 45_000 });
      await journey.milestone(hp, "submitted");
    });

    /*
     * Q2000: SUBMITTED AT 375. The test accounts hold no job in this state
     * between runs (helper_completed_at set, poster not yet answered), so a
     * read-only pass can never look at SubmittedStep's copy at the narrowest
     * phone width. This chain is the one moment such a job exists, on a
     * test-owned is_seed row, so the look is taken here: the Helpr's Waiting
     * card in a fresh 375 x 812 context, the page and every element in the
     * card inside the viewport (a scrolling strip excepted), and a milestone
     * shot for a person to look at (review:record).
     */
    await test.step("the submitted card's copy fits at 375 (Q2000)", async () => {
      const ctx = await newUserContext(browser, S.helper, { rotation: { ...rotation, device: "phone-375" }, timezoneId: ZONE });
      try {
        const page = await ctx.newPage();
        const c = await card(page, "/jobs?tab=working", "Waiting");
        await expect(
          c.getByText(/Waiting for the person who posted this job|Marked complete/).first(),
          "the 375 card does not say the submission is with the poster",
        ).toBeVisible({ timeout: 45_000 });
        const fit = await c.evaluate((root) => {
          const vw = document.documentElement.clientWidth;
          const scrolls = (el: Element | null): boolean => {
            for (let e = el; e && e !== root.parentElement; e = e.parentElement) {
              const ox = getComputedStyle(e).overflowX;
              if (ox === "auto" || ox === "scroll") return true;
            }
            return false;
          };
          const out: string[] = [];
          for (const el of Array.from(root.querySelectorAll("*"))) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if ((r.left < -0.5 || r.right > vw + 0.5) && !scrolls(el.parentElement)) {
              out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}" ${Math.round(r.left)}-${Math.round(r.right)}`);
            }
          }
          return { vw, sw: document.documentElement.scrollWidth, out: out.slice(0, 8) };
        });
        test.info().annotations.push({ type: "submitted-375", description: JSON.stringify(fit) });
        expect(fit.vw, "the 375 context is not 375 wide").toBe(375);
        expect(fit.sw, "the page scrolls sideways at 375 with the submitted card open").toBeLessThanOrEqual(fit.vw);
        expect(fit.out, "parts of the submitted card fall outside the 375 viewport").toEqual([]);
        await c.scrollIntoViewIfNeeded();
        await journey.milestone(page, "submitted-375");
      } finally {
        await ctx.close();
      }
    });

    /*
     * TIME TRAVEL: THE REVIEW WINDOW (was time-travel.spec.ts's "UNCOVERED:
     * Review window open → auto-release" placeholder, which could never run:
     * it needs an escrow job the Helpr has marked done, and this is that job,
     * at that moment). SubmittedStep counts APPROVAL_WINDOW_HOURS (24h) down
     * from helper_completed_at, unless the poster releases instantly
     * (profiles.auto_release_on_complete), when a 24h clock would be a lie and
     * none is drawn. NOTHING RELEASES ON A TIMER (owner 2026-10-23, a53ccb8700):
     * past the window the card says Helpr support is stepping in and the payment
     * stays held; it used to say "completing automatically". The flag is read
     * the way the card reads it, as the Helpr; the expectation follows it both ways.
     */
    await test.step("time travel: the Helpr's review window runs out and Helpr support steps in", async () => {
      const job = await readJob(request, S.poster, S.jobId!);
      const end = Date.parse(job.helper_completed_at) + 24 * 3_600_000;
      const flag = await request.get(
        `${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${S.poster.user.id}&select=auto_release_on_complete`,
        { headers: rest(S.helper) },
      );
      const instant = flag.ok() && Boolean(((await flag.json()) as Array<{ auto_release_on_complete?: boolean }>)[0]?.auto_release_on_complete);
      test.info().annotations.push({ type: "poster-instant-release", description: String(instant) });
      await atClock(browser, S.helper, new Date(end - 90_000), async (page) => {
        const c = await card(page, "/jobs?tab=working", "Waiting");
        if (instant) {
          await expect(c.getByText(/They approve instantly/).first()).toBeVisible({ timeout: 45_000 });
          await expect(c.getByText(/remaining$/), "an instant-release poster's card draws a 24h countdown").toHaveCount(0);
        } else {
          await expect(c.getByText("1m remaining").first(), "90s before the 24h mark the card does not read 1m remaining").toBeVisible({ timeout: 45_000 });
          // SubmittedStep's DeadlineCountdown consequenceText.
          await expect(c.getByText("for them to answer. After that, Helpr support steps in.").first()).toBeVisible();
        }
        await assertHealthy(page, "review window 90s before it closes");
        await journey.milestone(page, "tt-review-window-1m-left");
      });
      await atClock(browser, S.helper, new Date(end + 60_000), async (page) => {
        const c = await card(page, "/jobs?tab=working", "Waiting");
        if (instant) {
          await expect(c.getByText(/They approve instantly/).first()).toBeVisible({ timeout: 45_000 });
          await expect(c.getByText(/Helpr support is stepping in/), "an instant-release poster's card says the 24h window ran out").toHaveCount(0);
        } else {
          // SubmittedStep's DeadlineCountdown expiredText.
          await expect(
            c.getByText("24 hours passed — Helpr support is stepping in. Your payment stays held.").first(),
            "past the 24h mark the card does not say Helpr support is stepping in with the payment held",
          ).toBeVisible({ timeout: 45_000 });
        }
        await assertHealthy(page, "review window a minute after it closed");
        await journey.milestone(page, "tt-review-window-closed");
      });
    });

    await test.step("poster requests a revision", async () => {
      /* THE REVISION ASK LIVES BEHIND APPROVE, NOT BESIDE IT.
         The poster's in-progress card offers one completion control, the
         "Approve" chip (`InProgressStep`), and it opens `CompletionChoiceSheet`
         — two paths, "All Done — Looks Great!" and "I Need Something Fixed
         First". There is no "Request Revision" button on the card.
         REPORTED, NOT TOUCHED: the "Request Revision" dialog this step used to
         drive still exists in `ActivityDialogs.tsx`, and `Activity.tsx` still
         threads `onRevision` down through PostedJobsTab → PostedJobCard to
         reach it — but `onRevision(` has ZERO call sites in `src/`, so nothing
         can open it. The spec was waiting 45s on a control no code path
         renders, and its failure read as a missing product feature. */
      const c = await card(pp, "/jobs?tab=posted", "Needs You");
      // The card's "Approve and release" (posterFaceAction "approve", InProgressStep's chip; releaseCopy RELEASE_ACTION)
      // OPENS CompletionChoiceSheet and releases nothing: the sheet's own "Approve and release $N" is the release, and
      // it is portaled outside the card, so `press`'s card-scoped lookup cannot reach it. Named by its words, not /^Approve\b/ (the face button is "Approve and release"; the open card's chip "Approve and release: accept the work ..."),
      // so the press names the one control that opens the choice.
      await press(pp, c, /^Approve and release\b/, "open the completion choice");
      const sheet = pp.getByRole("dialog").filter({ hasText: "Something's not right" });
      await expect(sheet, "Approve did not open the two-path completion sheet").toBeVisible({ timeout: 20_000 });
      await sheet.getByRole("button", { name: /Something's not right/ }).click();
      await pp.getByRole("textbox", { name: "Describe what needs to be redone" }).first().fill(`Journey ${RUN}: please redo the corner.`);
      await journey.milestone(pp, "revision-sheet");
      await pp.getByRole("button", { name: /^Send to / }).click();
      await expect.poll(async () => (await readJob(request, S.poster, S.jobId!)).status, { timeout: 30_000 }).toBe("revision_requested");
      await journey.milestone(pp, "revision-requested");
    });

    await test.step("helper sees the note and resubmits", async () => {
      const c = await card(hp, "/jobs?tab=working", "Needs You");
      await expect(c.getByText(`Journey ${RUN}: please redo the corner.`), "the helper never sees the revision note").toBeVisible({ timeout: 45_000 });
      await press(hp, c, /I'll fix it/, "acknowledge revision");
      const c2 = await card(hp, "/jobs?tab=working", "Needs You", false);
      await press(hp, c2, /Mark fixed/, "mark fixed");
      const yes = hp.getByRole("dialog").getByRole("button", { name: /Mark fixed|Yes|Confirm/ }).last();
      if (await appears(yes, 5_000)) await yes.click();
      await journey.milestone(hp, "resubmitted");
    });

    await test.step("poster approves and releases the payment", async () => {
      const c = await card(pp, "/jobs?tab=posted", "Needs You");
      /* The SAME two-path sheet as the revision step, taken the other way.
         This step used to press Approve and then look for a dialog headed
         "Release the payment?" — which is `DisputedStep`'s confirm, on the
         admin/dispute path, and never renders here. When it did not appear the
         step simply moved on with the sheet still open and nothing released,
         and the failure surfaced 90 seconds later as "release never settled",
         which reads as a broken payout rather than an unclicked button. */
      await press(pp, c, /^Approve and release\b/, "approve");
      const sheet = pp.getByRole("dialog").filter({ hasText: /Approve and release/ });
      await expect(sheet, "Approve did not open the two-path completion sheet").toBeVisible({ timeout: 20_000 });
      await journey.milestone(pp, "release-confirm");
      await sheet.getByRole("button", { name: /^Approve and release/ }).click();
      await expect
        .poll(async () => (await readJob(request, S.poster, S.jobId!)).payment_status, { timeout: 90_000, message: "release never settled" })
        .toMatch(/^(payout_pending|released)$/);
      await assertHealthy(pp, "after release");
      await journey.milestone(pp, "released");
    });

    await test.step("poster reviews the helper and tips", async () => {
      const c = await card(pp, "/jobs?tab=posted", "Done");
      /* The review sheet is the "Job done" moment (boards 35/36, 3385de3c8a): ReviewForm's one ReviewQuestionCard
         asks "How did <first name> do?" (the poster rating the Helpr). "Your overall experience" went with the old form. */
      const review = pp.getByRole("dialog").filter({ hasText: /How did .+ do\?/ });
      /* `^Review\b`, not `^Review$`. Every chip in a job step row composes its
         accessible name as "<label> — <ariaLabel>" (JobActionRow's
         composeAccessibleName), so the Done card's chips are named
         "Review — leave a review for Hallie H." and "Tip Hallie H." — and an
         anchored `$` matched neither. `\b` still refuses "Reviewed — …" and
         "Tipped — …", which is the distinction that matters here. */
      /* A SHUT Done card's face button is "Leave a review" (posterFaceAction done_review_open / done_both_open), and the
         card stays shut (its face has no "More options": openPostedCard). The open card's chip is "Review — leave a
         review for <name>" (CompletedStep). Either one; `\b` still refuses "Reviewed". */
      if (!(await review.isVisible().catch(() => false))) await press(pp, c, /^(?:Leave a review|Review)\b/, "poster review");
      await expect(review).toBeVisible({ timeout: 30_000 });
      await review.getByRole("radio", { name: /5/ }).or(review.getByRole("button", { name: /5 stars?/i })).first().click();
      await review.getByRole("textbox").first().fill(`Journey ${RUN}: great work.`);
      await journey.milestone(pp, "poster-review");
      await review.getByRole("button", { name: /Submit|Post Review|Send/ }).last().click();
      /* A 5-STAR REVIEW ASKS FOR A TIP FIRST, when the Helpr can take one (ReviewForm: rating === 5 && canTip &&
         takesTips !== false opens "Send <name> a tip?" and keeps the review open behind it). "No thanks" closes both;
         the tip itself is taken below from the card's own Tip, so the two tip surfaces are not double-counted. */
      const tipAsk = pp.getByRole("dialog").filter({ hasText: /Send .+ a tip\?/ }).filter({ has: pp.getByRole("button", { name: "No thanks", exact: true }) });
      if (await appears(tipAsk, 5_000)) {
        test.info().annotations.push({ type: "path", description: "the 5-star review offered a tip; declined here, tipped from the card" });
        await journey.milestone(pp, "review-tip-ask");
        await tipAsk.getByRole("button", { name: "No thanks", exact: true }).click();
      }
      await expect(review).toBeHidden({ timeout: 30_000 });
      /* RELOAD UNTIL THE BADGE LANDS, not once. The chip flips on
         `completedJobMeta[job.id].reviewed`, which `useActivityData` builds
         from a SEPARATE `reviews` query keyed on the completed job ids — so it
         does not move with the dialog closing, and a single reload can paint
         the pre-review chip before that query has come back. Measured
         2026-09-22 on a real released job: the row was in `reviews` at
         05:02:40 and one reload still drew "Review"; the next reload drew
         "Reviewed". Polling the reload asserts the same fact without asserting
         a refresh speed nobody promised.
         EACH RELOAD WAITS for the chip; it does not take one instant count().
         The badge is drawn by the DETAIL query, which is issued only after the
         core list lands, and card() returns as soon as the heading is on
         screen. An instant count therefore sampled the pre-detail "Review" on
         a slow (drops-profile) reload: nightly-red #1719, run 36164148002,
         90s of reloads, 0 every time. The app half of that failure (the
         review write never told the persisted cache, so a reload could
         repaint "Review" for up to 60s) is fixed in
         src/lib/reviewActivityCache.ts, guarded by
         src/test/reviewWritesUpdateActivityCache.test.ts. */
      /* A SHUT CARD SAYS IT IN ITS STATE, NOT ITS WORDS. Once reviewed, the face's button moves on to "Tip <name>"
         (posterFaceAction done_tip_open), which has no "More options", so card() leaves the card shut and the
         "See your review" chip (inside the open card's More; "Reviewed" until F278, 11-10) is not on screen. The shut card's line USED to read "Reviewed —
         tip still open"; since A3-15 (e8199c6fba, owner 11-01 "next step everywhere") PosterStatusStrip draws the
         shared next step there instead, which on a Done card is "Finished <when>" (jobProgressState), and the strip
         keeps the line's id as data-job-status-strip. So the reviewed fact is read three ways, each from the same
         completedJobMeta[job.id].reviewed: (1) the shut face: data-job-status-strip="done_tip_open" (reviewed, tip
         open; an unreviewed job past its window is done_tip_open_review_closed, which also shows Tip), the face
         button "Tip <name>", and no "Leave a review"; (2) the old "Reviewed" line; (3) the "See your review" chip on an open
         card (a face whose Tip is not offered shows "More options", and card() opens it). e2e-journeys 41713592858,
         41685221879 and 41674087580 (chromium): the face read "Tip Hallie" and "Finished Tue 2:58 PM", and the old
         line-or-chip poll found 0 for 120 s on a job whose review had landed. */
      await expect
        .poll(
          async () => {
            const done = await card(pp, "/jobs?tab=posted", "Done");
            // (3) an open card's chip
            if (await findChip(pp, done, /^See your review\b/, 3_000)) return 1;
            // (1) the shut face since A3-15: the strip's id, the Tip on the face, and no review offered
            const reviewedFace = done.locator('[data-job-status-strip="done_tip_open"]').first();
            if (await reviewedFace.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false)) {
              const tipOnFace = (await findChip(pp, done, /^Tip\b/, 5_000)) !== null;
              const reviewStillOffered = await done.getByRole("button", { name: /^Leave a review\b/ }).filter({ visible: true }).count();
              return tipOnFace && reviewStillOffered === 0 ? 1 : 0;
            }
            // (2) the old line
            const line = done.getByText(/^Reviewed\b/).first();
            return (await line.waitFor({ state: "visible", timeout: 5_000 }).then(() => true, () => false)) ? 1 : 0;
          },
          { timeout: 120_000, message: "the poster's card never showed the Reviewed badge after the review was submitted" },
        )
        .toBeGreaterThan(0);
      const c2 = await card(pp, "/jobs?tab=posted", "Done", false);
      /* The Tip is offered only when the Helpr can take it (useHelprTakesTips: get_safe_profiles.is_payout_ready, AND
         is_id_verified while identity_check is on). Otherwise the card shows tipsNotReadyLine instead: that is the
         shared Helpr test account's setup, not a defect this step may step around. */
      const notReady = c2.getByTestId("tips-not-ready");
      if (await notReady.isVisible().catch(() => false)) {
        throw new Error(`tip: the card offers no Tip and says "${(await notReady.innerText()).trim()}" — the shared Helpr test account is not tip-ready (payout setup, or ID verification while identity_check is on). Account setup, not a test or app fix.`);
      }
      await press(pp, c2, /^Tip\b/, "tip");
      await journey.milestone(pp, "tip-sheet");
    });

    await test.step("helper reviews the poster", async () => {
      const c = await card(hp, "/jobs?tab=working", "Done");
      await press(hp, c, /^Leave a review for/i, "helper review");
      // ReviewForm rating the poster asks "How was working for <first name>?" (ReviewQuestionCard).
      const review = hp.getByRole("dialog").filter({ hasText: /How was working for .+\?/ });
      await expect(review).toBeVisible({ timeout: 30_000 });
      await review.getByRole("radio", { name: /5/ }).or(review.getByRole("button", { name: /5 stars?/i })).first().click();
      await review.getByRole("textbox").first().fill(`Journey ${RUN}: clear instructions.`);
      await review.getByRole("button", { name: /Submit|Post Review|Send/ }).last().click();
      await expect(review).toBeHidden({ timeout: 30_000 });
      await journey.milestone(hp, "helper-review");
    });
  });
});
