/**
 * Every /admin?view=* renders on PROD, as the admin-e2e account, at 375,
 * without ANY error screen: no route or app crash, no "couldn't load" data
 * failure, no "couldn't verify your access" gate. The view list is parsed from
 * the `View` union in src/pages/admin/Admin.tsx, so a new view is checked the day it
 * is added.
 *
 * Origin (2026-09-12): the mocked visual sweep captured "This page hit a
 * problem" on /admin?view=tiers. Reads only: every Supabase write is refused
 * at the wire, except named read RPCs.
 *
 * 2026-09-13: the first version failed only on crashes and merely annotated a
 * "couldn't load" state, so /admin?view=support showed "We couldn't load the
 * support queue" and passed. The cause was this spec: `admin_support_queue` is
 * a read RPC whose name matched none of the read prefixes, so the firewall
 * refused it. Every refused request is now named in the failure message, so a
 * load failure the firewall caused says which call it blocked.
 */
import { expect, test } from "../prodTest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findErrorScreen, readScreenText } from "../errorScreens";
import { isStorageSignPath } from "../readRpc";
import { isDeclaredReadRpcPath } from "../../scripts/audit/declaredReadRpcs.mjs";
import { READ_RPC, WRITE_RPC, adminRpcNames } from "../adminRpcClassification";
import { isConsentAcceptance, newUserContext, sessionFor, settle, SUPABASE_URL } from "./harness";
import { CRUSHED_MIN_PX, readCrushedText } from "./crushedText";

function adminViews(src = readFileSync(join(process.cwd(), "src/pages/admin/Admin.tsx"), "utf8")): string[] {
  const m = /type View\s*=\s*([^;]+);/.exec(src);
  if (!m) throw new Error("Could not find `type View` in src/pages/admin/Admin.tsx");
  return [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
}

const VIEWS = adminViews();

// Shown able to fail on the exact miss this file's own comment describes: a
// READ whose name carries no read verb, so the firewall refuses it and the
// screen renders a load failure while the app is fine. Renaming the support
// queue's CALL SITE leaves it matched by neither READ_RPC nor WRITE_RPC, which
// is the state `admin_support_queue` (2026-09-13) and `admin_stalled_job_queue`
// (2026-09-19) were each in before someone noticed by hand.
// @mutate src/components/admin/AdminSupport.tsx | rpc("admin_support_queue" | rpc("admin_support_items"

// CRUSHED TEXT (Q?idv-phone-row): no clipped text box on any admin view at 375
// may be squeezed under CRUSHED_MIN_PX (see crushedText.ts). Shown able to fail:
// the mutation stops the IDV row's name line wrapping, which puts the status
// badge back beside the name and crushes it.
// @mutate src/components/admin/AdminIDVReview.tsx | <IdvStatusBadge failed={isFailed} className="hidden sm:inline-flex" /> | <IdvStatusBadge failed={isFailed} className="inline-flex shrink-0" />

test("the admin view inventory is parsed (non-empty, includes tiers)", () => {
  expect(VIEWS.length).toBeGreaterThan(10);
  expect(VIEWS).toContain("tiers");
});

test("the read allow-list passes the support queue and still refuses writes", () => {
  expect(READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/admin_support_queue`)).toBe(true);
  expect(READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/admin_stalled_job_queue`)).toBe(true);
  expect(READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/admin_support_queue_resolve`)).toBe(false);
  expect(READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/admin_stalled_job_queue_resolve`)).toBe(false);
  expect(READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/admin_ban_user`)).toBe(false);
});

/**
 * Minting a signed URL is a POST that reads: it writes nothing and returns a
 * link to an object the caller may already see (2026-09-24: the firewall
 * refused it, and /admin?view=credentials showed "Couldn't load preview" on a
 * healthy screen). Shared with harness.ts `writeFirewall` via `isStorageSignPath`.
 */
const READ_STORAGE = { test: (url: string) => isStorageSignPath(new URL(url).pathname) };

test("the storage read allow-list passes signing and still refuses uploads", () => {
  expect(READ_STORAGE.test(`${SUPABASE_URL}/storage/v1/object/sign/user-documents/u/credentials/x.png`)).toBe(true);
  expect(READ_STORAGE.test(`${SUPABASE_URL}/storage/v1/object/user-documents/u/credentials/x.png`)).toBe(false);
  expect(READ_STORAGE.test(`${SUPABASE_URL}/storage/v1/object/avatars/u/avatar.png`)).toBe(false);
});

/**
 * PREVENT, DON'T CHASE (2026-09-20). `admin_stalled_job_queue` shipped on
 * 2026-09-19 and the very next run of this suite showed "We couldn't load the
 * stuck-job queue" on /admin?view=stalled — a READ the firewall above refused
 * because its name carries no read verb, the same class of miss
 * `admin_support_queue` caused on 2026-09-13 and which was then fixed one name
 * at a time. The screen under test looked broken and the app was fine.
 *
 * So the list stops being a list someone has to remember. Every RPC the admin
 * source calls must be CLASSIFIED — matched by READ_RPC, or named in
 * WRITE_RPC — and the day an admin screen calls a new one, this fails naming
 * it, before a nightly reports it as a load failure on the screen.
 *
 * It cannot say which way a new name belongs; that is a live check
 * (`pg_proc.provolatile`, `pg_get_functiondef`) and the reason it fails loudly
 * rather than guessing.
 */
test("every RPC the admin surface calls is classified read or write", () => {
  const names = adminRpcNames();
  expect(names.length, "no RPC call sites found under src/components/admin — the scanner is broken").toBeGreaterThan(5);
  const unclassified = names.filter(
    (n) => !READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/${n}`) && !WRITE_RPC.has(n),
  );
  expect(
    unclassified,
    `these admin RPCs are neither in READ_RPC nor WRITE_RPC:\n  ${unclassified.join("\n  ")}\n` +
      "Check pg_proc.provolatile / pg_get_functiondef on prod, then add each to the right one. " +
      "A read left unclassified makes its own screen render a load failure in this suite.",
  ).toEqual([]);
  // A name cannot be both: that would mean the firewall passes a write.
  const both = [...WRITE_RPC].filter((n) => READ_RPC.test(`${SUPABASE_URL}/rest/v1/rpc/${n}`));
  expect(both, "classified as a write but the read firewall passes it").toEqual([]);
});

/**
 * SEEDED ROWS STAY HIDDEN. Until 2026-12-23 this asserted the opposite (Q238, 2026-10-13: the queue must show the
 * seeded name). The owner's rule since is that no test account shows on an admin screen (seedRows.ts), so that check
 * could only fail. What is LOST: these three queues are not seen populated on prod by any test; the populated render
 * is covered on fixtures only (src/test/adminViewsPopulated.test.tsx).
 *
 * The IDV review, ban review, exception (and, until 2026-11-04, expired-subscription) views had never
 * shown a row on prod. scripts/audit/prod-seed.mjs --apply (run before this
 * suite in every prod-audit leg) puts one row in each, on an account it owns;
 * no view may show that account's name. The names are the seeder's own
 * OWNED full names, read from its source so the two cannot drift.
 */
const seedSrc = readFileSync(join(process.cwd(), "scripts/audit/prod-seed.mjs"), "utf8");
const ownedName = (key: string): string => {
  const m = new RegExp(`\\n  ${key}: \\{[^\\n]*?full_name: "([^"]+)"`).exec(seedSrc);
  if (!m) throw new Error(`prod-seed.mjs: no OWNED.${key} full_name`);
  return m[1];
};
const POPULATED_BY_SEED: Record<string, string> = {
  idvreview: ownedName("denied"),
  banreview: ownedName("banned"),
  exceptions: ownedName("pending"),
  // subscriptions left 2026-11-04 with AdminSubscriptions (memberships retired; `type View` in Admin.tsx no longer
  // has it), so this test went red at baseline on "expected VIEWS to contain subscriptions" (prod-audit 42088200102).
};

/** Views Admin.tsx sends to a page of their own; the redirect is the screen, so that page is what gets judged. */
const MOVED_VIEWS: Record<string, string> = Object.fromEntries(
  [...readFileSync(join(process.cwd(), "src/pages/admin/Admin.tsx"), "utf8").matchAll(/case "([a-z_]+)": return <Navigate to="(\/admin\/[a-z-]+)" replace \/>/g)].map((m) => [m[1], m[2]]),
);

test("every seeded admin queue names a view that exists and a seeded account", () => {
  for (const [view, name] of Object.entries(POPULATED_BY_SEED)) {
    expect(VIEWS, view).toContain(view);
    expect(name.length, view).toBeGreaterThan(3);
  }
  expect(Object.keys(POPULATED_BY_SEED).length).toBe(3);
});

for (const view of VIEWS) {
  test(`/admin?view=${view} renders without an error screen`, async ({ browser, request }, info) => {
    const admin = await sessionFor(request, "admin");
    const ctx = await newUserContext(browser, admin);
    const blocked: string[] = [];
    await ctx.route(`${SUPABASE_URL}/**`, async (route) => {
      const req = route.request();
      const m = req.method();
      if (m === "GET" || m === "HEAD" || m === "OPTIONS" || READ_RPC.test(req.url()) || isDeclaredReadRpcPath(new URL(req.url()).pathname) || READ_STORAGE.test(req.url()) || /\/auth\/v1\/(token|user)/.test(req.url())) return route.continue();
      // The terms re-consent acceptance, and nothing else — see
      // `isConsentAcceptance` in harness.ts. This firewall is armed before the
      // first goto, so without the exception the gate it raises can never be
      // cleared here, and /admin is judged through a scrim.
      if (isConsentAcceptance(m, new URL(req.url()).pathname, req.postData())) return route.continue();
      blocked.push(`${m} ${req.url().replace(SUPABASE_URL, "")}`);
      await route.abort("blockedbyclient").catch(() => {});
    });
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/admin?view=${view}`);
    await settle(page, 1500);
    await page.screenshot({ path: info.outputPath(`admin-${view}.png`) });
    /**
     * NAME THE ACCOUNT AND THE REASON (2026-09-20). This assertion read
     * "admin-e2e was bounced off /admin" and nothing else, so 26 identical
     * failures a night said only that something was wrong with /admin. The
     * actual destination was /complete-profile, not /home: the account
     * PLAYWRIGHT_ADMIN_EMAIL points at had `avatar_url` NULL, which is one of
     * ProtectedRoute's Big-7 gate fields, so it never reached AdminRoute at
     * all and the admin surface was never exercised. A bounce to
     * /complete-profile is a fact about the ACCOUNT; a bounce to /home is
     * a fact about its ROLE; they are different bugs and the message now says
     * which one happened, on whose account.
     */
    const landed = new URL(page.url()).pathname;
    const why =
      landed === "/complete-profile"
        ? " — the profile gate, not the admin gate: this account is missing one of " +
          "ProtectedRoute's Big-7 fields (full_name, avatar_url, date_of_birth, phone, location). " +
          "Point PLAYWRIGHT_ADMIN_EMAIL at the seeded admin (scripts/audit/prod-seed.mjs), or complete this profile."
        : landed === "/home"
          ? " — the admin gate: the role lookup came back CONFIRMED not-admin for this account."
          : landed === "/login"
            ? " — the session was not accepted; it is signed out."
            : "";
    expect(
      landed,
      `admin-e2e was bounced off /admin (view=${view}) to ${landed}${why}\nsigned in as: ${admin.user.email ?? admin.user.id}`,
    ).toBe(MOVED_VIEWS[view] ?? "/admin");
    // Not body innerText: /admin?view=health lists stored alert titles such as
    // "Error screen shown: We couldn't load your account." inside
    // [data-quoted-log]; readScreenText lets findErrorScreen skip them (Q101).
    const screen = await page.evaluate(readScreenText).catch(() => ({ text: "", quoted: [] as string[] }));
    const found = findErrorScreen(screen, []);
    expect(
      found,
      `/admin?view=${view}: ${found?.name} — ${found?.excerpt}\nrefused at the wire: ${blocked.join(", ") || "nothing"}`,
    ).toBeNull();
    const seeded = POPULATED_BY_SEED[view];
    if (seeded) {
      // Owner 2026-10-25, 2026-10-27, 2026-11-04 (seedRows.ts): no test account ever shows on an admin screen. The seeder
      // puts a real queue row on this account, so its absence is a measurement, not an empty queue.
      // The list must have finished loading first: a skeleton holds no name either.
      await expect(page.locator("[data-skeleton]").filter({ visible: true }), `/admin?view=${view} is still loading`).toHaveCount(0, { timeout: 15_000 });
      await expect(
        page.getByText(seeded, { exact: false }),
        `/admin?view=${view} shows a test account (${seeded}); admin screens drop every test row (seedRows.ts)`,
      ).toHaveCount(0);
    }
    const crushed = await page.evaluate(readCrushedText, CRUSHED_MIN_PX);
    expect(
      crushed,
      `/admin?view=${view} at 375: text squeezed under ${CRUSHED_MIN_PX}px by its row (a shrink-0 sibling took its width):\n` +
        crushed.map((c) => `  ${c.width}px wide, needs ${c.scrollWidth}px: "${c.text}"`).join("\n"),
    ).toEqual([]);
    await ctx.close();
  });
}
