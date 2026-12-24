/**
 * WHAT THE PLACEHOLDER RESERVES MUST BE WHAT ARRIVES — the class check for the
 * second half of the owner's 2026-09-21 report: "check into jobs exhaustivly
 * bc it stills jumps really bad and takes long to load."
 *
 * ── WHY CLS COULD NOT SEE IT, AND WHY THIS FILE EXISTS ───────────────────
 * Measured on /jobs at 375 against prod: CLS 0.0000 across ZERO
 * layout-shift entries, while every card on the page moved up to 195px the
 * instant the data landed. That is not a bug in the measurement — the Layout
 * Instability API scores elements that were in the previous frame and MOVED,
 * and a skeleton→content swap REMOVES one subtree and INSERTS another. A page
 * can jump as hard as you like and score a perfect CLS.
 *
 * So the jump is measured the only way it can be: the placeholder's row box
 * and the real row's box, in the same run, on the same page, with the list
 * response held back long enough to capture the first one.
 *
 * ── MEASURED, before → after (prod Supabase, this checkout's local build,
 *    Chromium at 375, helper-e2e / poster-e2e, 2026-09-21) ─────────────────
 *
 *   /jobs   row height   220px → 150px   (real 151px)   jump -81px → -1px
 *              row pitch    230px → 162px   (real 163px)
 *              first card y   95px → 138px  (real 138px)   jump +43px →  0px
 *              4th card y    785px → 624px  (real 627px)   jump -195px → -3px
 *
 *   Q700 (2026-09-27): /jobs placeholder 150px → 130px (one meta line), real
 *              shapes 131px x8 / 151px x7, nearest 131px, jump 1px.
 *
 *   /posts  first card y   95px → 138px  (real 202px)   jump +107px → +64px
 *              row height   106px → the shared card (expected 150px against a
 *                           real 151px, NOT re-measured — see the note below)
 *
 * The /jobs numbers come from two fixes: `ApplicationCardSkeleton` now
 * draws the collapsed card's two blocks instead of six bone rows and a footer
 * button, and `ActivityPageSkeleton` reserves the status-tab line that the
 * page header (PostsHeader / JobsHeader) renders on phone when the row is
 * open (and uses the lists' own `space-y-list` (12px), not `space-y-2.5`).
 *
 * The /posts row height came from one more: `ActivityCardSkeleton` stopped
 * being a hand-drawn box and became the same shell-derived drawing. (Both
 * were later replaced by the MineJobFace placeholder, Q833, and removed.)
 *
 * ── WHAT THIS DOES NOT CLAIM ─────────────────────────────────────────────
 * `scripts/check-loading-state-shape.mjs` is the repo's own check for this
 * class, and it reads COMMITTED evidence
 * (`docs/audit/loading-states/measurements.json`) produced by a full sweep of
 * every route. That evidence is now STALE for /jobs — it still records the
 * pre-fix `row 206px → 154px`, and its baseline entry with it. Re-running the
 * whole sweep needs the browser lock for every route and both personas, so it
 * is filed in docs/OPEN.md rather than half-done here. This spec is the live
 * repro of the two surfaces the owner named, which the committed evidence
 * cannot be until that sweep runs.
 *
 * Read-only against prod: navigates, delays the page's own route chunks on
 * the wire (this build's files, not prod's), writes nothing.
 *
 * Run:
 *   PLAYWRIGHT_WEB_SERVER=1 npx playwright test --project=prod-audit \
 *     activity-loading-reserve
 */
// SHOWN ABLE TO FAIL: each fix, reverted, brings its own number back.
// The placeholder button bone's own height CLASS (Q833; it was the old card's money bone, whose mutation once
// SURVIVED because an appended duplicate `style` prop changed the source text and nothing else). Mutating the class
// moves the real box: h-11 -> 96px takes the placeholder row 197px -> ~249px, far outside the 8px budget.
// @mutate src/components/ui/skeletons/ApplicationCardSkeleton.tsx | <Skeleton className={`${B.button} h-11`} /> | <Skeleton className={`${B.button} h-[96px]`} />
// Q833: /jobs and /posts draw the MineJobFace placeholder; take the face out (the old collapsed card it replaced
// was 130px against 197px cards on prod, and was removed 11-03) and every surface jumps again.
// @mutate src/components/ui/skeletons/ApplicationCardSkeleton.tsx | return <MineFaceSkeleton tracker={tracker} address={address} title={title} />; | return <div className={JOB_CARD_SHELL_FRAME} aria-hidden />;
// Re-pointed 2026-10-19 (Q2205): the old My Posts / My Jobs placeholder (ActivityPageSkeleton) and its folded
// tab-row reservation went with those screens. Jobs > Posted / Working always show the four status boxes, and the
// placeholder (JobsSectionSkeleton) must reserve them: without the bones the list starts ~76px high.
// @mutate src/components/JobsSectionSkeleton.tsx |       {header}\n      <StatusBoxBones />\n | {header}\n
// The gap assertion, shown able to fail (it was the pitch assertion until
// 2026-09-26; see "THE GAP WITHIN A LIST" below). `space-y-8` and not the real
// regression it guards (`space-y-2.5`, the 10px gap this fix replaced with the
// lists' own 12px): 10 vs 12 is a 2px gap error, INSIDE the 8px budget by
// design — a gap that close is not a visible step on its own, it is an error
// that compounds, and the row-height and first-y assertions are what hold the
// surface. The mutation therefore proves the assertion is live, at a size that
// is genuinely out of budget.
// @mutate src/components/JobsSectionSkeleton.tsx | pb-0 space-y-list" aria-hidden | pb-0 space-y-8" aria-hidden

import { test, expect, type Browser, type Page, type TestInfo } from "../prodTest";
import { getSession, type Session } from "./harness";
import { AUTH_STORAGE_KEY } from "../journeys/fixtures";
import { WORKING_CHIPS } from "../../src/lib/activityBuckets";

/**
 * How far a placeholder row may differ from the row that replaces it.
 *
 * 8px, the same number `scripts/check-loading-state-shape.mjs` uses and for
 * the same reason (ROW_BUDGET: a row whose content wraps genuinely cannot be
 * predicted, and sub-pixel rounding costs a pixel either way). Imported as a
 * literal rather than from that module because it is a `.mjs` script with its
 * own prod-evidence dependencies; `src/test/` has no copy to share.
 */
const ROW_BUDGET = 8;

/**
 * How far the FIRST row may start from where the real first row starts.
 *
 * Looser than ROW_BUDGET on purpose, and declared per surface below rather
 * than shared: this is everything ABOVE the list — the title card, the tab
 * line, and on a grouped list the section heading — and a section heading the
 * placeholder cannot know about is a legitimate offset, not a lie about a row.
 */
const OFFSET_BUDGET = 8;

/*
 * THE /posts PIN IS GONE (2026-09-21, later the same night).
 *
 * It read `POSTED_ROW_PIN = 106` — the measured height of `ActivityCardSkeleton`
 * (src/components/SkeletonLoaders.tsx), a hand-drawn `rounded-ds-md p-4` box
 * with no frame, no category rail and no category tab, standing in for a real
 * 151px PostedJobCard. The pin existed because fixing it meant touching a
 * component shared with Activity's posted Suspense fallback.
 *
 * Both call sites then rendered `CollapsedActivityCardSkeleton` (removed 11-03, Q833) — the same
 * shell-derived drawing /jobs took, because PostedJobCard and AppliedJobCard
 * are the same JobCardShell at the same 151px. So /posts is held to the same
 * ROW_BUDGET every other surface is, and the pin would now be a ceiling the
 * surface has legitimately risen through rather than a floor it must not fall
 * below.
 *
 * NOT RE-MEASURED IN A BROWSER BY THE LANE THAT MADE THIS CHANGE — another lane
 * held the browser lock for a journey run. The expected number is /jobs'
 * own, since it is now literally the same component: placeholder 150px against
 * a real 151px row. Running this spec is the confirmation, and it is filed in
 * docs/OPEN.md.
 */

interface Surface {
  name: string;
  url: string;
  as: "poster" | "helper";
  /**
   * The page's own route chunks. Holding them on a WARM reload opens the
   * capture window: the route's Suspense fallback (ActivityRouteSkeleton)
   * draws the card placeholders while the cache already knows the list. See
   * "WHICH FRAME HAS CARD PLACEHOLDERS" below.
   */
  chunk: RegExp;
  /**
   * Declared expected row height, when the surface is knowingly below budget.
   * No surface sets it today — /posts was the last, and its placeholder is
   * now the shared shell-derived card. Kept because the next surface found
   * below budget needs a way to record the measurement rather than exempt it.
   */
  pinnedRow?: number;
  /** Why the first row legitimately starts somewhere else. */
  offsetNote?: string;
  offsetBudget?: number;
  /**
   * The phone status-tab row is OPEN on this URL (a non-default `?filter=`),
   * so the loaded header draws it and ActivityPageSkeleton must reserve it
   * (`tabRowOpens`). Asserted on the loaded page, so the surface cannot go
   * quietly vacuous if the header stops opening the row.
   */
  /** The loaded page must show the status boxes (Jobs > Posted / Working, 2026-10-19; one per WORKING_CHIPS; All carries
   *  data-status-all instead), whose bones the placeholder reserves. */
  statusBoxes?: boolean;
  /**
   * A MEASURED row jump this surface is knowingly over ROW_BUDGET by, with the
   * open item that owns it. Not an exemption: the jump must stay within one
   * pixel of this number in BOTH directions, so a regression is red and so is
   * a fix that leaves the number stale (lower it in the same commit).
   */
  rowJump?: { px: number; owner: string };
}

const SURFACES: Surface[] = [
  {
    name: "jobs",
    url: "/jobs?tab=working",
    as: "helper",
    chunk: /\/assets\/(JobsSection|JobListPage)-[^/]+\.js(\?|$)/,
    /* Q833 (2026-11-03): the Working cards are MineJobFace, and the placeholder draws the face
       (MineFaceSkeleton, 197px at 375 with the 8-step bar), with the first bucket's heading on this
       default "All" view. The Q700 21px pin went with the old 130px card. Prod before (Builder 30,
       11-03, helper-e2e at 375): placeholder 130px x4 first-y 174, real 209/198/209/166/166/225px
       first-y 227. After (Builder 35, 11-03, read-only, writes aborted): All draws the hired card with its
       street address line, 209px x4 first-y 210, against real 209/198/209/166/166/225 first-y 211; the
       "See all" button no longer makes the heading row 44px (ActivityBucketGroups min-h-7 + -my-2). */
  },
  /* THE TAB-ROW RESERVATION (2026-09-26). The two surfaces above open on the
     DEFAULT filter, where the phone tab row starts folded (owner, 2026-09-25)
     and `tabRowOpens` is false in the skeleton — so removing the reservation
     (`{false && (`, the @mutate above) changed nothing either surface draws,
     and PR #1797's vacuity run (job 108326395029) reported it SURVIVED. A
     non-default filter is the state in which the loaded header shows the row
     and the skeleton must reserve it; without the reservation the placeholder
     list starts one tab line higher than the real one, and first-y holds it to
     OFFSET_BUDGET. */
  {
    name: "jobs-done",
    url: "/jobs?tab=working&filter=done",
    as: "helper",
    chunk: /\/assets\/(JobsSection|JobListPage)-[^/]+\.js(\?|$)/,
    statusBoxes: true,
    /* Added for the tab-row reservation (first-y), not the row height. Its
       row height is Q700's question on a harder list: prod-audit 36298506930
       (2026-09-27, helper-e2e at 375) measured 50 done cards in THREE shapes,
       293px x22, 160px x18, 204px x10, against the 150px placeholder; the
       nearest is 160, a 10px jump, 2px over budget. No static card is near
       all three.
       Q700 answered (owner, 2026-09-27): /jobs reserves the ONE-line shape.
       That placeholder is 130px, so this bucket's nearest shape (160) is now
       30px away — measured locally against prod 2026-09-27 (helper-e2e at
       375: 160px x20, 293px x24, 204px x6; /jobs itself 130 vs 131, 1px).
       The owner's answer named /jobs as a whole; a done-bucket placeholder of
       its own is filed as a follow-up in docs/OPEN.md Q833, not guessed. */
    /* Q833 (2026-11-03): this bucket's cards are one shape now, the face with its bar: 197px x50 on
       prod (Builder 30, 11-03) against the old 130px placeholder, a 67px jump. The placeholder draws
       that face, so the 30px pin is gone and the row is held to ROW_BUDGET like every surface. */
  },
  {
    name: "posts",
    url: "/jobs?tab=posted",
    as: "poster",
    chunk: /\/assets\/(JobsSection|JobListPage)-[^/]+\.js(\?|$)/,
    /* Q833 (2026-11-03): the poster's default bucket renders the GROUPED view, and the placeholder now
       draws the face with the first group's 28px heading row (PostedListBones), so the 72px offset
       allowance for a missing heading is gone and first-y is held to OFFSET_BUDGET. Prod (read-only,
       writes aborted, poster-e2e at 375): placeholder 197px x4 first-y 210, real 201px x4 first-y 211. */
  },
];

/**
 * The list's ROWS, in order — real job cards once loaded, placeholder cards
 * while loading.
 *
 * ── TWO WRONG VERSIONS OF THIS, BOTH OF WHICH LOOKED FINE ────────────────
 * Getting the row SET right is most of this file's difficulty, and both
 * mistakes produced numbers rather than errors:
 *
 *   1. "a rounded box with no rounded descendant" threw the /jobs
 *      placeholder card away, because the money-pill bone inside it is also
 *      `rounded-ds-md`. Zero rows reads exactly like a clean result, which is
 *      what the vacuity floor below exists to catch.
 *   2. "any card-sized rounded box" picked up boxes INSIDE a card — the
 *      offer-message panel on an expanded offered card is `rounded-ds-md`,
 *      301px wide and 82px tall. One run read `real row 82px pitch 347px`
 *      off a page whose cards are 151px.
 *
 * So the two frames are resolved by what identifies a row in each: a real job
 * card is the shell around a card TITLE (`[data-mine-face-title]`, MineJobFace's
 * title; it was JobCardTitleBar's `h2.font-display` until the cards became the face, and the
 * stale selector timed every surface out at 45 s, Q833), and a placeholder card is the outermost card-sized rounded box
 * holding a placeholder BONE. Neither rule can wander inside a card.
 */
async function rows(page: Page) {
  return page.evaluate(() => {
    // `list`: which LIST the row sits in — its nearest `space-y-*` ancestor,
    // numbered in document order. The grouped view (ActivitySectionedView,
    // /jobs' default "All" and the poster's buckets) is several lists, one per
    // section, with the section's heading button between them; see `gaps`.
    const lists: Element[] = [];
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      const l = e.parentElement?.closest('[class*="space-y-"]') ?? null;
      let list = l ? lists.indexOf(l) : -1;
      if (l && list < 0) list = lists.push(l) - 1;
      return { h: Math.round(r.height), y: Math.round(r.top), list };
    };
    const cardSized = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 150 && r.height > 60;
    };

    // LOADED: one row per card title.
    const real = [
      ...new Set(
        [...document.querySelectorAll("[data-mine-face-title]")]
          .map((h) => h.closest<HTMLElement>("div.rounded-2xl"))
          .filter((c): c is HTMLElement => !!c && !c.closest("nav")),
      ),
    ];
    if (real.length) return real.map(box);

    // LOADING: the outermost card-sized rounded box that holds a bone. The
    // ANCESTOR test (not the descendant one) is what keeps the money pill from
    // discarding its own card.
    const BONE = '[class*="shimmer"], [class*="animate-pulse"]';
    const all = [...document.querySelectorAll<HTMLElement>("div.rounded-2xl, div.rounded-ds-md")];
    const placeholders = all.filter((e) => {
      if (!cardSized(e) || e.closest("nav") || !e.querySelector(BONE)) return false;
      for (let p = e.parentElement; p; p = p.parentElement) {
        if (p.matches("div.rounded-2xl, div.rounded-ds-md") && cardSized(p)) return false;
      }
      return true;
    });
    return placeholders.map(box);
  });
}

/** The middle value — the row height/pitch a list of cards mostly IS. */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function note(info: TestInfo, type: string, description: string) {
  info.annotations.push({ type, description });
  console.log(`[loading-reserve] ${type}  ${description}`);
}

let poster: Session;
let helper: Session;
test.beforeAll(async ({ request }) => {
  [poster, helper] = await Promise.all([getSession(request, "poster"), getSession(request, "helper")]);
});

for (const surface of SURFACES) {
  test(`${surface.name}: the placeholder reserves the row that arrives`, async ({ browser }, info) => {
    const ctx = await (async (b: Browser) => {
      const c = await b.newContext({
        baseURL: info.project.use.baseURL,
        viewport: { width: 375, height: 812 },
        hasTouch: true,
        serviceWorkers: "block",
      });
      await c.addInitScript(
        ({ key, val }) => {
          try {
            localStorage.setItem(key, val);
            localStorage.setItem(
              "helpr_onboarding",
              JSON.stringify({ completed: true, currentStep: 0, completedSteps: [] }),
            );
          } catch {
            /* signed out: the assertions below fail visibly */
          }
        },
        { key: AUTH_STORAGE_KEY, val: JSON.stringify(surface.as === "poster" ? poster : helper) },
      );
      return c;
    })(browser);
    const page = await ctx.newPage();
    try {
      /* WHICH FRAME HAS CARD PLACEHOLDERS (2026-10-17, prod-audit #2245).
         Until 2026-10-05 a COLD load drew four card placeholders, so this
         spec held the list read and measured them. The owner then chose the
         empty-state outline for a cold visit, My Posts first and My Jobs
         after it (docs/OPEN.md Q722 / Q201 b, 2026-10-05 and 10-07;
         ActivityPageSkeleton `coldEmpty`, guard dataAwareSkeletons.test.tsx).
         A cold load has drawn no card since, and this spec timed out
         waiting for two on every run (prod-audit 38181023758, 38689259675:
         jobs, jobs-done and posts at 30s each).
         Cards are now the WARM frame: the query cache knows the list (from
         an earlier visit, persisted to IndexedDB) and the page is not drawn
         yet. That is the route's Suspense fallback on a RELOAD or app
         relaunch, NOT on an in-app tap: React Router 7 wraps every navigation
         in startTransition, so a tap to a route whose chunk is still loading
         keeps the previous screen up and draws no fallback at all. Measured
         2026-10-17 on this checkout's build against prod (poster-e2e /posts,
         helper-e2e /jobs, chunks held): in-app pushState from /home -> h1
         "Home", 0 card placeholders, for 4 s (prod-audit 39008504928 timed
         out at 30 s on exactly that frame: titles 3, no skeleton testid);
         reload of the page itself -> activity-route-skeleton with 4 card
         placeholders, every second for 8 s. So:
           1. visit the page once, unheld, so the list is cached and persisted;
           2. hold the page's route chunks (HELD ON THE WIRE, NOT MOCKED: the
              bytes are this build's own, only late) and reload the page;
           3. measure the placeholder rows, release the chunks, measure the
              rows that replace them. */
      await page.goto(surface.url, { waitUntil: "commit" });
      await page.waitForSelector("[data-mine-face-title]", { state: "visible", timeout: 45_000 });
      // The persister writes at most once a second (queryPersister throttleTime).
      await page.waitForTimeout(2_500);

      let release!: () => void;
      const released = new Promise<void>((r) => (release = r));
      const heldChunks: string[] = [];
      await page.route(surface.chunk, async (route) => {
        heldChunks.push(new URL(route.request().url()).pathname);
        await released;
        await route.continue();
      });
      await page.goto(surface.url, { waitUntil: "commit" });
      // Wait on the SAME predicate the measurement uses, so a window that
      // opened for the waiter but not for `rows()` cannot happen.
      await page
        .waitForFunction(
          () => {
            const BONE = '[class*="shimmer"], [class*="animate-pulse"]';
            const cardSized = (e: Element) => {
              const r = e.getBoundingClientRect();
              return r.width > 150 && r.height > 60;
            };
            return (
              [...document.querySelectorAll("div.rounded-2xl, div.rounded-ds-md")].filter((e) => {
                if (!cardSized(e) || e.closest("nav") || !e.querySelector(BONE)) return false;
                for (let p = e.parentElement; p; p = p.parentElement) {
                  if (p.matches("div.rounded-2xl, div.rounded-ds-md") && cardSized(p)) return false;
                }
                return true;
              }).length >= 2
            );
          },
          null,
          { timeout: 30_000 },
        )
        .catch(async (e: unknown) => {
          // Say what the frame WAS: which skeleton, at which URL, which chunks held.
          const seen = await page.evaluate(() => ({
            url: location.pathname + location.search,
            testids: [...document.querySelectorAll("[data-testid]")].map((x) => x.getAttribute("data-testid")).filter((t) => /skeleton|empty/i.test(t ?? "")).slice(0, 6),
            titles: document.querySelectorAll("[data-mine-face-title]").length,
          }));
          release();
          throw new Error(`${surface.name}: no card placeholders on the warm reload (held: ${heldChunks.join(", ") || "nothing"}; frame: ${JSON.stringify(seen)}): ${e instanceof Error ? e.message : String(e)}`);
        });
      expect(heldChunks.length, `${surface.name}: no route chunk was held — the warm visit never waited on ${surface.chunk}`).toBeGreaterThan(0);
      await page.waitForTimeout(400);
      const loading = await rows(page);
      await info.attach(`${surface.name}-loading.png`, { body: await page.screenshot(), contentType: "image/png" });
      release();

      await page.waitForSelector("[data-mine-face-title]", { state: "visible", timeout: 45_000 });
      await page.waitForTimeout(2_000);
      const loaded = await rows(page);
      await info.attach(`${surface.name}-loaded.png`, { body: await page.screenshot(), contentType: "image/png" });

      if (surface.statusBoxes) {
        await expect(
          page.locator("[data-status-box]"),
          `${surface.name}: the loaded header shows no status boxes on ${surface.url} — ` +
            `this surface exists to measure their reservation, and measured nothing`,
        ).toHaveCount(WORKING_CHIPS.length);
      }

      // VACUITY FLOOR, both frames. An empty set passes every comparison
      // below, and a capture window that closed too early looks exactly like
      // a clean result.
      expect(loading.length, `${surface.name}: no placeholder rows captured — the chunk hold did not open a window`).toBeGreaterThanOrEqual(2);
      expect(loaded.length, `${surface.name}: no real rows — nothing was compared`).toBeGreaterThanOrEqual(2);

      /* MEDIANS, not the first row.
         An EXPANDED card is a legitimate row (a pending direct offer opens
         with its message, deadline and Accept/Decline pair — measured at
         456px against a collapsed 151px), and which card is first depends on
         what the shared test accounts happen to hold that minute. The
         placeholder reserves the row a list of cards mostly IS, so that is
         what it is judged against. */
      const heights = (r: { h: number }[]) => median(r.map((x) => x.h));
      /* THE GAP WITHIN A LIST, not the pitch (2026-09-26).
         Pitch is row height + gap. Comparing pitches judged the ROW HEIGHT a
         second time, over a different subset of rows than the height check
         (adjacent same-list pairs drop each list's last row), and on a list
         of two card shapes its median is a coin flip. Measured in prod-audit
         36211342059 (this spec, helper /jobs at 375): 17 real rows, 9 at 131px
         and 8 at 151px, interleaved; same-list pitches 8x143 and 8x162/163,
         so the "real pitch" printed 162 while the height median read 131 —
         and the vacuity run of PR #1797 (job 108310368705) was red on PITCH
         the day the mix fell the other way. The GAP (next row's top minus
         this row's bottom) is 12px on every one of those pairs, placeholder
         and real, which is what this assertion was written to hold ("the
         lists use space-y-list"). Only same-list pairs count: the grouped view
         is one list per section with a heading between them. */
      const gaps = (r: { h: number; y: number; list: number }[]) =>
        r.slice(1).flatMap((x, i) => (x.list === r[i].list ? [x.y - (r[i].y + r[i].h)] : []));
      const gap = (r: { h: number; y: number; list: number }[]) => (gaps(r).length ? median(gaps(r)) : 0);
      /* THE SHAPES THE LIST ACTUALLY HAS. A collapsed card is one of TWO
         heights by design, not by accident: JobCardMetaRow gives a street
         address a line of its own (`basis-full`, `flex-wrap gap-y-1`), so a
         card whose reader may see the street is one 16px line + 4px taller
         than a card that prints a city. Measured 36211342059: /jobs 131px x9
         and 151px x8, /posts 131px x10 and 151px x10, one list each. The two
         shapes are 20px apart, so NO static placeholder is within the 8px
         ROW_BUDGET of both; which one the median lands on is decided by
         whatever the shared accounts hold that hour (the location string's
         street part, and for the Helpr, the application's state). The
         placeholder is therefore held to the shape it is nearest to, and
         that shape must be one the list really contains (held by at least
         two rows) — a placeholder of neither shape (the six-bone 220px card
         this replaced, or the 96px-bone mutation below) is still red. The
         residual jump for the OTHER shape is real and printed; it is a
         product question (docs/OPEN.md Q700), not something a budget hides. */
      const shapes = (r: { h: number }[]) => {
        const counts = new Map<number, number>();
        for (const x of r) counts.set(x.h, (counts.get(x.h) ?? 0) + 1);
        return [...counts.entries()].filter(([, n]) => n >= 2).map(([h]) => h);
      };
      const loadingH = heights(loading);
      const loadedH = heights(loaded);
      const realShapes = shapes(loaded);
      const nearest = realShapes.length
        ? realShapes.reduce((a, b) => (Math.abs(b - loadingH) < Math.abs(a - loadingH) ? b : a))
        : loadedH;
      const trail = (r: { h: number; y: number; list: number }[]) => r.map((x) => `${x.y}+${x.h}@L${x.list}`).join(" ");
      const shapeMix = realShapes
        .map((h) => `${h}px x${loaded.filter((x) => x.h === h).length}`)
        .join(", ");
      note(
        info,
        surface.name,
        `placeholder row ${loadingH}px gap ${gap(loading)}px first-y ${loading[0].y} (${loading.length} rows) · ` +
          `real row median ${loadedH}px, shapes [${shapeMix}], nearest ${nearest}px, gap ${gap(loaded)}px first-y ${loaded[0].y} (${loaded.length} rows)` +
          (surface.pinnedRow ? ` · PINNED at ${surface.pinnedRow}px (see POSTED_ROW_PIN)` : "") +
          ` · rows y+h@list: placeholder [${trail(loading)}] real [${trail(loaded)}]`,
      );
      expect(gaps(loading).length, `${surface.name}: no two placeholder rows share a list — no gap to compare`).toBeGreaterThanOrEqual(1);
      expect(gaps(loaded).length, `${surface.name}: no two real rows share a list — no gap to compare`).toBeGreaterThanOrEqual(1);
      // VACUITY FLOOR for the shape set: a list of all-different heights (every
      // card expanded) has no shape to judge against, and must not pass.
      expect(realShapes.length, `${surface.name}: no row height is held by two real rows — no card shape to compare`).toBeGreaterThanOrEqual(1);

      if (surface.pinnedRow !== undefined) {
        // A pin records the measurement, so it can only be held or improved.
        expect(
          loadingH,
          `${surface.name}: the placeholder row is ${loadingH}px, past its pinned ${surface.pinnedRow}px. ` +
            `This surface is knowingly below budget (see POSTED_ROW_PIN) — it may be FIXED, never made worse.`,
        ).toBeLessThanOrEqual(surface.pinnedRow);
      } else {
        const jump = Math.abs(loadingH - nearest);
        if (surface.rowJump) {
          expect(
            Math.abs(jump - surface.rowJump.px),
            `${surface.name}: the row jump is ${jump}px, and this surface records a measured ${surface.rowJump.px}px ` +
              `(${surface.rowJump.owner}); placeholder ${loadingH}px, nearest real shape ${nearest}px (shapes: ${shapeMix}). ` +
              `Worse is a regression; better means update rowJump, or delete it once within ${ROW_BUDGET}px.`,
          ).toBeLessThanOrEqual(1);
          expect(surface.rowJump.px, `${surface.name}: rowJump records a jump within budget — delete it`).toBeGreaterThan(ROW_BUDGET);
        } else {
          expect(
            jump,
            `${surface.name}: the placeholder reserves ${loadingH}px, and the nearest card shape the list ` +
              `actually has is ${nearest}px (shapes: ${shapeMix}) — every card below the first one moves by the ` +
              `difference, compounding down the list. Budget ${ROW_BUDGET}px.`,
          ).toBeLessThanOrEqual(ROW_BUDGET);
        }
        expect(
          Math.abs(gap(loading) - gap(loaded)),
          `${surface.name}: placeholder rows are ${gap(loading)}px apart, real rows ${gap(loaded)}px. The gap ` +
            `between rows is part of the reservation — the lists use \`space-y-list\` (12px).`,
        ).toBeLessThanOrEqual(ROW_BUDGET);
      }

      expect(
        Math.abs(loading[0].y - loaded[0].y),
        `${surface.name}: the first row starts at y=${loading[0].y} while loading and y=${loaded[0].y} once ` +
          `loaded — the WHOLE list slides by the difference. Everything above the list is reserved by ` +
          `ActivityPageSkeleton.${surface.offsetNote ? ` Declared offset: ${surface.offsetNote}.` : ""}`,
      ).toBeLessThanOrEqual(surface.offsetBudget ?? OFFSET_BUDGET);
    } finally {
      await ctx.close();
    }
  });
}
