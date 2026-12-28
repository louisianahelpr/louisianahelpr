/**
 * CLASS CHECK — every address the app hands a person opens a real page.
 *
 * Owner, 2026-09-24: the tab addresses were renamed to match the tabs
 * (/home, /posts, /jobs) with no redirects, and every retired address is to be
 * "never ever mentioned again". A list of retired addresses cannot keep that
 * promise: it names them, and it only catches the ones someone remembered.
 * This check is the other way round. It takes the routes App.tsx actually
 * serves and fails on any in-app address, anywhere we mint one, that none of
 * them serves:
 *   - app source, edge functions and api/ (tests excluded),
 *   - the universal-link claims (AASA) and the sitemap,
 *   - every SQL function as the migrations leave it (the notification links
 *     the database writes), via the same replay notificationRestatements uses.
 * And App.tsx serves no redirect-only route: a link goes to the page itself
 * (except the exact owner-named OWNER_REDIRECT_ROUTES list).
 *
 * Things that look like a path but are not an app address (a REST path, a
 * file in public/, a vendor API path) are listed in NOT_APP_ADDRESSES, exactly
 * and two-way: an entry nothing emits any more fails too.
 */
// @mutate src/lib/nativeLaunchRoute.ts | "/jobs", | "/my-jobs",
// @mutate supabase/functions/review-nag-cron/index.ts | surface: "/jobs" | surface: "/activity"
// @mutate supabase/migrations/20261228140800_alerts_say_the_town_never_the_street.sql | v_link := '/home?job=' \|\| v_job.id::text; | v_link := '/dashboard?job=' \|\| v_job.id::text;
// @mutate public/.well-known/apple-app-site-association | { "/": "/posts", "comment" | { "/": "/earnings", "comment"
// @mutate src/App.tsx | <Route path="/posts" element={ | <Route path="/posts-old" element={<Navigate to="/posts" />} /><Route path="/posts" element={
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { walkSource, readSource } from "./helpers/walkSource";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";

const REPO = resolve(__dirname, "..", "..");
const APP = join(REPO, "src", "App.tsx");

// @two-way src/test/everyLinkIsARealRoute.test.ts:stale NOT_APP_ADDRESSES entry
const NOT_APP_ADDRESSES: Record<string, string> = {
  "/rest": "our own database address (serverTrouble.ts tells a read from a write by it), not a page",
  "/v2": "PayPal REST API paths (/v2/checkout/orders, /v2/payments/captures) that the payments layer calls on api-m.paypal.com, not app addresses",
  "/v": "the PayPal client's own path check (paypalClient.ts: a request path must start with /v), not an address",
  "/v1": "Stripe API path /v1/tax/locations (shop-checkout makes a Stripe Tax location through stripe.rawRequest), not an app address",
  "/_vercel": "Vercel's image optimiser path (src/lib/imageUrl.ts), served by Vercel",
  "/auth": "Supabase OAuth callback and GoTrue paths; stay in the browser (AASA excludes /auth/*)",
  "/:id": "ops_route_key's placeholder for an id segment",
  "/9j": "the base64 start of a JPEG (declutter-ai-draft room photos check it), not an address",
  "/avatars": "storage object path (avatars bucket)",
  "/wanted": "storage object path <uid>/wanted/<wanted id>/<file> (declutter-photos bucket; declutter_admin_take_down_wanted queues a taken-down Wanted post's photos for purge, 20261212194402)",
  "/credentials": "storage object path (credential documents)",
  "/shop-permits": "storage object path (user-documents bucket, shop permit documents; shops_submit_permit, 20261110195956)",
  "/shop-requests": "storage object path <uid>/shop-requests/<request id>/<uuid> (shop-request-photos bucket; shops_custom_request_photo_slot, 20261222070303)",
  "/disputes": "storage object path (dispute evidence)",
  "/proof-photos": "storage object path (proof-photos bucket; proof_photo_object_attached matches a job's photo URLs by it, 20261123090717)",
  "/functions": "Supabase edge-function REST path",
  "/message-attachments": "storage bucket path",
  "/preview": "auth-email-hook's own admin preview endpoint",
  "/storage": "Supabase Storage path",
  "/revisions": "storage object path <job id>/revisions/<file> (proof-photos bucket; rpc_request_fix accepts only the job's own fix photos, 20261221202009; 2026-12-22)",
  "/s": "the typed-signature mark on a signed lease PDF (\"/s/ Dana Smith\", src/lib/rentals/leasePdf.ts), not an address",
  "/landing": "public/landing/ static photos on the landing page (LandingProof.tsx), served as files, not an app address",
  "/printables": "public/printables/ free holiday printables (tag designs, PDFs, share card; src/content/printables.ts), served as files, not an app address",
  "/ota": "public/ota/ios/ signed iOS live-update manifest and files (src/lib/ota/otaManifest.ts, docs/OTA_UPDATES.md), served as files, not an app address",
  "/fonts": "public/fonts/ self-hosted brand font files the emails load (email-templates/styles.ts @font-face), served as files, not an app address",
  "/ti": "Apple MapKit CDN path (cdn.apple-mapkit.com/ti/csr/) that csp-report classifies as vendor noise",
  "/events": "Meta's Conversions API Gateway path (POST /events?cee=... on the pixel's *.on.aws / *.cloud.run hosts) that csp-report classifies as known noise, not an app address",
  "/profile.php": "Facebook's own profile path (www.facebook.com/profile.php?id=...) that a shop's Facebook link is matched on and rebuilt to (src/lib/shops/links.ts, shop_link_normalize in 20261203192627_shops_social_pages.sql), not an app address",
  "/visit": "the per-visit price suffix on a series job card (\"$40/visit\", jh.offer.perVisitShort in enJobsHelpr.ts and AppliedJobCard.tsx, fix queue 12-03 Q3-22 FTU-0332), words, not an address",
  "/visita": "the Spanish per-visit price suffix (\"$40/visita\", jh.offer.perVisitShort in esJobsHelpr.ts, fix queue 12-03 Q3-22 FTU-0332), words, not an address",
  "/tr": "the Meta Pixel's www.facebook.com/tr/ endpoint (its blocked form-POST fallback) that csp-report classifies as known noise, not an app address",
};

/**
 * Redirect-only routes the OWNER asked for, by name, exactly and two-way (an
 * entry whose route is no longer a redirect fails too). Q194's "no legacy
 * redirects" still holds for every other address.
 */
// @two-way src/test/everyLinkIsARealRoute.test.ts:stale OWNER_REDIRECT_ROUTES entry
const OWNER_REDIRECT_ROUTES: Record<string, string> = {
  "/declutter/wanted/new":
    "owner 2026-11-09 (UI audit F130, the owner-approved fix list: \"Route it to the Wanted composer (or redirect to /declutter?tab=wanted)\"): the obvious address for a new Wanted post opens the composer (wantedAskHref(\"\")) instead of the 404",
  "/helpdesk":
    "owner's whole-app audit 11-10, findings F471/F415/F234 (fix list the owner sent to Builder 2): \"Redirect /helpdesk to /help\" — people told to go to 'helpdesk' landed on the 404",
  "/settings":
    "owner's whole-app audit 11-10, finding F415 (fix list the owner sent to Builder 2): \"Redirect ... /settings to ... /profile?tab=settings\" — the address people type for their settings was a 404",
  "/profile/security":
    "owner's whole-app audit 11-10, finding F455 (fix list the owner sent to Builder 2): \"Redirect /profile/security to /profile?tab=security\" — old links and emails that say 'security' dead-ended",
  "/quotes":
    "owner 2026-10-19: the quotes hub is retired into Post a job / Jobs / My Jobs / Posts and old hub links (stored quote notices, Q2177) send the person to the new home (QuotesHubRedirect)",
  "/jobs/new":
    "exec review E1 (owner 12-7: \"fix what Muse found\"): a guessed post-a-job address opened /jobs/:id's \"This job isn't available\"; it opens Post a job instead (vercel.json redirects the same path on a cold load)",
  "/jobs/post":
    "exec review E1 (owner 12-7: \"fix what Muse found\"): a guessed post-a-job address opened /jobs/:id's \"This job isn't available\"; it opens Post a job instead (vercel.json redirects the same path on a cold load)",
  "/job/new":
    "exec review E1 (owner 12-7: \"fix what Muse found\"): a guessed post-a-job address opened /jobs/:id's \"This job isn't available\"; it opens Post a job instead (vercel.json redirects the same path on a cold load)",
  "/new-job":
    "exec review E1 (owner 12-7: \"fix what Muse found\"): a guessed post-a-job address opened /jobs/:id's \"This job isn't available\"; it opens Post a job instead (vercel.json redirects the same path on a cold load)",
  "/post-a-job":
    "exec review E1 (owner 12-7: \"fix what Muse found\"): a guessed post-a-job address opened /jobs/:id's \"This job isn't available\"; it opens Post a job instead (vercel.json redirects the same path on a cold load)",
};

/** App.tsx routes: path pattern → element source. */
function routes(): { path: string; element: string }[] {
  const code = blankComments(readFileSync(APP, "utf8"));
  return [...code.matchAll(/<Route\s+path="([^"]+)"\s+element=\{([\s\S]*?)\}\s*\/>/g)].map((m) => ({
    path: m[1],
    element: m[2],
  }));
}

const ROUTE_PATHS = routes().map((r) => r.path);
const PATTERNS = routes()
  .map((r) => r.path)
  .filter((p) => p !== "*")
  .map((p) => new RegExp(`^${p.replace(/:[A-Za-z_]+/g, "[^/]+")}$`));

/** A path, or a path prefix ending in "/" (a template like `/jobs/${id}`), that some route serves. */
function served(path: string): boolean {
  const probe = path.endsWith("/") && path !== "/" ? `${path}x` : path.replace(/(.)\/$/, "$1");
  if (PATTERNS.some((re) => re.test(probe))) return true;
  // A section prefix used with startsWith ("/declutter/" lights the Declutter tab on /declutter/sell and
  // /declutter/item/:id) is served when App.tsx serves the section root AND at least one route under it.
  return path.endsWith("/") && path !== "/" && served(path.slice(0, -1)) && ROUTE_PATHS.some((p) => p.startsWith(path) && p.length > path.length);
}

/** A path at the start of a string literal (JS quotes, SQL quotes) or after our own host. */
const PATH_AT_START = /(?:["'`]|louisianahelpr\.com)(\/[A-Za-z0-9_\-.:/]*)(?=[?#"'`&\s)$]|$)/g;

function misses(text: string, found: Set<string>, where: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PATH_AT_START)) {
    const path = m[1];
    if (path.startsWith("//")) continue; // protocol-relative URL
    const seg = `/${path.split("/")[1]}`;
    if (path.length > 80) continue; // base64 payload (an inlined PNG), not a path
    if (seg in NOT_APP_ADDRESSES) {
      found.add(seg);
      continue;
    }
    // A Vercel function (www/api/shop-photo, src/lib/shopPhotoBase.ts): only when api/<name>.ts is there (2026-12-22).
    const fn = /^\/api\/([a-z0-9-]+)$/.exec(path)?.[1];
    if (fn && existsSync(join(REPO, "api", `${fn}.ts`))) continue;
    if (/\.[a-z0-9]+$/i.test(seg) && existsSync(join(REPO, "public", seg))) continue;
    // A static file deeper in public/ (/gift-guides/og/landing.jpg) is served by Vercel as-is.
    if (/\.[a-z0-9]+$/i.test(path) && existsSync(join(REPO, "public", path))) continue;
    // A folder in public/ that a module joins file names onto ("/gift-guides/deals/stores/" + "<store>.webp", the deals
    // pages' store photos, holiday fixes 1121d): every file under it is a static file Vercel serves as-is.
    if (path.endsWith("/") && path.length > 2 && existsSync(join(REPO, "public", path))) continue;
    // A route prefix used with startsWith ("/user" for /user/:userId) is served when a child of it is.
    // A prefix ending in "/" for a route two segments deep ("/hire/" for /hire/:service/:town) is served when a grandchild is.
    if (!served(path) && !served(`${path}/x`) && !(path.endsWith("/") && served(`${path}x/x`))) out.push(`${where} :: ${path}`);
  }
  return out;
}

/** SQL's '/a/' || l.id::text || '/edit' as one address, '/a/x/edit': the pieces alone are not addresses. A LIKE pattern ('/%') is left as it is. */
const wholePaths = (sql: string): string =>
  sql.replace(/'(\/[^'\s]*\/)'\s*\|\|\s*[A-Za-z_][\w.]*(?:::\w+)?\s*\|\|\s*'\/([\w\-.:/]+(?:[?#&][^'\s]*)?)'/g, "'$1x/$2'");

function sourceFiles(): string[] {
  return walkSource(["src", "supabase/functions", "api"].map((r) => join(REPO, r)))
    .map((abs) => relative(REPO, abs))
    .filter((f) => !/\.(test|spec)\.tsx?$/.test(f) && !f.startsWith("src/test/") && !f.startsWith("supabase/functions/tests/"));
}

const isRedirectOnly = (element: string) => {
  const inner = element.replace(/^\s*(?:routeEl\()?/, "").trim();
  return /^<Navigate\b/.test(inner) || /^<[A-Z]\w*Redirect\b[^>]*\/>/.test(inner);
};

/** Functions a later migration drops: the replay keeps their last body, prod has none. */
function droppedAfterDef(): (fn: string, defFile: string) => boolean {
  const dir = join(REPO, "supabase", "migrations");
  const lastDrop = new Map<string, string>();
  for (const f of migrationFiles(dir)) {
    const sql = blankSqlComments(readFileSync(join(dir, f), "utf8"));
    for (const m of sql.matchAll(/DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?(\w+)"?/gi)) lastDrop.set(m[1], f);
  }
  return (fn, defFile) => (lastDrop.get(fn) ?? "") > defFile;
}

describe("every in-app address opens a real page", () => {
  const found = new Set<string>();

  it("the inventories are real (floors)", () => {
    expect(PATTERNS.length).toBeGreaterThan(20);
    expect(sourceFiles().length).toBeGreaterThan(500);
    expect(effectiveDefs(join(REPO, "supabase", "migrations")).size).toBeGreaterThan(300);
    expect(served("/jobs/")).toBe(true);
    expect(served("/jobs")).toBe(true);
    expect(served("/my-jobs")).toBe(false);
  });

  it("source, edge functions and api/ link only to served routes", () => {
    const bad: string[] = [];
    for (const file of sourceFiles()) {
      const text = readSource(join(REPO, file));
      if (text === null) continue;
      let code = blankComments(text);
      if (file === "src/App.tsx") code = code.replace(/<Route\s+path="[^"]*"/g, "<Route");
      bad.push(...misses(code, found, file));
    }
    expect(bad, "point the link at a page App.tsx serves (or list a non-app path in NOT_APP_ADDRESSES)").toEqual([]);
  });

  it("the universal-link claims and the sitemap name only served routes", () => {
    const aasa = JSON.parse(readFileSync(join(REPO, "public/.well-known/apple-app-site-association"), "utf8"));
    const claimed: string[] = aasa.applinks.details.flatMap(
      (d: { components?: { "/": string; exclude?: boolean }[] }) =>
        (d.components ?? []).filter((c) => !c.exclude).map((c) => c["/"]),
    );
    expect(claimed.length).toBeGreaterThan(5);
    const bad = claimed
      .map((p) => (p.endsWith("/*") ? p.slice(0, -1) : p)) // "/jobs/*" claims "/jobs/<anything>"
      .filter((p) => p !== "/" && !served(p))
      .map((p) => `AASA :: ${p}`);
    const sitemap = readFileSync(join(REPO, "public/sitemap.xml"), "utf8");
    const locs = [...sitemap.matchAll(/<loc>https:\/\/[^/<]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(locs.length).toBeGreaterThan(3);
    bad.push(...locs.filter((p) => !served(p.split(/[?#]/)[0])).map((p) => `sitemap :: ${p}`));
    expect(bad).toEqual([]);
  });

  it("no SQL function, as the migrations leave it, writes a link to an unserved address", () => {
    const bad: string[] = [];
    const dropped = droppedAfterDef();
    for (const [fn, def] of effectiveDefs(join(REPO, "supabase", "migrations"))) {
      if (dropped(fn, def.file)) continue;
      bad.push(...misses(wholePaths(blankSqlComments(def.stmt)), found, `${fn} (${def.file})`));
    }
    expect(bad).toEqual([]);
  });

  it("a path with an id in the middle is read whole, not as its last piece", () => {
    const read = (end: string) => misses(wholePaths(`link := '/rentals/listings/' || l.id::text || '${end}';`), new Set(), "x");
    expect(read("/edit")).toEqual([]);
    expect(read("/gone")).toEqual(["x :: /rentals/listings/x/gone"]);
  });

  it("App.tsx serves no redirect-only route", () => {
    const redirects = routes().filter((r) => isRedirectOnly(r.element)).map((r) => r.path);
    expect(redirects.filter((p) => !(p in OWNER_REDIRECT_ROUTES)), "a redirect-only route the owner did not ask for").toEqual([]);
    expect(Object.keys(OWNER_REDIRECT_ROUTES).filter((p) => !redirects.includes(p)), "stale OWNER_REDIRECT_ROUTES entry").toEqual([]);
  });

  it("NOT_APP_ADDRESSES is exact: every entry is still emitted somewhere", () => {
    expect(found.size, "the scans above did not run").toBeGreaterThan(0);
    expect(Object.keys(NOT_APP_ADDRESSES).filter((k) => !found.has(k)), "stale entry — remove it").toEqual([]);
  });
});
