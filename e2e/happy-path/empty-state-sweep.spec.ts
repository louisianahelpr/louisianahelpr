// EMPTY-STATE sweep — the gap the seeded sweep structurally cannot see.
//
// WHY
// ---
// visual-audit-sweep.spec.ts reports 0 violations across 80 route instances.
// That is true and it is narrow: the harness SEEDS rows, so it only ever
// photographs POPULATED, resting screens. A brand-new account — which is what
// every real user is on day one — sees a completely different render tree, and
// that tree has never been audited.
//
// The concrete bug this exists to catch already shipped: /messages rendered NO
// title and NO <h1> when the conversation list was empty, because the entire
// header was gated behind `!isEmpty`. Obvious in two seconds on a real device
// with no messages; invisible to a sweep that always has messages.
//
// WHAT IT DOES
// ------------
// Same route catalog as the seeded sweep (imported from ./auditRoutes, so the
// two cannot drift), but `installSupabaseMocks(page, { seed: false })` — every
// table SELECT answers `[]` and every RPC answers `null`. No jobs, no
// messages, no applications, no notifications, no saved helpers, no reviews,
// no earnings, no team members. The authed user's own `profiles` row is still
// returned, because without it ProtectedRoute's "Big 7" gate bounces every
// route to /complete-profile and the sweep would audit one screen 160 times.
//
// Unlike the seeded sweep this one ASSERTS. Per screen:
//   - exactly one <h1>
//   - non-empty document.title
//   - documentElement.scrollWidth <= clientWidth
//   - no visible element wider than the viewport
//   - zero axe violations (wcag2a/2aa/21a/21aa) via @axe-core/playwright
//   - no console errors / warnings / uncaught rejections
//   - <main> renders SOME visible text (an empty state with no message at all
//     is a bug — a blank panel tells the user nothing)
//
// A screen collects ALL of its findings before failing, so one bad screen
// reports everything wrong with it rather than stopping at the first check.
// Deliberately NOT `mode: "serial"` — serial would skip every remaining screen
// after the first failure, which is the opposite of what a findings sweep
// wants.
//
// CONTRAST SAMPLING: do not add one. A hand-rolled getComputedStyle contrast
// check produces four classes of false positive in this codebase (rgba alpha,
// gradient backgrounds, hidden 0x0 nodes, layered translucency). axe already
// computes the real composited ratio; take its numbers.
//
// RUNNING IT
// ----------
//   kill $(lsof -ti:4173) 2>/dev/null; sleep 2
//   RUN_EMPTY_SWEEP=1 PLAYWRIGHT_WEB_SERVER=1 \
//     npx playwright test --project=happy-path empty-state-sweep
//
// The kill is not optional. playwright.config.ts sets
// `reuseExistingServer: !CI`, so a preview server already listening on 4173 is
// reused and `npm run build` never runs — you then measure a STALE dist/ and
// confidently report findings that were fixed hours ago. This trap has
// produced two false reports in this repo. If a result surprises you, kill and
// re-run BEFORE forming a theory.
//
// Opt-in via RUN_EMPTY_SWEEP for now, matching the seeded sweep, because it is
// a NEW gate over a surface that has never been gated — turning it on in CI
// before its findings are fixed would just red main. Flip `sweepDescribe` to
// an unconditional `test.describe` once the findings it reports are closed.
//
// Env knobs:
//   EMPTY_SWEEP_VARIANTS=all  → phone-light + phone-dark + 320 + desktop-1440
//   EMPTY_SWEEP_ROLES=customer → skip the helper pass (halves wall clock)

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import AxeBuilder from "@axe-core/playwright";
import { SCRIPTLESS_FRAMES, SCRIPTLESS_FRAME_NOISE } from "../axeFrames";
import type { Page } from "@playwright/test";
import { AXE_TAGS } from "./axeTags";
import {
  test,
  expect,
  FAKE_CUSTOMER,
  FAKE_HELPER,
  installSupabaseMocks,
  seedAuthedSession,
} from "./fixtures";
import {
  ADMIN_SCREENS,
  ANON_SCREENS,
  AUTHED_SCREENS,
  catalogLandingFor,
  measureLayout,
  settleAnimations,
  type LayoutReport,
  type ScreenSpec,
} from "./auditRoutes";

const OUTPUT_DIR = resolve(homedir(), ".lh-shots", "ui-review-empty");
const SCREEN_DIR = resolve(OUTPUT_DIR, "screens");
mkdirSync(SCREEN_DIR, { recursive: true });

/**
 * One JSON file per screen rather than one shared array.
 *
 * This spec runs in PARALLEL (see the header), which means several Playwright
 * worker PROCESSES. A module-level results array plus a shared writeReport()
 * would give each worker its own copy of the array and each would overwrite the
 * others' file — the report would silently contain only the last worker's
 * screens. Per-screen files are aggregated after the run instead.
 */
function writeScreenReport(r: ScreenResult): void {
  const slug = `${String(r.index).padStart(3, "0")}-${r.name}-${r.variant}`.replace(
    /[^a-z0-9-]+/gi,
    "-",
  );
  writeFileSync(resolve(SCREEN_DIR, `${slug}.json`), JSON.stringify(r, null, 2));
}

interface AxeSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: number;
  targets: string[];
  /** axe's own measured numbers for contrast failures. */
  detail: string[];
}

interface ScreenResult {
  index: number;
  name: string;
  url: string;
  /** Where the router actually landed — a route that redirects was not audited. */
  landedOn?: string;
  auth: "anon" | "authed";
  role?: string;
  variant: string;
  status: "ok" | "findings" | "error";
  findings: string[];
  layout?: LayoutReport;
  axe?: AxeSummary[];
  screenshot?: string;
  error?: string;
  notes?: string;
}

interface Variant {
  tag: string;
  width: number;
  height: number;
  theme: "light" | "dark";
}

const ALL_VARIANTS: Variant[] = [
  { tag: "phone-light", width: 375, height: 812, theme: "light" },
  { tag: "phone-dark", width: 375, height: 812, theme: "dark" },
  { tag: "small-light", width: 320, height: 640, theme: "light" },
  { tag: "desktop-light", width: 1440, height: 900, theme: "light" },
];

// (unset) → phone-light only · "all" → the whole matrix · or a comma list of
// tags ("desktop-light,small-light"). The comma list matters: 608 tests in one
// process is heavy enough to get the runner killed on a laptop, so the matrix
// is meant to be walked one variant at a time.
const VARIANTS: Variant[] = (() => {
  const want = process.env.EMPTY_SWEEP_VARIANTS;
  if (!want) return [ALL_VARIANTS[0]];
  if (want === "all") return ALL_VARIANTS;
  const tags = want.split(",").map((t) => t.trim());
  const picked = ALL_VARIANTS.filter((v) => tags.includes(v.tag));
  if (!picked.length) throw new Error(`EMPTY_SWEEP_VARIANTS=${want} matched no variant tag`);
  return picked;
})();

/**
 * Minimum visible characters inside <main> for a screen to count as "not
 * blank". 20 is deliberately low: the bar is "this screen says SOMETHING to a
 * user who has no data", not "this screen is well written". A real empty state
 * ("You haven't posted any jobs yet") clears it by a mile; a bare panel with a
 * lone icon does not.
 */
const MIN_MAIN_TEXT = 20;

/**
 * ROUTE BOUNCES — the hole that made every other assertion in this file
 * conditional on something it never checked.
 *
 * `result.landedOn` has been recorded since this sweep was written and read by
 * NOTHING except the failure message. So if a route silently redirected, the
 * sweep audited the DESTINATION and scored it against the SOURCE's name: one
 * h1, a real title, plenty of <main> text, no overflow, axe clean — every
 * invariant passes, because the destination is a perfectly good screen. The
 * report then claims coverage of a route that was never rendered.
 *
 * This is not hypothetical here. The file header already names the exact
 * mechanism: the authed user's `profiles` row is returned on purpose because
 * "without it ProtectedRoute's Big 7 gate bounces every route to
 * /complete-profile and the sweep would audit one screen 160 times". The
 * fixture avoids that hazard; nothing DETECTS it if it comes back. A regression
 * in ProtectedRoute, AdminRoute or a router redirect would collapse all 138
 * screens onto one destination and this sweep would stay green.
 *
 * Measured 2026-09-21, these are the routes that legitimately land elsewhere.
 * Each is a real redirect with a real reason, not a workaround:
 */
/**
 * The ROUTER aliases — /settings, /earnings, /gift-card and the rest — are NOT
 * listed here any more. They are declared on the catalog rows themselves
 * (`redirectsTo` in auditRoutes.ts) and read back through `catalogLandingFor`,
 * because this file and overlay-sweep.spec.ts were each maintaining their own
 * copy of the same map. Two hand-kept lists of the same fact is how the catalog
 * and the sweeps drift apart, which is the failure this whole check exists to
 * catch.
 *
 * What remains below is the set this file alone can know: landings that depend
 * on the FIXTURE STATE rather than on the route table. A different sweep with a
 * different fixture lands differently, so these cannot live in the catalog.
 */
const EXPECTED_LANDING: Record<string, string> = {
  // ── Visited in the ANON pass, so ProtectedRoute sends them to the gate ──
  "/account-banned": "/login",

  // The fixture profile is COMPLETE, so the Big 7 gate is satisfied and this
  // forwards on. That is what makes the ProtectedRoute mutation registered at
  // the bottom of this file provable: invert the gate and every OTHER route
  // starts bouncing to /complete-profile instead.
  "/complete-profile": "/home",

  // /explore has no screen of its own (src/pages/explore/Explore.tsx): it
  // forwards to the member's last section, else the first open one. This
  // fixture has no last section and Jobs is always open, so it lands on /jobs
  // (UI sweep 39465003189 flagged the bounce). Fixture state, not the route
  // table, picks the target, so it lives here and not on the catalog row.
  "/explore": "/jobs",

  // /declutter/move has no screen of its own since the one bulk flow
  // (edc5d2df81): DeclutterMovePage forwards to Sell a bunch in moving mode
  // (/declutter/sell?mode=moving). UI sweep 41866118018 flagged the bounce.
  "/declutter/move": "/declutter/sell",

  // Instant book is off for everyone (switch 'instant_book', owner 11-01), so
  // its old tab link forwards to Jobs settings instead of a blank tab (Q2647,
  // FTU-1603, useInstantBookTabRedirect). Keyed on the full URL so every other
  // /profile tab is still held to /profile. UI sweep 51666491851 flagged it.
  "/profile?tab=instant_book": "/jobs/settings",
};

/**
 * Job-detail routes are the one case that cannot be a literal: with every
 * table answering [] the job does not exist, so the detail route forwards to
 * the dashboard. That is correct behaviour for a missing job — but it does
 * mean these rows audit /home, not a job page.
 *
 * Catalog aliases are compared at PATH granularity here, matching every other
 * comparison in this sweep: an alias declaring `/profile?tab=x` is measured
 * as `/profile`. (No alias rows exist since Q194.)
 */
const expectedLandingFor = (path: string): string | undefined =>
  EXPECTED_LANDING[path] ?? catalogLandingFor(path)?.split("?")[0];

// Noise the HARNESS causes, not the app. Left unfiltered these appear on every
// screen and drown the real findings.
const HARNESS_NOISE = [
  /Service Worker registration blocked by Playwright/i,
  /Download the React DevTools/i,
  /\[vite\] connect/i,
  ...SCRIPTLESS_FRAME_NOISE,
];

/**
 * Load a screen with EVERY collection empty and collect every invariant it
 * breaks. Never throws for a finding — findings are data; only an
 * infrastructure failure (navigation error) sets status "error".
 */
async function auditEmptyScreen(
  page: Page,
  meta: Omit<ScreenResult, "status" | "findings">,
  variant: Variant,
  extraSetup?: (page: Page) => Promise<void>,
): Promise<ScreenResult> {
  const result: ScreenResult = { ...meta, status: "ok", findings: [] };

  // Listen BEFORE navigating — attaching after goto() misses everything logged
  // during first paint, which is exactly when an empty-data render crashes.
  const consoleIssues: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error" && m.type() !== "warning") return;
    const text = m.text();
    if (HARNESS_NOISE.some((rx) => rx.test(text))) return;
    consoleIssues.push(`${m.type()}: ${text.slice(0, 140)}`);
  });
  page.on("pageerror", (e) => {
    const msg = String(e.message);
    if (!SCRIPTLESS_FRAME_NOISE.some((rx) => rx.test(msg))) consoleIssues.push(`uncaught: ${msg.slice(0, 140)}`);
  });

  try {
    await page.setViewportSize({ width: variant.width, height: variant.height });
    // Theme is read from the `data-theme` attribute, NOT prefers-color-scheme,
    // so emulating the OS colour scheme would test nothing. documentElement
    // may not exist yet at addInitScript time, hence the guard.
    await page.addInitScript((theme) => {
      const set = () => document.documentElement?.setAttribute("data-theme", theme);
      if (document.documentElement) set();
      else document.addEventListener("DOMContentLoaded", set, { once: true });
    }, variant.theme);

    // Suppress the onboarding tour, as home-chrome and overlay-sweep already
    // do. Not cosmetic — it is what makes this sweep's axe results mean
    // anything.
    //
    // The tour opens on a 1.5s timer AFTER load and then fades in.
    // settleAnimations counts `minMs` from navigation start and gives its
    // opacity-stabilisation wait a 6s budget that ends in `.catch(() => {})`,
    // so on a loaded worker it silently gives up and axe samples the overlay
    // MID-FADE — near-transparent text over near-transparent background, which
    // axe faithfully reports as a 1.03:1 contrast failure that does not exist.
    //
    // The symptom is the giveaway: run the sweep three times at --workers=4
    // and it fails on a DIFFERENT set of screens each time (5, then 2, then a
    // third set), while every one of them passes alone. A required check that
    // reports a different answer each run teaches everyone to ignore it, which
    // is worse than not having it.
    //
    // This does not lose tour coverage: the tour is not what an "empty state"
    // sweep is measuring, and it has its own specs.
    await page.addInitScript(() => {
      try {
        localStorage.setItem(
          "helpr_onboarding",
          JSON.stringify({ completed: true, currentStep: 0, completedSteps: [], seen: true }),
        );
        localStorage.setItem("helpr.onboarding_tour_dismissed_at", new Date().toISOString());
      } catch { /* storage unavailable */ }
    });

    await page.goto(meta.url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.evaluate((theme) => {
      document.documentElement.setAttribute("data-theme", theme);
    }, variant.theme);
    await page.waitForLoadState("networkidle", { timeout: 12_000 }).catch(() => {
      result.notes = (result.notes ?? "") + "networkidle-timeout;";
    });
    await page
      .evaluate(() => (document as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve())
      .catch(() => undefined);
    await page.waitForTimeout(600);

    if (extraSetup) {
      await extraSetup(page);
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
      await page.waitForTimeout(400);
    }

    const landed = new URL(page.url());
    result.landedOn = `${landed.pathname}${landed.search}`;

    // Deferred overlays (the onboarding tour opens on a 1.5s timer and fades
    // in) must be fully settled BEFORE axe runs, or axe samples them mid-fade
    // and invents contrast failures. See settleAnimations' note.
    await settleAnimations(page);

    const layout = await measureLayout(page);
    layout.consoleIssues = [...new Set(consoleIssues)].slice(0, 8);
    result.layout = layout;

    const axe = await new AxeBuilder({ page })
      .exclude(SCRIPTLESS_FRAMES)
      .withTags(AXE_TAGS)
      .analyze();
    const order = { critical: 0, serious: 1, moderate: 2, minor: 3 } as const;
    result.axe = [...axe.violations]
      .sort(
        (a, b) =>
          (order[(a.impact ?? "minor") as keyof typeof order] ?? 4) -
          (order[(b.impact ?? "minor") as keyof typeof order] ?? 4),
      )
      .map((v) => ({
        id: v.id,
        impact: v.impact ?? null,
        help: v.help,
        nodes: v.nodes.length,
        targets: v.nodes.slice(0, 3).flatMap((n) => n.target.map(String)),
        // axe already computed the exact composited fg/bg and ratio. Take its
        // numbers — re-deriving them by hand is where contrast audits invent
        // failures that do not exist.
        detail: v.nodes.slice(0, 3).flatMap((n) =>
          [...(n.any ?? []), ...(n.all ?? []), ...(n.none ?? [])]
            .filter((c) => c.data && typeof c.data === "object")
            .map((c) => {
              const d = c.data as Record<string, unknown>;
              return d.contrastRatio
                ? `${String(d.fgColor)} on ${String(d.bgColor)} = ${String(d.contrastRatio)}:1 (needs ${String(d.expectedContrastRatio ?? "?")}, ${String(d.fontSize ?? "?")})`
                : "";
            })
            .filter(Boolean),
        ),
      }));

    // ── Invariants ────────────────────────────────────────────────────────
    const f = result.findings;

    if (layout.h1Count !== 1) {
      f.push(
        `H1_COUNT: expected exactly 1 <h1>, found ${layout.h1Count}` +
          (layout.h1Texts.length ? ` [${layout.h1Texts.join(" | ")}]` : ""),
      );
    }
    if (!layout.documentTitle.trim()) {
      f.push("DOC_TITLE: document.title is empty");
    }
    if (layout.overflowPx > 0) {
      f.push(`H_OVERFLOW: documentElement.scrollWidth - clientWidth = ${layout.overflowPx}px`);
    }
    if (layout.overflowOffenders.length) {
      f.push(`WIDE_ELEMENT: wider than the ${variant.width}px viewport — ${layout.overflowOffenders.join("; ")}`);
    }
    if (result.axe.length) {
      f.push(
        `AXE: ${result.axe.length} violation(s) — ` +
          result.axe
            .map((v) => `${v.id}(${v.impact ?? "?"}, ${v.nodes} node(s), ${v.targets[0] ?? "?"})`)
            .join("; "),
      );
    }
    if (layout.consoleIssues.length) {
      f.push(`CONSOLE: ${layout.consoleIssues.join(" || ")}`);
    }
    // Did we audit the screen we asked for? Everything below this line is a
    // statement about `landedOn`, not about `meta.url`, so a silent redirect
    // turns every other finding into a finding about the wrong page.
    const requestedPath = meta.url.split("?")[0];
    const landedPath = (result.landedOn ?? "").split("?")[0];
    // The full URL first: a catalog alias can live in the query (/admin?view=sponsors forwards to /admin/sponsors), and
    // asking only by the bare path "/admin" never finds its row (UI sweep 46792542375).
    const allowedLanding = expectedLandingFor(meta.url) ?? expectedLandingFor(requestedPath);
    if (landedPath && landedPath !== requestedPath && landedPath !== allowedLanding) {
      f.push(
        `ROUTE_BOUNCE: requested ${requestedPath} but audited ${landedPath}. ` +
          `Every other check on this screen describes ${landedPath}, so this row ` +
          `claims coverage of a route that never rendered. If the redirect is ` +
          `correct, add "${requestedPath}": "${landedPath}" to EXPECTED_LANDING ` +
          `with the reason; if it is not, the redirect is the bug.`,
      );
    }

    // FTU-1140 (fix queue 12-03): AdminRoute no longer bounces a confirmed non-admin to /home; it shows the Not found page
    // in place, so a broken admin gate keeps the URL and ROUTE_BOUNCE cannot see it. No admin row ever 404s.
    if (requestedPath.startsWith("/admin") && layout.h1Texts.some((t) => /page not found/i.test(t))) {
      f.push(`ADMIN_404: requested ${meta.url} but the 404 page rendered: the admin gate turned this admin away.`);
    }

    if (layout.mainTextLength < MIN_MAIN_TEXT) {
      f.push(
        `BLANK_SCREEN: <main> renders ${layout.mainTextLength} visible chars ` +
          `(min ${MIN_MAIN_TEXT}) — sample: "${layout.mainTextSample}"`,
      );
    }

    // SWEEP_SHOTS=1 screenshots EVERY screen, not just the failures. The
    // assertions above can only see what they were written to see — the
    // 2026-09-07 nested-bordered-box-in-every-empty-state defect passed every
    // one of them and was obvious in a screenshot in under a second. A
    // LOOK-AT-IT pass needs the pixels of the clean screens too.
    if (f.length) result.status = "findings";
    if (f.length || process.env.SWEEP_SHOTS) {
      const slug = `${String(meta.index).padStart(3, "0")}-${meta.name}-${variant.tag}`.replace(
        /[^a-z0-9-]+/gi,
        "-",
      );
      const shot = resolve(OUTPUT_DIR, `${slug}.png`);
      await page.screenshot({ path: shot, fullPage: false }).catch(() => undefined);
      result.screenshot = shot;
    }
  } catch (err) {
    result.status = "error";
    result.error = err instanceof Error ? err.message : String(err);
  }

  writeScreenReport(result);
  return result;
}

function assertClean(r: ScreenResult): void {
  if (r.status === "error") {
    throw new Error(`${r.name} (${r.variant}) failed to load: ${r.error}`);
  }
  expect(
    r.findings,
    `${r.name} @ ${r.url} (landed ${r.landedOn}, ${r.variant}) — empty-state findings:\n  - ${r.findings.join("\n  - ")}`,
  ).toEqual([]);
}

// Opt-in (see header). Flip to an unconditional test.describe once the
// findings this reports are fixed.
const sweepDescribe = process.env.RUN_EMPTY_SWEEP ? test.describe : test.describe.skip;

const ROLES = (
  [
    { tag: "customer", user: FAKE_CUSTOMER },
    { tag: "helper", user: FAKE_HELPER },
  ] as const
).filter((r) => !process.env.EMPTY_SWEEP_ROLES || process.env.EMPTY_SWEEP_ROLES.includes(r.tag));

// Screens whose whole point is the seeded fixture data collapse onto one
// identical render when every table is empty — auditing them all would report
// the same finding six times. See ScreenSpec.seededOnly.
const emptyStateScreens = (list: ScreenSpec[]) => list.filter((s) => !s.seededOnly);

sweepDescribe("empty-state sweep (every collection returns [])", () => {
  // Each screen does a full SPA boot + networkidle wait + axe scan; the global
  // 30s budget is not enough for the slower routes on a cold preview server.
  test.setTimeout(90_000);

  let index = 0;

  for (const v of VARIANTS) {
    for (const screen of emptyStateScreens(ANON_SCREENS)) {
      const i = ++index;
      test(`${String(i).padStart(3, "0")} ${screen.name} (anon/${v.tag}) [empty]`, async ({ page }) => {
        await installSupabaseMocks(page, { seed: false, rules: screen.rules });
        const r = await auditEmptyScreen(
          page,
          { index: i, name: screen.name, url: screen.url, auth: "anon", variant: v.tag },
          v,
          screen.extraSetup,
        );
        assertClean(r);
      });
    }
  }

  for (const v of VARIANTS) {
    for (const role of ROLES) {
      for (const screen of emptyStateScreens(AUTHED_SCREENS)) {
        const i = ++index;
        const name = `${role.tag}-${screen.name}`;
        test(`${String(i).padStart(3, "0")} ${name} (${role.tag}/${v.tag}) [empty]`, async ({
          context,
          page,
          baseURL,
        }) => {
          await seedAuthedSession(context, role.user, baseURL ?? "");
          await installSupabaseMocks(page, { user: role.user, seed: false, rules: screen.rules });
          const r = await auditEmptyScreen(
            page,
            { index: i, name, url: screen.url, auth: "authed", role: role.tag, variant: v.tag },
            v,
            screen.extraSetup,
          );
          assertClean(r);
        });
      }
    }
  }

  for (const v of VARIANTS) {
    for (const screen of ADMIN_SCREENS) {
      const i = ++index;
      test(`${String(i).padStart(3, "0")} ${screen.name} (admin/${v.tag}) [empty]`, async ({
        context,
        page,
        baseURL,
      }) => {
        await seedAuthedSession(context, FAKE_CUSTOMER, baseURL ?? "");
        await installSupabaseMocks(page, {
          user: FAKE_CUSTOMER,
          seed: false,
          rules: screen.rules,
        });
        const r = await auditEmptyScreen(
          page,
          { index: i, name: screen.name, url: screen.url, auth: "authed", role: "admin", variant: v.tag },
          v,
          screen.extraSetup,
        );
        assertClean(r);
      });
    }
  }
});

// Proof this sweep can fail — aimed at the hollow shape ROUTE_BOUNCE closes.
//
// A global redirect regression is invisible to every OTHER invariant in this
// file, because the destination is a perfectly good screen: /home has one
// <h1>, a document title, plenty of <main> text and no axe violations. So the
// sweep would score every admin row green while rendering /home once per row.
// Only ROUTE_BOUNCE notices. Since FTU-1140 the gate shows the Not found page in place
// instead of a redirect, so ADMIN_404 is the check that notices now.
//
// AdminRoute is the right lever because it is LIVE in this harness — the admin
// screens mock `user_roles` to role=admin, so `adminStatus === "admin"` and the
// children render. Flipping the comparison bounces a CONFIRMED admin instead.
//
// NOT ProtectedRoute's Big 7 gate, which was the obvious choice and is DEAD
// CODE here: `buildFakeProfile` sets `is_legacy_user: true`, and the gate is
// guarded by `!isLegacy &&` before it ever reads the profile's completeness.
// Mutating it scores SURVIVED for a reachability reason, not a spec one — and
// it means this sweep structurally cannot exercise that gate at all.
// @mutate src/components/AdminRoute.tsx | adminStatus !== "admin" | adminStatus === "admin"
