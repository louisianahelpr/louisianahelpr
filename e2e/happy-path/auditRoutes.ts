/**
 * Shared route catalog + mechanical layout measurement for the audit sweeps.
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * There are now two sweeps over the SAME surface:
 *
 *   - visual-audit-sweep.spec.ts   — seeded (populated) screens, evidence only
 *   - empty-state-sweep.spec.ts    — every collection empty, assertions
 *
 * If each kept its own route list they would drift the moment someone adds a
 * route to one of them, and the drift is silent: the sweep still passes, it
 * just stops looking at the new screen. So the route catalog and the
 * `measureLayout()` probe live here and both specs import them. Adding a route
 * is still a one-line edit; it just covers both sweeps now.
 *
 * Nothing in this file registers a Playwright test — it is a plain module, so
 * importing it does not duplicate anyone's tests.
 */

import type { Page } from "@playwright/test";
import { FAKE_CUSTOMER, FAKE_HELPER, buildFakeProfile, mockTable, type MockRule, type MockSupabaseOptions } from "./fixtures";

type MockRules = NonNullable<MockSupabaseOptions["rules"]>;

function incompleteOwnProfile(): MockRule {
  const users = [FAKE_CUSTOMER, FAKE_HELPER];
  const own = (url: URL) => {
    const wanted = url.searchParams.get("user_id") ?? "";
    return users.find((u) => wanted === `eq.${u.id}`);
  };
  return {
    match: (url, method) => method === "GET" && url.pathname === "/rest/v1/profiles" && !!own(url),
    handle: (url) => ({
      status: 200,
      body: [{ ...buildFakeProfile(own(url)!), full_name: null, avatar_url: null, terms_accepted_at: "2026-01-01T00:00:00Z", is_legacy_user: false }],
    }),
  };
}

export interface ScreenSpec {
  name: string;
  url: string;
  extraSetup?: (page: Page) => Promise<void>;
  // Extra REST/RPC overrides layered on top of the per-role defaults.
  // Used for screens that need a different mock shape (e.g. admin needs
  // user_roles to report role=admin so AdminRoute doesn't redirect).
  rules?: MockRules;
  /**
   * Routes whose whole point is the SEEDED data — six job-detail ids that each
   * exercise a different `job_status` branch, for instance. With every table
   * empty they all collapse onto the identical "job not found" screen, so the
   * empty-state sweep would audit the same rendering six times and report six
   * copies of any finding. Marked here rather than maintaining a second list.
   */
  seededOnly?: boolean;
  /**
   * This row's URL is a permanent router forward, and the value is where it
   * forwards TO. The row is still visited — the redirect is a contract worth
   * regressing on, and several of these URLs are live inbound links — but it
   * renders the DESTINATION's screen, so it is not coverage of a screen of its
   * own and must not be counted as one.
   *
   * WHY THIS FIELD EXISTS (measured 2026-09-21)
   * Across 92 audited screens, 15 routes landed somewhere other than the route
   * requested, and the catalog counted every one of them as an independently
   * audited screen. Seven resolved into the Profile shell:
   *
   *     /settings        -> /profile                      (= `profile-landing`)
   *     /earnings        -> /profile?tab=earnings          (= `profile-earnings`)
   *     /schedule        -> /profile?tab=schedule          (= `profile-schedule`)
   *     /availability    -> /profile?tab=availability      (= `profile-availability`)
   *     /saved-helprs    -> /profile?tab=saved_helpers     (= `profile-saved-helpers`)
   *     /saved-helpers   -> /saved-helprs -> same tab      (= `profile-saved-helpers`)
   *     /gift-card       -> /profile?tab=gift_card         (= `profile-gift-card`)
   *
   * Six of those seven are a SECOND name for a screen the catalog already has
   * a row for, so every sweep report said "N screens audited" with six of the N
   * being re-renders of screens it had already measured. A headline coverage
   * number that counts the same screen twice is the same defect as a row that
   * renders NotFound and reports clean — the number flatters, silently.
   *
   * Since Q194 (2026-09-23) every one of those redirect routes is DELETED; the
   * aliases today are the owner-asked /quotes redirect and /posts -> Jobs > Posted (2026-10-19).
   *
   * `auditCatalogRoutes.test.ts` derives the truth from App.tsx rather than from
   * this field, so a row that redirects and does NOT declare it fails, and a
   * declared target with no row of its own fails too.
   */
  redirectsTo?: string;
}

/**
 * The screens a catalog list actually AUDITS: one row per rendered screen, with
 * the redirecting aliases removed. Use this for any "N screens" number. The
 * full list is still what gets visited — see `redirectsTo`.
 */
export function distinctScreens(rows: ScreenSpec[]): ScreenSpec[] {
  return rows.filter((s) => !s.redirectsTo);
}

/**
 * Where the router is expected to land for a given catalog URL, or undefined
 * when it should not move at all. One source of truth for every sweep that
 * asserts it did not silently audit a different screen — empty-state-sweep and
 * overlay-sweep each hand-maintained their own copy of this map, which is
 * exactly how the catalog and the sweeps drift apart.
 */
export function catalogLandingFor(url: string): string | undefined {
  // Every signed-in visitor to a job detail is forwarded to the dashboard
  // (src/pages/jobs/JobDetail.tsx), so this cannot be a per-row literal.
  if (url.startsWith("/jobs/")) return "/home";
  const row = [...ANON_SCREENS, ...AUTHED_SCREENS, ...ADMIN_SCREENS].find((s) => s.url === url);
  return row?.redirectsTo;
}

/**
 * Toggle the dashboard map view. The control has been a Tabs/Switch/Button
 * across iterations, so we probe several selector variants. Returns false when
 * no candidate matched, so the caller can note it rather than silently
 * auditing the un-toggled screen twice.
 */
export async function toggleDashboardMap(page: Page): Promise<boolean> {
  const candidates = [
    page.getByRole("tab", { name: /map/i }).first(),
    page.getByRole("button", { name: /map/i }).first(),
    page.getByRole("switch", { name: /map/i }).first(),
    page.locator("[data-testid='map-toggle']").first(),
    page.getByLabel(/map view/i).first(),
  ];
  for (const c of candidates) {
    try {
      if (await c.count()) {
        await c.click({ timeout: 2_000 });
        return true;
      }
    } catch {
      /* This candidate selector is absent or unclickable on this route —
         fall through to the next one; returning false below is the trace. */
    }
  }
  return false;
}

/**
 * One open job as the RLS-public `open_jobs_browse` view serves it, so the
 * guest job preview at `/jobs/:id` can be audited in its POPULATED state.
 * Only the columns JobDetail.tsx selects are present — anything else the view
 * exposes is masked from guests anyway. `date_needed` is a Postgres DATE, so
 * it must be "YYYY-MM-DD": a full ISO timestamp makes the dialog's date math
 * throw and the page falls into its error boundary.
 */
// GUEST_PREVIEW_JOB removed with the `job-detail-guest` row above — it mocked
// `open_jobs_browse` for an anonymous JobDetail render that can no longer happen.
// Public / unauthenticated surfaces. Every non-redirect anon route in
// src/App.tsx, plus the catch-all NotFound.
export const ANON_SCREENS: ScreenSpec[] = [
  { name: "landing", url: "/" },
  { name: "signup", url: "/signup" },
  { name: "login", url: "/login" },
  { name: "forgot-password", url: "/forgot-password" },
  { name: "reset-password", url: "/reset-password" },
  { name: "signup-pending", url: "/signup-pending" },
  { name: "account-banned", url: "/account-banned" },
  // Q1655: the email opt-out page. No signed link here, so it renders its
  // "This link isn't valid" state; a sweep must never press its button with a
  // real link.
  { name: "unsubscribe", url: "/unsubscribe" },
  { name: "legal-terms", url: "/legal?tab=terms" },
  { name: "legal-privacy", url: "/legal?tab=privacy" },
  { name: "legal-community", url: "/legal?tab=community" },
  // Public marketing / info routes — added 2026-08-15 with the coverage audit
  // (see the note in AUTHED_SCREENS). These are reachable without a session,
  // so they are the routes a stranger and a search crawler actually hit.
  { name: "help", url: "/help" },
  { name: "support", url: "/support" },
  { name: "sms-opt-in", url: "/sms-opt-in" },
  // F255 (owner 2026-11-11).
  { name: "fees", url: "/fees" },
  { name: "safety", url: "/safety" },
  // Owner 2026-11-16: the Holiday gift guides.
  { name: "gift-guides", url: "/gift-guides" },
  // 2026-11-18: one guide opens at /gift-guides/<slug>; "her" stands in for the shared guide page. It was "mom" until
  // the relationship pages were retired (owner 11-21: only Her, Him and Kids are live): /gift-guides/mom forwards to
  // /gift-guides/her now, so the row audited Her under Mom's name and the sweep reported ROUTE_BOUNCE (UI sweep 46792542375).
  { name: "gift-guide", url: "/gift-guides/her" },
  // 2026-11-20: a shared wish list (/gift-guides/list/<12-character code>); an unknown code paints the "isn't here" state.
  { name: "gift-wish-list", url: "/gift-guides/list/aaaaaaaaaaaa" },
  // 2026-11-20 fun features: the Secret Santa drawer, swipe, the planner, and a reveal link (an unknown code and token
  // paint the "this link doesn't work anymore" state).
  { name: "gift-secret-santa", url: "/gift-guides/draw-names" },
  { name: "gift-swipe", url: "/gift-guides/swipe" },
  { name: "gift-planner", url: "/gift-guides/planner" },
  // 2026-11-20: free printables (gift tags with names).
  // The old one-page address: it forwards to Gift tags (src/content/printables.ts printablesRedirect), so it is an alias.
  { name: "gift-printables", url: "/gift-guides/printables", redirectsTo: "/gift-guides/printables/gift-tags" },
  // 2026-11-21 (owner: each kind its own page): the three printables pages (the old address above forwards to Gift tags).
  { name: "gift-printables-tags", url: "/gift-guides/printables/gift-tags" },
  { name: "gift-printables-coloring", url: "/gift-guides/printables/coloring-books" },
  { name: "gift-printables-banners", url: "/gift-guides/printables/banners" },
  { name: "gift-secret-santa-reveal", url: "/gift-guides/secret-santa/aaaaaaaaaa/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
  // 2026-11-20: the Louisiana Holiday Hub (public, no sign-in).
  { name: "holidays", url: "/holidays" },
  { name: "holiday-hire", url: "/holidays/hire-a-helpr" },
  // 2026-11-29 (owner): the Small Business Saturday page is over; its address 308s to /gift-guides (vercel.json), so no screen.
  // OPS-4 town + service pages (src/lib/townPages.mjs): one of the 40 stands in for the shared page.
  { name: "hire-town", url: "/hire/handyman/lafayette" },
  { name: "terms-full", url: "/terms/full" },
  { name: "privacy-full", url: "/privacy/full" },
  // REMOVED 2026-08-24: /accessibility. The standalone page was orphaned —
  // no link anywhere reached it — and its one real control (Simple Mode)
  // duplicated the Profile Accessibility tab's Senior mode. Accessibility
  // settings live in Profile → Accessibility on every surface.
  // REMOVED 2026-08-22: /how-it-works, /become-a-partner, /community,
  // /enterprise, /evacuation, /impact, /local-guide, /parishes,
  // /parish/:slug (x3) and /browse-jobs. Their redirect stubs were deleted in
  // 2352466e, so every one of them rendered the NotFound page — the sweep
  // opened `/parishes`, measured the 404 screen, found it clean, and counted a
  // parish page as audited. Thirteen catalog rows, one screen, thirteen
  // "covered" ticks. `not-found` below already covers that screen once, on
  // purpose. The zz-catalog-routes-resolve test keeps this from recurring.
  //
  // /gift-card moved to AUTHED_SCREENS: it sits behind ProtectedRoute, so on
  // an ANON pass it renders /login, not itself. /benefits moved with it and was
  // then deleted outright on 2026-08-31 when the page was removed.
  { name: "privacy", url: "/privacy" },
  { name: "terms", url: "/terms" },
  { name: "rules", url: "/rules" },
  // 25 Days of Louisiana Giveaways (owner 2026-11-09). Dark behind sponsor_25days: while it is off each renders the
  // NotFound page; once on, the sponsor page, its alias and the rules page.
  { name: "sponsor-25days", url: "/sponsor" },
  { name: "sponsor-25days-alias", url: "/25days" },
  // Redirect since 2026-08-18 (page merged into /profile?tab=legal). Kept
  // for the same reason /privacy, /terms and /rules are: the Privacy Policy
  // and the App Store listing both publish this URL, so the catalog should
  // keep proving it does not 404. Note what this row actually captures — for
  // an ANON sweep it lands on /login (the destination is behind
  // ProtectedRoute), exactly as it did before the merge. The real screen is
  // covered by `profile-legal` in AUTHED_SCREENS below.
  { name: "browse-guest", url: "/browse" },
  // The GUEST job preview — the page a shared `/jobs/{id}?ref=share` link opens.
  //
  // Added 2026-08-17. This is the only way JobDetail is ever rendered:
  // src/pages/jobs/JobDetail.tsx:79 returns `<Navigate to="/home?quickApply=…">`
  // for any signed-in user, so the seven `/jobs/*` entries in AUTHED_SCREENS all
  // land on the dashboard and JobDetail itself had ZERO coverage in either
  // sweep, despite the catalog claiming six job-status variants. Verified from
  // the empty-state sweep's `landedOn` field, which is why that field exists.
  // …and the two entries below must render DIFFERENT branches, which they did
  // not until 2026-08-17. Neither sweep's default mocks cover
  // `open_jobs_browse` (the RLS-public masked view JobDetail reads), so the
  // fetch came back empty for BOTH ids and both rows audited the identical
  // "This job isn't available." screen — the populated branch, which is what a
  // shared link actually opens, was measured zero times. The rule below gives
  // the first id a real row so `job-detail-guest` audits the job, while
  // `…-dead` keeps its unmocked miss and stays the not-found case.
  // Still no `job-detail-guest` row, for a different reason now. /jobs/:id was
  // signed-in-only from 2026-09-02 until 2026-10-30, when guests got this page
  // back (shared links on Facebook met a login wall). These sweeps have no live
  // job id for a guest to open, so src/test/guestOpensSharedJobLink.test.tsx
  // covers the guest page and its private fields.
  { name: "not-found", url: "/this-route-does-not-exist" },
];


// Authenticated surfaces. EVERY protected route in src/App.tsx + EVERY one
// of the 18 Profile tabs (see Tab union in src/pages/profile/Profile.tsx). Each of
// these is captured under BOTH the customer and helper roles, since the
// same route renders different content per role (earnings/schedule/
// availability/credentials are helper-rich; payment/subscription/saved-
// helpers are customer-rich) — so this is the exhaustive matrix.
export const AUTHED_SCREENS: ScreenSpec[] = [
  { name: "dashboard", url: "/home" },
  {
    name: "dashboard-map",
    url: "/home",
    extraSetup: async (page) => {
      await toggleDashboardMap(page);
    },
  },
  { name: "posts", url: "/jobs?tab=posted" },
  // /posts (every old My Posts link) forwards to Jobs > Posted (PostsPage, Q2205): an alias of "posts".
  { name: "posts-redirect", url: "/posts", redirectsTo: "/jobs?tab=posted" },
  // Jobs settings (2026-10-19): the Jobs rows that left Profile.
  { name: "jobs-settings", url: "/jobs/settings" },
  // Board 89: one search across the sections (src/pages/search/SearchPage.tsx).
  { name: "search", url: "/search?q=chair" },
  // Q2437: Find a Helpr (src/pages/helprs/FindHelprs.tsx).
  { name: "find-helprs", url: "/helprs" },
  { name: "jobs", url: "/jobs?tab=working" },
  // Explore (the bottom bar's second slot, 2026-10-20): the four sections' switcher.
  { name: "explore", url: "/explore" },
  { name: "messages", url: "/messages" },
  { name: "post-job", url: "/post-job" },
  { name: "payment-success", url: "/payment-success" },
  { name: "complete-profile", url: "/complete-profile" },
  // The seeded account's profile is COMPLETE, so "complete-profile" above
  // redirects to /home and the sweep never saw the gate itself. Both
  // owner-found bugs of 2026-09-12 (missing ZIP check, Enter App vs Sign out
  // heights) lived on that unswept screen. This one serves the signed-in
  // user's own profile with no name and no legacy bypass, so the gate renders.
  // It is drawn only on the way to a commitment route (CompleteProfile.tsx alreadyComplete).
  { name: "complete-profile-incomplete", url: `/complete-profile?next=${encodeURIComponent("/post-job")}`, rules: [incompleteOwnProfile()] },
  { name: "user-profile", url: `/user/${FAKE_HELPER.id}` },
  // "Book me on Helpr" (B59): a Helpr's public booking page; an unknown id renders "This Helpr isn't available".
  { name: "book-helpr-missing", url: "/book/10000000-0000-4000-8000-00000000dead" },
  // Shareable profile link (LEAD-PROFILE-LINK): an unknown handle renders "This profile isn't available".
  { name: "public-profile-missing", url: "/u/no-such-member-x" },
  // Declutter (hidden switch 'declutter', created OFF): while it is off for the
  // sweep account each renders the NotFound page; once testers include it, the
  // real screens. Either way the route is visited.
  { name: "declutter", url: "/declutter" },
  { name: "declutter-sell", url: "/declutter/sell" },
  // The moving sale is Sell a bunch with a move-out date (lead 2026-10-30, one flow): /declutter/move only forwards
  // there (DeclutterMovePage, SELL_MOVE_PATH), so the screen row is the destination and the old link is an alias.
  { name: "declutter-sell-moving", url: "/declutter/sell?mode=moving" },
  { name: "declutter-move-redirect", url: "/declutter/move", redirectsTo: "/declutter/sell?mode=moving" },
  { name: "declutter-settings", url: "/declutter/settings" },
  { name: "declutter-how-it-works", url: "/declutter/how-it-works" }, // VD2 item 5 (owner 12-12)
  { name: "declutter-item-missing", url: "/declutter/item/10000000-0000-4000-8000-00000000dead" },
  // Quotes on jobs (hidden switch 'quotes', created OFF). The /quotes hub is
  // retired (owner 2026-10-19): the route is QuotesHubRedirect, which sends a
  // bare /quotes to Posts (/posts?quotes=1), so the row is an alias of "posts".
  // /posts itself forwards to Jobs > Posted since 2026-10-19 (Q2205), so the destination is that row.
  { name: "quotes", url: "/quotes", redirectsTo: "/jobs?tab=posted" },
  { name: "quotes-request-missing", url: "/quotes/request/10000000-0000-4000-8000-00000000dead" },
  { name: "quotes-send-missing", url: "/quotes/send/10000000-0000-4000-8000-00000000dead" },
  // Board 181: the tip moment (a missing tip renders its own "not paid yet" state).
  { name: "tip-missing", url: "/tips/10000000-0000-4000-8000-00000000dead" },
  // Rentals S1 (hidden switch 'rentals', created OFF): RentalsGate renders the
  // NotFound page while it is off for the sweep account; the real screens once
  // testers include it. Either way the route is visited.
  { name: "rentals", url: "/rentals" },
  { name: "rentals-request-missing", url: "/rentals/requests/10000000-0000-4000-8000-00000000dead" },
  { name: "rentals-invite-bad-token", url: "/rentals/invite/not-a-real-token" },
  // Homes -> Rent listings (RL1a): a listing that is not there, and the editor for a unit that is not the caller's.
  { name: "rentals-listing-missing", url: "/rentals/listings/10000000-0000-4000-8000-00000000dead" },
  { name: "rentals-listing-new-bad-unit", url: "/rentals/listings/new?unit=10000000-0000-4000-8000-00000000dead" },
  { name: "rentals-listing-edit-missing", url: "/rentals/listings/10000000-0000-4000-8000-00000000dead/edit" },
  // All 18 Profile tabs.
  { name: "profile-landing", url: "/profile" },
  { name: "profile-edit", url: "/profile?tab=profile" },
  { name: "profile-earnings", url: "/profile?tab=earnings" },
  { name: "profile-schedule", url: "/profile?tab=schedule" },
  { name: "profile-availability", url: "/profile?tab=availability" },
  { name: "profile-payment", url: "/profile?tab=payment" },
  { name: "profile-security", url: "/profile?tab=security" },
  { name: "profile-legal", url: "/profile?tab=legal" },
  { name: "profile-reviews", url: "/profile?tab=reviews" },
  { name: "profile-referral", url: "/profile?tab=referral" },
  { name: "profile-subscription", url: "/profile?tab=subscription" },
  { name: "profile-support", url: "/profile?tab=support" },
  { name: "profile-notifications", url: "/profile?tab=notifications" },
  // posted_jobs / completed_jobs were REMOVED from the Tab union. Sweeping them
  // graded a heading-less page for months: an unknown ?tab= rendered the nav
  // chrome with an empty content area. Profile now resolves any unrecognised
  // tab to `landing` (resolveTab in src/pages/profile/types.ts), so these two
  // URLs are just the landing tab under two extra names — not worth a cell.
  { name: "profile-accessibility", url: "/profile?tab=accessibility" },
  { name: "profile-warnings", url: "/profile?tab=warnings" },
  { name: "profile-credentials", url: "/profile?tab=credentials" },
  { name: "profile-saved-helpers", url: "/profile?tab=saved_helpers" },
  // You › Settings (board 52, 2026-10-20): Look, Your sections, Alerts, Your account, More, Log out.
  { name: "profile-settings", url: "/profile?tab=settings" },
  // Q2275 (board 91): You › Settings › Saved searches.
  { name: "profile-saved-searches", url: "/profile?tab=saved_searches" },

  // ── Routes added 2026-08-15 after a coverage audit ────────────────────────
  // The sweep reported "75 screens" but that counted theme/role VARIANTS, not
  // distinct routes — it was actually reaching 26 of the router's 68 paths.
  // A headline screen count that flatters coverage is worse than no count, so
  // every remaining route is enumerated here. Dynamic segments get concrete
  // fixture values; a route that redirects (many of these do, depending on
  // profile state) still gets audited, just as whatever it lands on.
  // RESTORED 2026-09-01. It was removed on 2026-08-23 because /analytics had
  // become a <Navigate> to /profile?tab=earnings, so the row would have audited
  // the Earnings tab under the wrong name and counted it twice. /analytics is a
  // real screen again — Advanced analytics, the Pro/Elite perk — and it is a
  // DIFFERENT screen from the Earnings tab, not the same body retitled. Note
  // that what it renders depends on the account's tier: an entitled helper gets
  // the dashboard, everyone else gets the upgrade offer. Both are real states
  // and both want auditing; the seeded audit helper is Elite.
  { name: "analytics", url: "/profile?tab=analytics" },
  { name: "auto-tip", url: "/profile?tab=auto_tip" },
  // Board 177: You → Money → Payout history (one payout opens in place) and Receipts.
  { name: "profile-payout-history", url: "/profile?tab=payout_history" },
  { name: "profile-receipts", url: "/profile?tab=receipts" },
  // REMOVED 2026-08-23: Family & Care is behind FAMILY_ENABLED, which is off
  // (owner: "it seems pointless — you literally just post the job on their
  // behalf"). With the routes unregistered both rows rendered NotFound and
  // counted as two clean screens — exactly the over-counting this catalog's
  // guard test exists to catch. Restore both when the flag flips back.
  // REMOVED 2026-08-22: `family-accept-empty` pointed at "/family/accept/".
  // The route is "/family/accept/:token" and React Router will not match an
  // EMPTY path segment, so that row rendered the 404 page, not the page's
  // bad-token branch. Verified in a browser. The branch it meant to reach is
  // already covered by the row above — `test-invite-token` is not a real
  // invite either, so it takes the same "invalid token" path.
  { name: "home-history", url: "/profile?tab=home_history" },
  // REMOVED 2026-08-22: /job-history's redirect stub was deleted in 2352466e,
  // so this row rendered the 404 page while reporting as the job-history
  // screen. The completed-work screen it meant to reach is `/work-record`
  // (the `?tab=completed_jobs` tab this comment used to name was itself
  // removed from the Tab union — see the Profile block above).
  // ⚠ These seven `/jobs/*` rows do NOT audit JobDetail. JobDetail.tsx:79
  // redirects every SIGNED-IN visitor to `/home?quickApply={id}` by
  // design (the dashboard owns the apply flow), so all seven land on the
  // dashboard and audit it a seventh time. The intent below — one row per
  // job_status so cancelled/disputed/in-progress each get looked at — has
  // never actually happened. They are kept because the redirect itself is a
  // contract worth regressing on, and because they cost nothing under
  // `seededOnly`; the page they were meant to cover is now audited as
  // `job-detail-guest` in ANON_SCREENS, which does not exist; see the note there.
  { name: "job-detail-1", url: "/jobs/10000000-0000-4000-8000-000000000001" },
  { name: "job-detail-2", url: "/jobs/10000000-0000-4000-8000-000000000002", seededOnly: true },
  { name: "job-detail-3", url: "/jobs/10000000-0000-4000-8000-000000000003", seededOnly: true },
  { name: "job-detail-4", url: "/jobs/10000000-0000-4000-8000-000000000004", seededOnly: true },
  { name: "job-detail-5", url: "/jobs/10000000-0000-4000-8000-000000000005", seededOnly: true },
  { name: "job-detail-6", url: "/jobs/10000000-0000-4000-8000-000000000006", seededOnly: true },
  // A job id that does not exist — the not-found branch is a real screen and
  // is the one most likely to render an empty shell with no heading.
  { name: "job-detail-missing", url: "/jobs/10000000-0000-4000-8000-00000000dead" },
  { name: "user-profile-customer", url: `/user/${FAKE_CUSTOMER.id}` },
  { name: "user-profile-missing", url: "/user/10000000-0000-4000-8000-00000000dead" },
  // Both were listed as ANON until 2026-08-22, where ProtectedRoute meant they
  // rendered the login screen and the sweep filed it under their name.
  { name: "profile-gift-card", url: "/profile?tab=gift_card" },
  // "benefits" (/benefits) removed 2026-08-31 with the page and its route —
  // the path now renders NotFound, which `not-found` already covers once.
  { name: "pets", url: "/profile?tab=pets" },
  // Settings › Your account › Blocked people (app audit A3-C16, 2026-10-29).
  { name: "profile-blocked", url: "/profile?tab=blocked" },
  // Jobs settings › When you work › Instant book (CMP-4, 2026-11-01): the private floors.
  { name: "profile-instant-book", url: "/profile?tab=instant_book" },
  // The alias rows for /activity, /availability, /earnings, /gift-card,
  // /saved-helprs, /saved-helpers, /schedule and /settings went with their
  // routes (Q194, 2026-09-23): every link now names the tab directly, and each
  // tab has its own row above.
  { name: "str-settings", url: "/profile?tab=str_settings" },
  { name: "work-record", url: "/profile?tab=work_record" },
  { name: "wrapped", url: "/profile?tab=wrapped" },
  // Shops slice 1 (hidden switch 'shops', created OFF): the NotFound page while
  // it is off for the sweep account, the real screens once testers include it.
  { name: "shops", url: "/shops" },
  { name: "shops-mine", url: "/shops/mine" },
  { name: "shops-orders", url: "/shops/orders" },
  { name: "shops-dashboard", url: "/shops/dashboard" },
  { name: "shop-missing", url: "/shops/10000000-0000-4000-8000-00000000dead" },
];



// Admin surface — gated by AdminRoute, which redirects to /home unless
// user_roles reports role=admin. Override that one table so the real Admin
// page renders.
//
// This list used to hold ONE entry, `/admin`, under a comment reading "captured
// once (admin is a single role-elevated customer)". That conflated one admin
// PERSONA with one admin SCREEN. `/admin` is a `?view=`-switched shell over 27
// distinct views (the `View` union in src/pages/admin/Admin.tsx), so the sweep was
// rendering `home` and reporting the whole admin surface clean while 26 views —
// payouts, disputes, fraud, parish tax, IDV, exports — were never loaded at
// all. Every admin defect found to date was found by hand, which is exactly
// what a 26-screen hole in the only automated net predicts.
//
// Mirror of the `View` union. When a view is added there, add it here: the gate
// below fails a screen that does not render, so a view listed here and broken is
// loud, whereas a view missing from here is silent — the failure mode this list
// exists to prevent.
export const ADMIN_VIEWS = [
  "analytics", "people", "jobs", "settings", "disputes",
  "notifications", "notiflogs", "reports", "support", "referrals",
  "subscriptions", "fraud", "audit", "health", "export", "payouts",
  // parishtax and geography were DELETED (owner: Stripe handles tax; geography
  // was redundant). They are out of this list because they are out of the app —
  // /admin coerces their old deep links to home now, so sweeping them would
  // just be re-testing the dashboard under two extra names.
  // "idv" was left behind here when the old ID queue was deleted (ab5817de),
  // so the sweep spent two days visiting a view that no longer existed and
  // silently grading the dashboard fallback instead. "idvreview" is the
  // narrow manual_review/failed appeal queue that replaced it (2026-08-29).
  "tiers", "idvreview", "marketing", "credentials",
  "exceptions",
  // stalled — the Stuck Jobs queue (2026-09-19). A job left `in_progress` with
  // no completion stamp on either side matched no sweep at all and held escrow
  // indefinitely; the new cron escalates it here at +48h for a HUMAN decision.
  // It is in this list because a queue about held money that no sweep ever
  // renders is exactly the blind spot that produced it.
  "stalled",
  // banreview — the queue the message-violation ladder escalates into now that
  // a permanent ban is a person's decision instead of something the offender's
  // own client handed itself (2026-08-25).
  "banreview",
  // "social" — the Facebook/Instagram auto-poster console. Distinct from
  // "marketing" above, which is the Resend email-campaign sender; they are two
  // separate systems that happen to share a word.
  "social",
  // shops — Shops orders (M4, 20261019071055): problems, unsent refunds, held payouts, strikes,
  // and "Record a refund made in Stripe". A money queue, so the sweep renders it.
  "shops",
  // growth — matchmaker "Post this job" links and who brings customers (B59).
  "growth",
  // Design audit area 10 #2/#3 (11-18): the Declutter queue (cards moved out of Settings), the one list of stage
  // previews, and 25 Days (redirects to /admin/sponsors).
  "declutter", "previews", "sponsors",
  // Gift lists (owner 11-21): gifts added from any store, waiting for our affiliate link (20261121221514).
  "wishlinks",
] as const;

const adminRules = () => [mockTable("user_roles", [{ role: "admin" }])];

export const ADMIN_SCREENS: ScreenSpec[] = [
  // `home` — the default view, reached with no ?view= param.
  { name: "admin", url: "/admin", rules: adminRules() },
  ...ADMIN_VIEWS.map((view) => ({
    name: `admin-${view.replace(/_/g, "-")}`,
    url: `/admin?view=${view}`,
    rules: adminRules(),
    // 25 Days has its own page; the admin view forwards there (design audit area 10, 11-18).
    ...(view === "sponsors" ? { redirectsTo: "/admin/sponsors" } : {}),
  })),
  // Q2585: the Declutter stage preview (made-up data, every request answered locally).
  { name: "admin-preview-declutter", url: "/admin/preview/declutter?stage=paid&side=buyer", rules: adminRules() },
  // The member job page at one stage, on made-up data (owner 2026-11-01; src/pages/admin/preview/JobPreviewPage.tsx).
  { name: "admin-preview-job", url: "/admin/preview/job?stage=working&viewer=poster", rules: adminRules() },
  // The member Messages page on made-up threads (lead 11-02; src/pages/admin/preview/MessagesPreviewPage.tsx).
  { name: "admin-preview-messages", url: "/admin/preview/messages?stage=inbox&side=poster", rules: adminRules() },
  // The sign-up screens after step 2 on a blank sample profile (Q2664 b; src/pages/admin/preview/OnboardingPreviewPage.tsx).
  { name: "admin-preview-onboarding", url: "/admin/preview/onboarding?stage=profile", rules: adminRules() },
  // 25 Days sponsors admin (owner 2026-11-09; src/pages/admin/sponsors/AdminSponsorsPage.tsx). Says "switched off" until sponsor_25days is on.
  { name: "admin-sponsors", url: "/admin/sponsors", rules: adminRules() },
];

/**
 * Layout measurements taken per screen.
 *
 * The sweep used to capture only a screenshot + an axe report, which meant a
 * human had to open 78 PNGs to notice anything. These are the checks that CAN
 * be decided mechanically, so they land in the JSON report as findings rather
 * than as pictures someone has to interpret.
 */
export interface LayoutReport {
  /** documentElement.scrollWidth - clientWidth. Must be 0. */
  overflowPx: number;
  /**
   * Elements wider than the viewport that NOTHING between them and <body>
   * clips — the CAUSE of real horizontal overflow, not just the symptom.
   *
   * The ancestor walk stops at <body> on purpose. `index.css` sets
   * `body { overflow-x: hidden }` as a global guard for the .full-bleed
   * negative-margin trick, so a naive "does any ancestor clip?" test finds
   * body every time and the check becomes vacuously empty. Excluding body
   * means: a decorative blur contained by its own `overflow-hidden` section is
   * fine (it is designed that way), while content that spills to the viewport
   * edge and is only saved by the global guard still reports — because that
   * content is clipped off-screen and unreachable, which is a real defect.
   */
  overflowOffenders: string[];
  /**
   * Wide elements that ARE clipped by an intermediate ancestor. Kept separate
   * rather than dropped: they are the known false-positive class (decorative
   * `-inset-*` halos, blurred gradient washes), and a reviewer chasing an
   * overflow report needs to see that they were considered and excluded.
   */
  clippedWideElements: string[];
  /** Visible text computed below the ds-9 (9px) floor. */
  belowTypeFloor: string[];
  /** Standalone controls under the 44px HIG/WCAG-2.5.5 minimum. */
  smallTapTargets: string[];
  /** Should be exactly 1. */
  h1Count: number;
  /** The text of each h1 found, so a 0/2 count is diagnosable from the report. */
  h1Texts: string[];
  /**
   * `document.title`. Captured because a page that never calls usePageMeta
   * shows either index.html's landing title (cold load) or the bare "Helpr"
   * that usePageMeta's cleanup resets to when the PREVIOUS page unmounts —
   * so the tab, history entry and bookmark all fail to name the page, and a
   * screen reader announces nothing useful on an SPA route change. Neither
   * failure is visible on the page itself, which is why a screenshot sweep
   * missed it entirely.
   */
  documentTitle: string;
  /**
   * Length of the VISIBLE text inside <main id="main-content">.
   *
   * This is the check the seeded sweep structurally could not make: with rows
   * present, every screen has text. The failure mode being hunted is a screen
   * that renders its chrome and then nothing — no empty-state copy, no "you
   * have no X yet", just a blank panel. Measured on #main-content specifically
   * so the persistent nav/banner chrome cannot mask a blank page.
   */
  mainTextLength: number;
  /** First ~120 chars of that text, so a low count is diagnosable. */
  mainTextSample: string;
  /** console.error / warn / unhandled rejection seen while loading. */
  consoleIssues: string[];
}

/**
 * Measure the layout rules that can be decided without a human eye.
/**
 * Block until deferred overlays have mounted AND every running CSS animation
 * has finished, so axe never samples a half-faded element.
 *
 * Why this exists: OnboardingTour opens on a `setTimeout(…, 1500)` and its
 * card fades opacity 0 → 1 over ~330ms. The sweep's fixed post-load settle
 * lands *before* that, so axe would start scanning and the dialog would pop up
 * mid-scan — axe then multiplied the title's near-black --ink-deep by an
 * opacity of ~0.35 and reported impossible contrast failures on
 * `#onboarding-tour-title` (1.39:1 / 1.83:1 / 2.78:1 on three different runs,
 * with a DIFFERENT fg AND bg colour each time — the tell that the sample, not
 * the colour, was wrong; settled, the same node has no violation at all).
 *
 * `performance.now()` is relative to navigation start, so on a screen that
 * already took longer than the overlay delay this costs nothing.
 */
export async function settleAnimations(page: Page, minMs = 2200): Promise<void> {
  await page
    .waitForFunction((min) => performance.now() > min, minMs, { timeout: 10_000 })
    .catch(() => undefined);
  // Then let any in-flight fade/zoom finish. Infinite animations (spinners,
  // pulse rings) never finish, so they are excluded rather than waited on.
  await page
    .waitForFunction(
      () =>
        !document
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" &&
              Number.isFinite((a.effect?.getComputedTiming().activeDuration as number) ?? Infinity),
          ),
      undefined,
      { timeout: 5_000, polling: 100 },
    )
    .catch(() => undefined);

  // Finally, wait for OPACITY to hold still.
  //
  // The two waits above are not enough, and the gap they leave produced a
  // load-dependent false finding: `helper-jobs` (which redirects to
  // /home) failed axe with `#f9f5f3 on #f3f2f2 = 1.03:1` on four nodes —
  // near-white text on near-white background, i.e. an element sampled at
  // ~0 opacity — but only when the sweep ran with 3 parallel workers. Alone it
  // passed three times out of three. The same /home route reached
  // DIRECTLY was clean in the same run.
  //
  // Cause: framer-motion drives page transitions with requestAnimationFrame
  // and inline styles, NOT the Web Animations API, so `document.getAnimations()`
  // is blind to them. And `minMs` is measured from NAVIGATION start, so a
  // redirect that fires late (slow machine, loaded worker) can begin its fade
  // AFTER the 2.2s mark and still be mid-flight when axe scans.
  //
  // So: sample every element's computed opacity and require three consecutive
  // identical readings (~360ms of stillness). Elements with a running CSS
  // animation are excluded — an `animate-pulse` skeleton would otherwise never
  // stabilise and every screen would eat the full timeout.
  await page
    .waitForFunction(
      () => {
        const w = window as Window & { __sweepOpacitySig?: { v: string; n: number } };
        const animated = new Set(
          document
            .getAnimations()
            .map((a) => (a.effect as KeyframeEffect | null)?.target)
            .filter((t): t is Element => !!t),
        );
        const sig = Array.from(document.querySelectorAll("#root *"))
          .filter((e) => !animated.has(e))
          .map((e) => getComputedStyle(e).opacity)
          .join(",");
        const prev = w.__sweepOpacitySig;
        if (!prev || prev.v !== sig) {
          w.__sweepOpacitySig = { v: sig, n: 1 };
          return false;
        }
        prev.n += 1;
        return prev.n >= 3;
      },
      undefined,
      { timeout: 6_000, polling: 120 },
    )
    .catch(() => undefined);
}

/**
 * Measure layout invariants for the current page.
 *
 * Runs in the page. Every check filters to VISIBLE elements first — a hidden
 * 0x0 desktop-only node measured at 375px was a false-positive class in a
 * previous audit, so absence of that filter is itself a bug.
 */
export async function measureLayout(page: Page): Promise<LayoutReport> {
  return page.evaluate(() => {
    const de = document.documentElement;
    const vis = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const cs = getComputedStyle(e);
      return cs.visibility !== "hidden" && cs.display !== "none" && parseFloat(cs.opacity) > 0.05;
    };

    // Does an ancestor STRICTLY BETWEEN this element and <body> clip on the
    // x-axis? See the note on `overflowOffenders` for why body/html are
    // excluded from the walk.
    const clippedByAncestor = (e: Element): boolean => {
      let p = e.parentElement;
      while (p && p !== document.body && p !== de) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === "hidden" || ox === "clip" || ox === "auto" || ox === "scroll") return true;
        p = p.parentElement;
      }
      return false;
    };

    const overflowOffenders: string[] = [];
    const clippedWideElements: string[] = [];
    document.querySelectorAll("#root *").forEach((e) => {
      if (!vis(e)) return;
      const r = e.getBoundingClientRect();
      if (r.width <= de.clientWidth + 1) return;
      const label = `${e.tagName}.${String((e as HTMLElement).className || "").slice(0, 36)} @${Math.round(r.width)}px`;
      if (clippedByAncestor(e)) clippedWideElements.push(label);
      else overflowOffenders.push(label);
    });

    const belowTypeFloor: string[] = [];
    const smallTapTargets: string[] = [];
    document.querySelectorAll("#root *").forEach((e) => {
      if (!vis(e)) return;
      if (e.children.length === 0 && (e.textContent ?? "").trim()) {
        const fs = parseFloat(getComputedStyle(e).fontSize);
        if (fs < 9) belowTypeFloor.push(`${fs}px "${(e.textContent ?? "").trim().slice(0, 24)}"`);
      }
    });
    document.querySelectorAll("#root button,#root a[href],#root [role=button]").forEach((e) => {
      if (!vis(e)) return;
      // Skip links inside running prose — an inline link in a sentence is not
      // a standalone control and is not expected to be 44px tall.
      if (e.closest("p") || e.closest("li")) return;
      if (getComputedStyle(e).display === "inline") return;
      // Skip-to-content links are deliberately 1px until focused; they are an
      // accessibility feature, not an undersized control.
      if (/skip to/i.test((e.textContent ?? "").trim())) return;
      const r = e.getBoundingClientRect();
      if (r.height < 44) {
        const label = (e.textContent ?? "").trim().slice(0, 20) || e.getAttribute("aria-label") || e.tagName;
        smallTapTargets.push(`${label} @${Math.round(r.height)}px`);
      }
    });

    // innerText, not textContent: innerText already respects display:none and
    // visibility:hidden, so an sr-only-but-present heading still counts (it is
    // read aloud) while a hidden tab panel's copy does not inflate the count.
    const main = document.querySelector<HTMLElement>("#main-content");
    const mainText = (main?.innerText ?? "").replace(/\s+/g, " ").trim();

    const h1s = Array.from(document.querySelectorAll("#root h1"));

    return {
      overflowPx: de.scrollWidth - de.clientWidth,
      overflowOffenders: overflowOffenders.slice(0, 5),
      clippedWideElements: [...new Set(clippedWideElements)].slice(0, 5),
      belowTypeFloor: [...new Set(belowTypeFloor)].slice(0, 5),
      smallTapTargets: [...new Set(smallTapTargets)].slice(0, 8),
      h1Count: h1s.length,
      h1Texts: h1s.map((h) => (h.textContent ?? "").trim().slice(0, 60)),
      documentTitle: document.title,
      mainTextLength: mainText.length,
      mainTextSample: mainText.slice(0, 120),
      consoleIssues: [],
    };
  });
}
