/**
 * bootReach — which first-party shared modules a SIGNED-OUT cold load can reach (Q654).
 *
 * vite.config.ts's `app-shared` group captures every src/lib|hooks|... module
 * that two chunks import, and `app-shared` is on the boot path of every page.
 * A module only the signed-in pages import (useActivityData, subscriptionTiers,
 * nativePush, ...) is shared by two of THEM, so it rode into app-shared and
 * every public visitor downloaded it: Lighthouse's unused-javascript put
 * 138-146 KiB on each public route.
 *
 * This walks STATIC imports (never `import()`) from the roots a public cold
 * load starts with — src/main.tsx and the guest page of every route in
 * ENTRY_ROUTE_CHUNKS (src/boot/routePreload.ts) — and returns the shared-code
 * modules NOT reachable from them. vite.config.ts gives those their own
 * `signed-in-shared` chunk; scripts/check-deferred-vendors.mjs fails if one is
 * ever found in a chunk of the boot graph again.
 *
 * Over-approximating the reachable set is harmless (a module stays in
 * app-shared, as before); the bundler's own graph decides correctness. The
 * walk is read from source on every build, so there is no list to go stale.
 *
 * The same walk then splits that set once more (signedInSplit): the part some
 * signed-in FIRST SCREEN reaches (a page whose chunk the entry starts, the
 * ProtectedRoute gate, or a component App.tsx mounts beside every page) stays
 * in `signed-in-shared`, which those screens fetch on their first round; the
 * rest (Declutter's api, crew lifecycle, en-route tracking, admin and support
 * helpers, ...) is only ever reached from a lazy page or dialog and gets its
 * own `signed-in-deep` chunk, fetched when that page or dialog opens. Measured
 * 2026-10-17: /posts carried ~8 KB gz of it on its critical path.
 */
import fs from "node:fs";
import path from "node:path";

/** Directories vite.config.ts's `app-shared` group captures. */
export const SHARED_DIR_RE = /[\\/]src[\\/](lib|hooks|utils|contexts|integrations|config|constants)[\\/]/;

const EXTS = ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx"];
// import/export ... from "x" and bare import "x"; `import type` / `export type` are erased and skipped.
const STATIC = /(?:^|[;\n}])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?from\s*)?["']([^"']+)["']/g;

const toPosix = (p) => p.split(path.sep).join("/");

/**
 * Drops whole comment LINES (`//`, `/*`, ` *`), nothing else. Deliberately not a
 * regex over the text: a block-comment regex deletes real code when `/*` sits in
 * a string or a regex literal (src/test/guardsDoNotDeleteSource.test.ts). A line
 * of code is never lost; an `import` written inside a trailing comment is kept,
 * which can only widen the reachable set, the harmless direction.
 */
export function stripComments(text) {
  return text
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

/**
 * Per-process caches (train 1122c): each module's import list (DEPS, in staticReach) and its code with the comment
 * lines dropped (codeOf) are worked out once. The icon sets call each other (Profile's re-walked Selling's tree six
 * times), so the bootReach icon-pin test took 21.5 s on main's CI and timed out at 20 s (Vitest run 45029320836, shard
 * 5). The source tree does not change while one build (vite.config.ts) or one test process runs these.
 */
const DEPS = new Map();
const CODE = new Map();
function codeOf(file) {
  let code = CODE.get(file);
  if (code === undefined) {
    code = stripComments(fs.readFileSync(file, "utf8"));
    CODE.set(file, code);
  }
  return code;
}

function resolveSpecifier(root, from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(root, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  // The production build aliases "sonner" to the queueing facade (vite.config.ts, B56), so an import of "sonner"
  // reaches that module there, and the boot sets must see it.
  else if (spec === "sonner") base = path.join(root, "src", "lib", "sonnerFacade");
  else return null;
  for (const ext of EXTS) {
    const p = base + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return toPosix(p);
  }
  return null;
}

/** supabase-js imports these in the build (vite.config.ts aliases "@supabase/realtime-js" and "@supabase/storage-js"). */
const SUPABASE_BUILD_SHIMS = ["src/integrations/supabase/lazyRealtime.ts", "src/integrations/supabase/lazyStorage.ts"];

/** Every src module statically reachable from `roots` (absolute or repo-relative paths). */
export function staticReach(root, roots) {
  const seen = new Set();
  const stack = roots.map((r) => toPosix(path.resolve(root, r)));
  const cache = DEPS.get(root) ?? new Map();
  DEPS.set(root, cache);
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file) || !fs.existsSync(file)) continue;
    seen.add(file);
    if (!cache.has(file)) {
      const text = fs.readFileSync(file, "utf8");
      const deps = [...text.matchAll(STATIC)].map((m) => resolveSpecifier(root, file, m[1])).filter(Boolean);
      // The production build aliases supabase-js's own realtime-js and storage-js imports to these two stand-ins
      // (vite.config.ts, B75), so whatever reaches the client module reaches them.
      if (file.endsWith("/src/integrations/supabase/client.ts")) {
        for (const shim of SUPABASE_BUILD_SHIMS) deps.push(toPosix(path.join(root, shim)));
      }
      cache.set(file, deps);
    }
    for (const dep of cache.get(file)) stack.push(dep);
  }
  return seen;
}

/**
 * What boot runs on every page: the static closure of src/main.tsx (B83, 11-01). vite.config.ts gives the shared
 * directories' modules in it, and only those, to `app-shared`, the chunk main.tsx imports statically. A shared module
 * outside it is code some page runs later; in app-shared it rode on every page's boot.
 */
export function bootModules(root) {
  const main = path.join(root, "src/main.tsx");
  if (!fs.existsSync(main)) throw new Error("bootReach: src/main.tsx not found. Fix bootModules.");
  return staticReach(root, [main]);
}

/**
 * The loaders routePreload.ts declares above its table (`const login = () => import("@/pages/auth/Login")`), by name:
 * a page several routes start is ONE shared loader (each inline `() => import()` copied its preload list into the
 * entry chunk), so the table names it instead of repeating the import. Every scan below reads both shapes.
 */
export function namedLoaders(src) {
  return new Map([...src.matchAll(/const\s+(\w+)\s*=\s*\(\)\s*=>\s*import\(\s*["']@\/([^"']+)["']\s*\)/g)].map((m) => [m[1], m[2]]));
}

/** The specifiers a slice of the table starts: inline imports, and named loaders it lists. */
export function loaderSpecs(text, loaders) {
  const specs = [...text.matchAll(/import\(\s*["']@\/([^"']+)["']\s*\)/g)].map((m) => m[1]);
  for (const [name, spec] of loaders) if (new RegExp(`\\b${name}\\b`).test(text)) specs.push(spec);
  return specs;
}

/** The files a public cold load starts from, read from routePreload.ts. */
export function publicRoots(root) {
  const src = stripComments(fs.readFileSync(path.join(root, "src/boot/routePreload.ts"), "utf8"));
  const loaders = namedLoaders(src);
  const specs = new Set();
  for (const block of src.matchAll(/guest:\s*\[([^\]]*)\]/g)) {
    for (const spec of loaderSpecs(block[1], loaders)) specs.add(spec);
  }
  const roots = [...specs].map((s) => resolveSpecifier(root, root + "/src/x.ts", "@/" + s));
  if (roots.length < 5 || roots.some((r) => !r)) {
    throw new Error(`bootReach: read ${roots.length} guest roots from routePreload.ts (expected 5+, all resolvable). Fix the scan.`);
  }
  return [path.join(root, "src/main.tsx"), ...roots];
}

/**
 * A first screen whose code must not ride in signed-in-shared: see declutterOnly below. The page, and the two tab
 * chunks its first screen draws with (B77, 2026-11-01: DeclutterHomeView loads each tab lazily and
 * src/boot/declutterRoute.ts starts the URL's tab beside the page). Left out, the tabs' signed-in code fell into
 * signed-in-deep and Buying / Selling downloaded that whole chunk (43 KB gz, mostly other screens' code).
 */
const DECLUTTER_ROOTS = [
  "src/pages/declutter/DeclutterPage.tsx",
  // A member's tabs: DeclutterHomeEntry loads this lazily, and src/boot/declutterRoute.ts starts it beside the page for a
  // visitor with a session (Q2705, 2026-11-14), so it is a first screen's code, as it was when the page imported it.
  "src/components/declutter/DeclutterHomeView.tsx",
  // Selling, and Buying (its own module since Q178, 11-20: one module put the cart on the Selling first screen).
  "src/components/declutter/DeclutterMineViews.tsx",
  "src/components/declutter/DeclutterBuyingViews.tsx",
  "src/components/declutter/DeclutterBrowseView.tsx",
];
/** /profile starts its page through src/boot/profileRoute.ts; the page itself is named so the walk reaches it. */
const PROFILE_ROOT = "src/pages/profile/Profile.tsx";
/**
 * /post-job starts its page through src/boot/postJobRoute.ts (11-04: its preload list put the entry over its band);
 * the page itself is named so the walk reaches it. Unnamed, its first-screen modules fell to signed-in-deep and
 * regrouped the chunks other pages share (/profile?tab=earnings 363 -> 530 KB gz, 6 -> 7 rounds, measured).
 */
const POST_JOB_ROOT = "src/pages/post-job/PostJob.tsx";
/**
 * /messages starts its page through src/boot/profileRoute.ts (11-10: its 103-file preload list put the entry over its
 * band after #4297); the page itself is named so the walk reaches it and its modules stay grouped as a first screen's.
 */
const MESSAGES_ROOT = "src/pages/messages/Messages.tsx";
/**
 * B52 (11-03): the Posted / Working lists, JobsSection's lazy chunk, which a list link starts through
 * src/boot/jobsListRoute.ts (a dynamic import the walk does not follow). Named so its modules stay grouped as a first
 * screen's: unnamed, they fell to signed-in-deep and the lists' chunk pulled signed-in-deep, declutter-first-screen
 * and error-copy onto a list link (list-link closure 452 -> 554 KB gz, measured).
 */
export const JOB_LISTS_ROOT = "src/components/job-card/JobListPage.tsx";

/**
 * Components App.tsx mounts beside EVERY page, each a lazy chunk fetched once
 * the page has settled. scripts/check-deferred-vendors.mjs walks the same
 * ones (its ROUTE_ROOTS) and fails if any of their built closures carries a
 * `signed-in-deep` module, so a root missing here is caught on the build.
 */
export const EVERY_PAGE_ROOTS = [
  "src/components/MobileNav.tsx",
  "src/components/PageTransition.tsx",
  "src/components/ScrollToTop.tsx",
  "src/components/feedback/SuccessMomentHost.tsx",
  "src/pages/info/Legal.tsx",
  // B86 (11-01): App mounts it beside every signed-in page. Unlisted, its two switch reads (identityCheck.ts,
  // payoutAfterHireSwitch.ts) were "other screens' code" in signed-in-pages, so /home preloaded that whole
  // 53 KB gz chunk (and its closure) in the dock's window to mount a sheet that almost never shows.
  "src/components/identity/IdentityCheckMount.tsx",
];

/**
 * The section top bar's bell, the Inbox icon since owner 11-15 (Q2705, 2026-11-14): AppTopBar loads it on its own (a guest never sees it) and starts it
 * the moment the bar's file runs for a visitor with a session, so it is part of every signed-in first screen, as it was
 * when the bar imported it. Named so its code and icons stay grouped as they were (left out, its Bell icon fell into
 * icons-declutter and /admin fetched ~1.1 KB gz more icons, measured).
 */
export const TOP_BAR_BELL_ROOT = "src/components/inbox/InboxButton.tsx";

/** Every first screen: each page in ENTRY_ROUTE_CHUNKS (guest and signed in), protectedRoute, EVERY_PAGE_ROOTS. */
export function firstScreenRoots(root) {
  const src = stripComments(fs.readFileSync(path.join(root, "src/boot/routePreload.ts"), "utf8"));
  const table = src.match(/export const ENTRY_ROUTE_CHUNKS[\s\S]*?\n\};/)?.[0];
  if (!table) throw new Error("bootReach: no ENTRY_ROUTE_CHUNKS table in src/boot/routePreload.ts. Fix the scan.");
  const loaders = namedLoaders(src);
  const specs = new Set(loaderSpecs(table, loaders));
  const protectedSpec = loaders.get("protectedRoute");
  if (protectedSpec) specs.add(protectedSpec);
  const roots = [...specs].map((s) => resolveSpecifier(root, root + "/src/x.ts", "@/" + s));
  if (roots.length < 10 || roots.some((r) => !r) || !protectedSpec) {
    throw new Error(`bootReach: read ${roots.length} first-screen roots from routePreload.ts (expected 10+, all resolvable, protectedRoute among them). Fix the scan.`);
  }
  for (const r of EVERY_PAGE_ROOTS) {
    if (!fs.existsSync(path.join(root, r))) throw new Error(`bootReach: EVERY_PAGE_ROOTS names ${r}, which does not exist. Fix the list.`);
  }
  // /declutter, /profile and /post-job start their pages through boot route files, dynamic imports
  // the walk does not follow, so each page itself is named.
  // HOME_DERIVE_ROOT (B51): Home's derivations, a dynamic import Home's chunk starts; see homeFirstScreenRoots.
  // JOB_LISTS_ROOT (B52): the Posted / Working lists, which src/boot/jobsListRoute.ts starts on a list link.
  return [...roots, toPosix(path.join(root, HOME_DERIVE_ROOT)), toPosix(path.join(root, TOP_BAR_BELL_ROOT)), ...EVERY_PAGE_ROOTS.map((r) => toPosix(path.join(root, r))), ...DECLUTTER_ROOTS.map((r) => toPosix(path.join(root, r))), toPosix(path.join(root, PROFILE_ROOT)), toPosix(path.join(root, POST_JOB_ROOT)), toPosix(path.join(root, MESSAGES_ROOT)), toPosix(path.join(root, JOB_LISTS_ROOT)), toPosix(path.join(root, HOME_FIRST_JOB_ROOT))];
}

/**
 * signedInOnly split by whether any first screen statically reaches it:
 * `firstScreen` rides in `signed-in-shared`, `deep` in `signed-in-deep`.
 * Over-approximating the reach is harmless here too (a module stays in
 * signed-in-shared, as before).
 *
 * `declutterOnly` is the part of `firstScreen` only Declutter's page reaches. It
 * gets its own chunk: when /declutter joined the first screens (2026-10-30, to
 * start its page on the first round) these flipped out of signed-in-deep into
 * signed-in-shared, and every other signed-in first screen then downloaded them
 * (about 16 KB gz).
 */
export function signedInSplit(root) {
  const { signedInOnly } = signedInOnlyModules(root);
  const reach = staticReach(root, firstScreenRoots(root));
  const firstScreen = new Set([...signedInOnly].filter((f) => reach.has(f)));
  const deep = new Set([...signedInOnly].filter((f) => !reach.has(f)));
  const others = staticReach(root, firstScreenRoots(root).filter((r) => !DECLUTTER_ROOTS.some((d) => toPosix(r).endsWith(d))));
  const declutterOnly = new Set([...firstScreen].filter((f) => !others.has(f)));
  // `homeOff`: the rest of firstScreen that Home's own first screen never runs
  // (AUD31-60/66). Every signed-in visitor lands on /home, and it downloaded the
  // whole of signed-in-shared, though most of it is only the other first
  // screens' (the job lists, Messages, You, Post a job). It gets its own chunk,
  // which those screens fetch beside signed-in-shared in the same round.
  const home = staticReach(root, homeFirstScreenRoots(root));
  const homeOff = new Set([...firstScreen].filter((f) => !declutterOnly.has(f) && !home.has(f)));
  // `homeLate` (B79, 11-01): the rest that Home's PAGE never runs (main.tsx, HomeDashboard, ProtectedRoute), only the
  // every-page roots App mounts lazily beside it (MobileNav's unread counts and message previews, Legal's data export,
  // ...). Those load after Home's first paint, so Home's first round should not carry their code.
  const page = staticReach(root, homePageRoots(root));
  const homeLate = new Set([...firstScreen].filter((f) => !declutterOnly.has(f) && !homeOff.has(f) && !page.has(f)));
  return { signedInOnly, firstScreen, deep, declutterOnly, homeOff, homeLate };
}

/** The public Declutter item page (/declutter/item/:id): guests and members open it cold from shared links. */
export const DECLUTTER_ITEM_ROOT = "src/pages/declutter/DeclutterItemPage.tsx";

/**
 * `itemDeep`: the signed-in-deep modules the Declutter item page statically reaches (B67, DECL-ITEM-SPEED; on
 * 11-01 moveDates, priceHint, movingSale). In signed-in-deep they put that whole chunk (~33 KB gz, 65 modules of
 * crew, admin and support helpers) on every cold item page. They get their own small chunk, which the item page and
 * the lazy pages that use them fetch; signed-in-deep keeps the rest.
 */
export function declutterItemSplit(root, split = signedInSplit(root)) {
  const reach = staticReach(root, [path.join(root, DECLUTTER_ITEM_ROOT)]);
  const itemPages = new Set([...split.homeOff].filter((f) => reach.has(f)));
  const restReach = staticReach(root, [...split.homeOff].filter((f) => !itemPages.has(f) && !ITEM_PAGES_PINNED_RE.test(f)));
  return {
    itemDeep: new Set([...split.deep].filter((f) => reach.has(f))),
    // The same for signed-in-pages (homeOff): the error copy and upload helpers the item page shares with the job
    // lists. In signed-in-pages they put ~50 KB gz of other screens' code on the item page; the screens that use
    // them fetch this chunk beside signed-in-pages, in the same round.
    itemPages,
    // Q654/Q1158 (B41, 11-03): the part of itemPages the REST of signed-in-pages also reaches (the job lists' error
    // copy, offer clock and upload helpers). In declutter-item-pages they made signed-in /jobs (and every screen that
    // fetches signed-in-pages) download that whole chunk, Declutter's api and seller tools included (lab, 375: 30 KB
    // gz on /jobs' first round for these ~6 modules). Their own chunk; the item page fetches it beside its own.
    itemShared: new Set([...itemPages].filter((f) => restReach.has(f) || ITEM_SHARED_PINNED_RE.test(f))),
    // Q178 (11-20, after #4779): the part of declutter-first-screen (declutterOnly) the item page reaches. That chunk
    // is Selling's and Browse's first-screen code (seller delivery, wanted posts, saved searches, Helpr tasks' error
    // copy, ...); the item page runs 25 of its 78 modules, yet fetched all of it (~34 KB gz of its 420). Its own chunk:
    // the item page fetches only this one, /declutter fetches both in the same round. Empty when `split` has no
    // declutterOnly (callers that pass only deep/homeOff).
    itemFirst: new Set([...(split.declutterOnly ?? [])].filter((f) => reach.has(f))),
  };
}

/**
 * SPQ-02 / SPQ-03 (audit 2026-12-28): pages opened cold from an email, a search or a shared link, by what they share. Each
 * used one to six tiny helpers of signed-in-deep, and that one static import brought the whole chunk and what IT
 * imports (Declutter, Shops, quotes, chat, rentals): /help 626 KB gz against /fees' 263, live. No page here is an entry
 * row of ENTRY_ROUTE_CHUNKS, so firstScreenRoots does not know them and their helpers counted as "deep".
 */
export const DIRECT_LINK_ROOTS = {
  /** Help, Support, Reset password, the hire-help town pages, Page not found, Find a Helpr, tips, the banned and update screens. */
  publicPages: [
    "src/pages/info/HelpCenter.tsx", "src/pages/info/Support.tsx", "src/pages/info/NotFound.tsx", "src/pages/info/HireTownPage.tsx",
    "src/pages/auth/ResetPassword.tsx", "src/pages/auth/AccountBanned.tsx", "src/pages/helprs/FindHelprs.tsx", "src/pages/tips/TipMoment.tsx",
    "src/components/ForceUpdateScreen.tsx",
  ],
  /** Search and a Helpr's public page. */
  findPages: ["src/pages/search/SearchPage.tsx", "src/pages/u/PublicProfilePage.tsx"],
  /** /jobs/:id for a guest, and the frame around a member's job page. */
  jobLink: ["src/pages/jobs/JobDetail.tsx"],
  /** /jobs/:id for a member: where every job email and alert lands. */
  jobPage: ["src/pages/jobs/jobPage/JobPage.tsx"],
};

/** The signed-in-deep modules each DIRECT_LINK_ROOTS set reaches; the first set that reaches a module keeps it, and itemDeep's stay put. */
export function directLinkSplit(root, split = signedInSplit(root), item = declutterItemSplit(root, split)) {
  const taken = new Set(item.itemDeep);
  const out = {};
  for (const [name, list] of Object.entries(DIRECT_LINK_ROOTS)) {
    const roots = list.map((r) => {
      if (!fs.existsSync(path.join(root, r))) throw new Error(`bootReach: DIRECT_LINK_ROOTS names ${r}, which does not exist. Fix the list.`);
      return path.join(root, r);
    });
    const reach = staticReach(root, roots);
    out[name] = new Set([...split.deep].filter((f) => reach.has(f) && !taken.has(f)));
    for (const f of out[name]) taken.add(f);
  }
  return out;
}

/** /declutter's Browse first screen: the page and its default tab, which src/boot/declutterRoute.ts starts together. */
const DECLUTTER_BROWSE_ROOTS = ["src/pages/declutter/DeclutterPage.tsx", "src/components/declutter/DeclutterBrowseView.tsx"];
/** A member's home view and Selling: everything in DECLUTTER_ROOTS but Buying and Browse. */
const DECLUTTER_MEMBER_ROOTS = ["src/components/declutter/DeclutterHomeView.tsx", "src/components/declutter/DeclutterMineViews.tsx"];
const DECLUTTER_BUYING_ROOT = "src/components/declutter/DeclutterBuyingViews.tsx";

/**
 * Q178 (11-20): declutter-first-screen (declutterOnly) split by which tab reaches each module. In one chunk, Browse
 * (/declutter, 458 KB gz on main) and Selling downloaded Buying's checkout code (seller delivery and its errors, Helpr
 * tasks' error copy, meetups, porch days, shipping policy, ...) and Selling's and the home view's (donate, haul-away,
 * wanted posts, the Declutter dictionaries), all of it on every /declutter visit.
 * - `browseFirst`: what Browse's first screen reaches. /declutter fetches only this one of the three.
 * - `buyingFirst`: what only Buying reaches (not Browse, the home view or Selling). Only Buying fetches it.
 * declutter-first-screen keeps the rest (the home view's and Selling's), which a member's tabs fetch in the same round.
 * Modules decl-item-first or an explicit vite.config group claims stay there (higher priority).
 */
export function declutterTabSplit(root, split = signedInSplit(root)) {
  const roots = (list) => staticReach(root, list.map((r) => toPosix(path.join(root, r))));
  const browse = roots(DECLUTTER_BROWSE_ROOTS);
  const member = roots(DECLUTTER_MEMBER_ROOTS);
  const buying = roots([DECLUTTER_BUYING_ROOT]);
  const only = [...(split.declutterOnly ?? [])];
  return {
    browseFirst: new Set(only.filter((f) => browse.has(f))),
    buyingFirst: new Set(only.filter((f) => buying.has(f) && !browse.has(f) && !member.has(f))),
  };
}

/**
 * itemPages modules /jobs reaches only through components (11-24): restReach walks from signed-in-pages' shared-dir
 * modules, so an importer under src/components (outside SHARED_DIR_RE) is invisible to it. useCloseOnBack (Back closes
 * a sheet) is imported by the item page's sheets AND by WhatNextSheet, which the job lists run (PaymentHeldDialog,
 * HelperDoneWhatNext). Unpinned it fell to declutter-item-pages, and /jobs fetched that whole chunk for it.
 *
 * useNotificationPermissionPrompt (the job-action event, land #5157 Q178): the apply flow (useApplyFlow, /jobs' first
 * screen) raises it and Declutter's api does too. It rode boot until SessionManager's push ask left boot; unpinned it
 * fell to declutter-item-pages and /jobs fetched that chunk and signed-in-shared for it (314 -> 362 KB gz, CI
 * 47681205584). vite.config.ts's push-event group (priority 19) claims it before item-shared, so it is its own chunk.
 */
export const ITEM_SHARED_PINNED_RE = /[\\/]src[\\/]hooks[\\/](useCloseOnBack|useNotificationPermissionPrompt)\.ts$/;

/** Modules vite.config.ts pins into declutter-item-pages by path, whatever the split says (L32, L46). */
// talkTime/talkRead (Builder 1, 11-11): the item page used to reach them through DeclutterHandoverTalk, now lazy; unpinned
// they fell to signed-in-pages, which useMarkTalkRead/orderTalk here then imported (+23 KB gz on the item page).
export const ITEM_PAGES_PINNED_RE = /[\\/]src[\\/](components[\\/]declutter[\\/]useMarkTalkRead|lib[\\/]declutter[\\/](orderTalk|talkTime|talkRead|talkSafety)|hooks[\\/](useWheelStep|useSpendableGiftCards))\.ts$/;

/**
 * Profile's page and its first-screen panels (B90, 11-01): Money's tab and bank card, Notifications' settings list.
 */
export const PROFILE_FIRST_SCREEN_ROOTS = [
  "src/pages/profile/Profile.tsx",
  "src/components/profile/EarningsTab.tsx",
  "src/components/PaymentTab.tsx",
  "src/components/NotificationPreferences.tsx",
];
// Not SmsAlertsCard (Notifications' SMS card): it reaches lifecycleErrors and the error copy behind it, which the
// Declutter item page shares; in this group they cost the item page +5 KB gz and /declutter +5 (B90 build).
/** The other big signed-in pages that share a few of Profile's helpers (see profileFirstScreenModules). */
export const PROFILE_SHARING_PAGE_ROOTS = [
  "src/pages/declutter/DeclutterItemPage.tsx",
  "src/pages/declutter/DeclutterPage.tsx",
  // Land #5157 (Q178): Declutter's tabs view, which DeclutterPage loads lazily (so its reach is not DeclutterPage's).
  // Selling's sold rows now read payoutAccountReady (useSoldPayouts, DEC-277), and in `own` that put the whole
  // profile-first-screen chunk and Money's words (~8.6 KB gz) on /declutter?tab=buying.
  "src/components/declutter/DeclutterHomeView.tsx",
  "src/pages/jobs/JobsSection.tsx",
  "src/pages/messages/Messages.tsx",
  "src/pages/post-job/PostJob.tsx",
];

/**
 * The signed-in-pages modules (homeOff) Profile's first screen reaches (B90, 11-01). In signed-in-pages they made every
 * /profile load fetch that whole chunk AND, through its other modules' static imports (lifecycleErrors,
 * declutter/api, ...), the 26.5 KB declutter-item-pages chunk: lab, Slow 4G x4 CPU, both ended ~4.0-4.1 s on Money.
 * Their own group; the other screens that use them fetch it beside signed-in-pages, in the same round.
 */
export function profileFirstScreenModules(root, split = signedInSplit(root)) {
  const reach = staticReach(root, PROFILE_FIRST_SCREEN_ROOTS.map((r) => path.join(root, r)));
  const others = staticReach(root, PROFILE_SHARING_PAGE_ROOTS.map((r) => path.join(root, r)));
  const mine = [...split.homeOff].filter((f) => reach.has(f));
  // `shared`: the few small helpers the other big signed-in pages also run (openExternalUrl, storageCacheControl,
  // ...). In `own` they cost the Declutter item page +4 KB gz and /declutter +5 (B90 build); in their own tiny chunk
  // those pages fetch only them. Both sets are closed under static imports (each is a reach intersected with homeOff).
  return {
    own: new Set(mine.filter((f) => !others.has(f))),
    shared: new Set(mine.filter((f) => others.has(f))),
  };
}

/** Signed-in /jobs' page (Q1158): it opens on Browse; the Posted / Working lists are its lazy chunk (JOB_LISTS_ROOT). */
export const JOBS_BROWSE_ROOT = "src/pages/jobs/JobsSection.tsx";

/**
 * The signed-in-pages modules (homeOff) signed-in /jobs' Browse screen statically reaches (Q1158, 11-06): the save
 * toast, the work-lands nudge, useJobRef, the pending-save consumer, the keyboard inset, the apply flow's rate limit
 * and upload checks. In signed-in-pages these few made every cold /jobs fetch that whole chunk (19.8 KB gz of the job
 * lists', Messages' and Post a job's code) and, only through it, signed-in-late (4.0 KB gz), before the first job card
 * could draw (lab, 375: the cards draw when the JS is done). Their own chunk; the other screens that use them fetch it
 * beside signed-in-pages, in the same round. Closed under static imports (a reach intersected with homeOff).
 */
export function jobsBrowseFirstScreenModules(root, split = signedInSplit(root)) {
  const reach = staticReach(root, [path.join(root, JOBS_BROWSE_ROOT)]);
  return new Set([...split.homeOff].filter((f) => reach.has(f)));
}

/**
 * Everything signed-in /jobs' Browse screen statically reaches (Q2705 pass 2, 11-17). vite.config.ts splits the part
 * of each shared chunk /jobs runs into its own small chunk (jobs-late, jobs-signed-in, jobs-dock), so a cold /jobs
 * stops downloading the rest of shared-late (page meta, sponsor and card-hold copy), signed-in-shared (Profile's tab
 * reads, poster spend, Declutter to-dos) and signed-in-dock (archived and unread conversations) before its first job
 * card. The other screens fetch the small chunk beside the big one, in the same round.
 */
export function jobsBrowseReach(root) {
  return staticReach(root, [path.join(root, JOBS_BROWSE_ROOT)]);
}

/**
 * Home's PAGE roots (B88, 11-01): homeFirstScreenRoots without EVERY_PAGE_ROOTS. App mounts those (the dock, Legal,
 * the ID sheet, ...) lazily beside every page, after Home's first paint, so their shared code is not Home's first
 * round: vite.config.ts's app-shared admits Home's shared code by this reach, and signedInSplit's homeLate and
 * homeIconFiles read the same one.
 */
export function homePageRoots(root) {
  return homeFirstScreenRoots(root).filter((r) => !EVERY_PAGE_ROOTS.some((e) => toPosix(r).endsWith(e)));
}

/**
 * What a signed-in cold load of /home runs before its first screen: main.tsx,
 * the /home row of ENTRY_ROUTE_CHUNKS (its page and the ProtectedRoute gate),
 * and EVERY_PAGE_ROOTS. Read from routePreload.ts, so a page moved there moves here.
 */
export function homeFirstScreenRoots(root) {
  const src = stripComments(fs.readFileSync(path.join(root, "src/boot/routePreload.ts"), "utf8"));
  const row = src.match(/"\/home":\s*\{[\s\S]*?signedIn:\s*\[([^\]]*)\]/)?.[1] ?? "";
  const loaders = namedLoaders(src);
  const specs = loaderSpecs(row, loaders);
  const protectedSpec = row.includes("protectedRoute") ? loaders.get("protectedRoute") : null;
  const roots = specs.map((s) => resolveSpecifier(root, root + "/src/x.ts", "@/" + s));
  if (roots.length < 2 || roots.some((r) => !r) || !protectedSpec) {
    throw new Error(`bootReach: read ${roots.length} /home first-screen roots from routePreload.ts (expected its page and protectedRoute). Fix the scan.`);
  }
  // B51 (11-03): Home's derivations load on their own chunk (useNeedsYouTodos.ts starts it when Home's chunk runs), a
  // dynamic import this walk does not follow. Named here so their shared code is grouped as Home's, as before: left
  // out, it fell into shared-late, signed-in-deep and the other screens' chunks, and that lazy chunk then pulled
  // ~150 KB gz of other screens' code right after Home's draw (lab js 367 -> 524 KB).
  return [path.join(root, "src/main.tsx"), ...roots, path.join(root, HOME_DERIVE_ROOT), path.join(root, TOP_BAR_BELL_ROOT), ...EVERY_PAGE_ROOTS.map((r) => toPosix(path.join(root, r))), path.join(root, HOME_FIRST_JOB_ROOT)];
}

/** Home's lazily loaded derivations (B51): a Home root the static walk cannot see. */
export const HOME_DERIVE_ROOT = "src/pages/home/homeDashboard/homeDerive.ts";

/**
 * Home's first-job cards (land #5160, Q178): they load in the new-member chunk (NewMemberHome.tsx), which every Home
 * starts as it mounts, so their own code is off /home's critical path. Named, as HOME_DERIVE_ROOT is, so the shared
 * code they run (the job price, location, date windows) stays grouped as Home's: left out, it fell into
 * browse-first-screen and shared-late, which that lazy chunk would then have pulled right after Home's draw.
 */
const HOME_FIRST_JOB_ROOT = "src/pages/home/homeDashboard/FirstJobHome.tsx";

/**
 * The lazy chrome App.tsx mounts for EVERY visitor, guests included, outside SignedInChrome / SignedInOnly (Q654,
 * B40 11-03). Each is a lazy chunk, but it renders on the first frame, so a guest's cold `/` fetches it ~70 ms after
 * main.tsx, before the load event. Left out of the public reach, their shared helpers (hideUnopenedInApp through
 * ScrollToTop -> useSectionTabs; lazyModule through PermissionRationaleMount) counted as signed-in-only, and those two
 * chunks then imported signed-in-shared, signed-in-dock and browse-home-shared on every public boot (~22 KB gz,
 * mostly unused). src/test/bootReach.test.ts holds this list to App.tsx exactly; check-deferred-vendors.mjs checks
 * their built closures.
 */
export const GUEST_CHROME_ROOTS = [
  "src/components/ScrollToTop.tsx",
  "src/components/PermissionRationaleMount.tsx",
  // Q2705 (11-09): Vercel Analytics + Speed Insights, lazy since they left boot; every visit is measured.
  "src/components/VercelInsights.tsx",
];

/** Shared-code modules (the `app-shared` directories) that no public cold load reaches. */
export function signedInOnlyModules(root) {
  const reach = staticReach(root, [...publicRoots(root), ...GUEST_CHROME_ROOTS.map((r) => toPosix(path.join(root, r)))]);
  const all = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|mjs)$/.test(e.name) && !/\.(test|spec)\./.test(e.name) && SHARED_DIR_RE.test(toPosix(p))) all.push(toPosix(p));
    }
  };
  walk(path.join(root, "src"));
  return { signedInOnly: new Set(all.filter((f) => !reach.has(f))), reachable: reach, sharedModules: all.length };
}

/** The guest /browse first screen: its map, filter and job-card code is shared with signed-in pages, never the boot. */
export const BROWSE_GUEST_ROOT = "src/pages/home/DashboardGuest.tsx";

/**
 * Shared-code modules a public cold load reaches ONLY through guest /browse (LEAD-POSTS-BOOT-SHRINK, 10-31).
 * They are shared with signed-in pages (Dashboard, job lists), so they rode in app-shared and every route's
 * boot downloaded them (~36 KB raw on /posts, /, /login and /signup, 2026-10-31). Not reached by main.tsx, any
 * other guest first screen, App.tsx or the every-page components, so only /browse and the pages that use them
 * fetch the `browse-first-screen` chunk. Over-approximating the reach is harmless (a module stays in app-shared).
 */
export function guestBrowseOnlyModules(root) {
  const pub = publicRoots(root);
  const browse = toPosix(path.join(root, BROWSE_GUEST_ROOT));
  if (!pub.map(toPosix).includes(browse)) {
    throw new Error(`bootReach: ${BROWSE_GUEST_ROOT} is not a guest first screen in routePreload.ts any more. Fix the scan.`);
  }
  const reach = staticReach(root, pub);
  const others = staticReach(root, [
    ...pub.filter((r) => toPosix(r) !== browse),
    ...["src/App.tsx", ...EVERY_PAGE_ROOTS].map((r) => toPosix(path.join(root, r))),
  ]);
  // Every src module, not only the shared directories: app-shared's recursive capture would otherwise pull a
  // component one of these imports (dashboard/JobPrice.tsx via lib/jobDisplayPay.ts) back into app-shared, and
  // app-shared would then import this chunk on every boot (measured 10-31: +1 KB on every route).
  const src = toPosix(path.join(root, "src")) + "/";
  return new Set([...reach].filter((f) => f.startsWith(src) && !others.has(f) && f !== browse));
}

/**
 * guestBrowseOnlyModules split by whether signed-in Home's first screen reaches the module (10-31, follow-up to
 * LEAD-POSTS-BOOT-SHRINK): as one chunk it put all of guest /browse's map, filters and job-card code on /home's
 * critical path (466 KB gz against a 441 budget). `homeShared` (the job price, notification panel, location,
 * pull-to-refresh, ...) gets its own chunk that /home and /browse fetch; `browseOnly` only /browse and the pages
 * that use it. Over-approximating Home's reach is harmless (a module moves to the chunk Home fetches).
 */
export function guestBrowseSplit(root) {
  const all = guestBrowseOnlyModules(root);
  const home = staticReach(root, homeFirstScreenRoots(root));
  return {
    browseOnly: new Set([...all].filter((f) => !home.has(f))),
    homeShared: new Set([...all].filter((f) => home.has(f))),
  };
}


/**
 * The lucide icons Home's PAGE draws (B79, 11-01), as icon file names (`circle-check`, ...), minus those main.tsx's
 * own graph draws (they ride in the boot icons chunk). Home's 30-odd icons sat in one 166-icon chunk shared by the
 * job lists, quotes and Declutter screens (~16 KB gz), so Home's first round downloaded every one of them; vite.config
 * gives these their own small chunk. Names map to files through lucide-react's own export table, so an alias
 * (CheckCircle2 -> circle-check) resolves as the build resolves it.
 */
export function homeIconFiles(root) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  if (fileOf.size < 1000) throw new Error(`bootReach: read ${fileOf.size} lucide icon names from lucide-react.mjs. Fix the scan.`);
  const iconsOf = (files) => {
    const out = new Set();
    for (const f of files) {
      if (!/\.(tsx?|mjs)$/.test(f)) continue;
      const src = codeOf(f);
      for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
        for (const n of x[1].split(",")) {
          const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
          if (fileOf.has(name)) out.add(fileOf.get(name));
        }
      }
    }
    return out;
  };
  const page = homePageRoots(root);
  const boot = iconsOf(staticReach(root, [path.join(root, "src/main.tsx")]));
  return new Set([...iconsOf(staticReach(root, page))].filter((i) => !boot.has(i)));
}

/** The lucide icon files main.tsx's own static graph draws (B51): vite.config's `icons-boot` group, see there. */
export function bootIconFiles(root) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  if (fileOf.size < 1000) throw new Error(`bootReach: read ${fileOf.size} lucide icon names from lucide-react.mjs. Fix the scan.`);
  const out = new Set();
  for (const f of staticReach(root, [path.join(root, "src/main.tsx")])) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) out.add(fileOf.get(name));
      }
    }
  }
  return out;
}

/**
 * The lucide icon files the Declutter item page's static graph draws, minus the boot and Home icon chunks' (L70,
 * 11-04): vite.config's `icons-item` group. The entriesAware icon split merges small import sets into a neighbour,
 * so an unrelated change elsewhere (memberships retired: the admin Subscriptions screen deleted) moved 46 admin and
 * Money icons into an icon chunk the item page loads (item route 460 -> 465 KB gz). Pinned, the item page's icons
 * are what it draws.
 */
/** Admin's page (the dashboard every admin visit lands on). */
export const ADMIN_ROOT = "src/pages/admin/Admin.tsx";

/**
 * The icons Admin's page draws that no earlier pin takes (Q2705 follow-up, lead 11-14), pinned as `icons-admin`. Left
 * to the entriesAware merge, /admin's icons rode in whichever merged chunks the rest of the app's entry points made,
 * so an unrelated change to the entry's imports (the guest /declutter Supabase client preload) regrouped them and put
 * ~0.9 KB gz more icons on /admin's critical path (324 -> 325 KB gz, CI-env build, measured). Pinned, /admin fetches
 * its own icons whatever the other entries do.
 */
export function adminIconFiles(root) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  if (fileOf.size < 1000) throw new Error(`bootReach: read ${fileOf.size} lucide icon names from lucide-react.mjs. Fix the scan.`);
  const out = new Set();
  for (const f of staticReach(root, [path.join(root, ADMIN_ROOT)])) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) out.add(fileOf.get(name));
      }
    }
  }
  const { own, shared, landing, declutter } = guestIconSplit(root);
  const taken = new Set([...bootIconFiles(root), ...homeIconFiles(root), ...itemIconFiles(root), ...own, ...shared, ...landing, ...declutter, ...sellingIconFiles(root), ...buyingIconFiles(root)]);
  return new Set([...out].filter((i) => !taken.has(i)));
}

export function itemIconFiles(root) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  if (fileOf.size < 1000) throw new Error(`bootReach: read ${fileOf.size} lucide icon names from lucide-react.mjs. Fix the scan.`);
  const iconsOf = (files) => {
    const out = new Set();
    for (const f of files) {
      if (!/\.(tsx?|mjs)$/.test(f)) continue;
      const src = codeOf(f);
      for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
        for (const n of x[1].split(",")) {
          const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
          if (fileOf.has(name)) out.add(fileOf.get(name));
        }
      }
    }
    return out;
  };
  const out = iconsOf(staticReach(root, [path.join(root, DECLUTTER_ITEM_ROOT)]));
  // Not the icons a guest page draws (/, /login, /signup, /browse): in this chunk they would put the item page's
  // 38-odd icons on every guest first load (/login 247 -> 254 KB gz when they were in).
  const guest = iconsOf(staticReach(root, [...publicRoots(root), ...GUEST_CHROME_ROOTS.map((r) => toPosix(path.join(root, r)))]));
  const taken = new Set([...bootIconFiles(root), ...homeIconFiles(root), ...guest]);
  return new Set([...out].filter((i) => !taken.has(i)));
}

/** Every lucide icon file these modules and their static imports draw. */
function drawnIcons(root, roots) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  if (fileOf.size < 1000) throw new Error(`bootReach: read ${fileOf.size} lucide icon names from lucide-react.mjs. Fix the scan.`);
  const out = new Set();
  for (const f of staticReach(root, roots)) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) out.add(fileOf.get(name));
      }
    }
  }
  return out;
}

/**
 * The lucide icon files the guest first screens (/, /login, /signup, /browse and the guest chrome) draw, minus the
 * boot and Home icon chunks' (Q2707/Q2708, Builder 3 11-05): vite.config's `icons-guest` group. Left to the
 * entriesAware split, which icons ride with the guest pages depended on what OTHER pages import: the item page
 * dropping the times editor's Plus/X regrouped them and / grew 244 -> 251 KB gz, /signup 252 -> 266. Pinned, a
 * guest first load fetches the icons it draws.
 */
export function guestIconFiles(root) {
  const taken = new Set([...bootIconFiles(root), ...homeIconFiles(root)]);
  const roots = [...publicRoots(root), ...GUEST_CHROME_ROOTS.map((r) => toPosix(path.join(root, r)))];
  return new Set([...drawnIcons(root, roots)].filter((i) => !taken.has(i)));
}

/**
 * Home's icons that the guest Jobs page (/browse) draws too, mostly the job categories: vite.config's `icons-home-guest`
 * group. In one chunk with the rest of Home's, /browse fetched about 35 icons to draw 12 and sat 36 bytes under its
 * download limit (2026-12-28).
 */
export function homeGuestIconFiles(root) {
  const browse = drawnIcons(root, [toPosix(path.join(root, BROWSE_GUEST_ROOT))]);
  return new Set([...homeIconFiles(root)].filter((i) => browse.has(i)));
}

/** The Declutter first screen's roots: the page and its default (Browse) tab, which declutterRoute.ts starts together. */
/**
 * The icons the Declutter Selling tab draws (DeclutterMineViews and its static reach), not already pinned as boot,
 * Home, item, guest or Declutter first-screen icons. vite.config pins them as `icons-selling` (lander 11-08): the
 * trades + b6 redesign changed which pages import which icons, and the entriesAware merge regrouped them so
 * /declutter?tab=selling fetched ~8 KB gz of icons it does not draw (553 -> 563 KB gz, budget 532 +5%).
 */
const DECLUTTER_SELLING_ROOTS = ["src/components/declutter/DeclutterMineViews.tsx"];
export function sellingIconFiles(root) {
  return tabIconFiles(root, DECLUTTER_SELLING_ROOTS, []);
}
/**
 * The icons the Declutter Buying tab draws (DeclutterBuyingViews, its own module since Q178 11-20), not already pinned
 * above or as Selling's. vite.config pins them as `icons-buying`: unpinned, the entriesAware merge put them in chunks of
 * other screens' icons, and the Buying first screen fetched two such chunks (8.8 KB gz; 552 -> 554 KB gz, measured).
 */
const DECLUTTER_BUYING_ROOTS = ["src/components/declutter/DeclutterBuyingViews.tsx"];
export function buyingIconFiles(root) {
  return tabIconFiles(root, DECLUTTER_BUYING_ROOTS, sellingIconFiles(root));
}
/**
 * The icons a gift guide page draws (GiftGuides.tsx and its static reach), not already pinned above. vite.config pins
 * them as `icons-guides` (lander 11-22, train 1122b): the polish lanes deleted the /shop-small page and one ArrowUpRight
 * import, and the entriesAware merge regrouped the icon chunks so /gift-guides/:slug fetched an 80-icon chunk of other
 * screens' icons for its one unpinned icon, ShoppingCart (4.8 -> 7.3 KB gz; the route 356 KB gz, budget 336 +5%).
 */
const GIFT_GUIDES_ROOTS = ["src/pages/info/GiftGuides.tsx"];
export function guidesIconFiles(root) {
  return tabIconFiles(root, GIFT_GUIDES_ROOTS, [...sellingIconFiles(root), ...buyingIconFiles(root)]);
}
/**
 * The icons Profile's first screen draws (PROFILE_FIRST_SCREEN_ROOTS' static reach), not already pinned above or as a
 * gift guide's or Admin's. vite.config pins them as `icons-profile` (lander 11-22, train 1122b): the same regroup that
 * gave the guides an 80-icon chunk split the 52-icon chunk /profile shared with them, so /profile fetched two merged
 * chunks for Pencil and RotateCw (4.7 + 7.2 KB gz; 349 -> 356 KB gz). Admin's icons stay in icons-admin: in this pin
 * the ten Profile shares with Admin (Mail, Landmark, ...) put a second chunk on /admin (+2.2 KB gz, measured).
 */
export function profileIconFiles(root) {
  return tabIconFiles(root, PROFILE_FIRST_SCREEN_ROOTS, [...sellingIconFiles(root), ...buyingIconFiles(root), ...guidesIconFiles(root), ...adminIconFiles(root)]);
}
/** The icons `roots` statically draw, less every set pinned before them (and `alsoTaken`). */
function tabIconFiles(root, roots, alsoTaken) {
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  const drawn = new Set();
  for (const f of staticReach(root, roots.map((r) => toPosix(path.join(root, r))))) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) drawn.add(fileOf.get(name));
      }
    }
  }
  const split = guestIconSplit(root);
  const taken = new Set([...split.shared, ...split.own, ...split.landing, ...split.declutter, ...bootIconFiles(root), ...homeIconFiles(root), ...itemIconFiles(root), ...alsoTaken]);
  return new Set([...drawn].filter((i) => !taken.has(i)));
}

// DeclutterHomeView (a member's tabs) loads apart from the page since Q2705 (11-14) but is still a member's first screen
// (declutterRoute.ts starts it beside the page). Left out, its icons (Tags, ...) fell out of icons-declutter into the
// merged icon chunks, which regrouped and put another icons chunk on /admin's critical path (measured).
export const DECLUTTER_FIRST_SCREEN_ROOTS = ["src/pages/declutter/DeclutterPage.tsx", "src/components/declutter/DeclutterBrowseView.tsx", "src/components/declutter/DeclutterHomeView.tsx"];

/**
 * guestIconFiles split in two (Q2707/Q2708, Builder 3 11-05): `shared` = the guest icons the Declutter first screen
 * (DeclutterPage + its Browse tab, and guest /browse's own chunk, which /declutter fetches) also draws, `own` = the
 * rest. vite.config pins them as `icons-guest-shared` and
 * `icons-guest`. As one pin, /declutter fetched all 73 guest icons to draw ~40 of them (on-path icons 18.3 -> 23.2 KB
 * gz, /declutter 465 -> 469). A guest page fetches both chunks; /declutter fetches only the shared one.
 */
export function guestIconSplit(root) {
  const guest = guestIconFiles(root);
  const index = fs.readFileSync(path.join(root, "node_modules/lucide-react/dist/esm/lucide-react.mjs"), "utf8");
  const fileOf = new Map();
  for (const m of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const n of m[1].matchAll(/default as (\w+)/g)) fileOf.set(n[1], m[2]);
  }
  const drawn = new Set();
  // Plus guest /browse's own modules: vite.config's browse-first-screen chunk holds them, /declutter fetches that
  // chunk (its Browse tab shares code with it), and the chunk imports every icon its modules draw.
  const reach = new Set([...staticReach(root, DECLUTTER_FIRST_SCREEN_ROOTS.map((r) => toPosix(path.join(root, r)))), ...guestBrowseSplit(root).browseOnly]);
  for (const f of reach) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) drawn.add(fileOf.get(name));
      }
    }
  }
  const shared = new Set([...guest].filter((i) => drawn.has(i)));
  // `declutter`: the rest of what that first screen draws (not boot, Home, guest or item icons), pinned as
  // `icons-declutter`. Left to the entriesAware merge, its icons rode in two 77-icon chunks and /declutter fetched
  // ~220 icons to draw ~120 (465 -> 468 KB gz).
  const taken = new Set([...guest, ...bootIconFiles(root), ...homeIconFiles(root), ...itemIconFiles(root)]);
  const own = [...guest].filter((i) => !shared.has(i));
  // `landing` (train 1120f, 2026-11-20): the guest icons only the landing (src/pages/info/Index.tsx) draws, pinned as
  // `icons-landing`. In `icons-guest`, the landing's How it works step icons (site polish 11-20: Coins, Handshake,
  // PackageCheck, PenLine, UserCheck, Wallet) put /login 249 KB and /signup 263 KB over their budgets (237 / 250 +5%).
  const landingRoot = toPosix(path.join(root, "src/pages/info/Index.tsx"));
  const nonLanding = new Set();
  const others = [...publicRoots(root).filter((r) => toPosix(r) !== landingRoot), ...GUEST_CHROME_ROOTS.map((r) => toPosix(path.join(root, r)))];
  for (const f of staticReach(root, others)) {
    if (!/\.(tsx?|mjs)$/.test(f)) continue;
    const src = codeOf(f);
    for (const x of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
      for (const n of x[1].split(",")) {
        const name = n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0];
        if (fileOf.has(name)) nonLanding.add(fileOf.get(name));
      }
    }
  }
  const landing = new Set(own.filter((i) => !nonLanding.has(i)));
  return { shared, own: new Set(own.filter((i) => !landing.has(i))), landing, declutter: new Set([...drawn].filter((i) => !taken.has(i))) };
}

/** The module whose import loads supabase-js (createClient at module scope) and its 30 KB gz chunk. */
export const SUPABASE_CLIENT = "src/integrations/supabase/client.ts";

/**
 * Every src module (absolute posix path) whose static closure reaches the Supabase client, the client included
 * (Q2705, Builder 4, 2026-11-09). vite.config.ts's home-shared and shared-late groups each held both kinds, so a page
 * that ran only client-free ones (the guest landing: i18n, format, page meta...) still imported those chunks, and
 * with them the client and the 29 KB gz supabase chunk. Closed under importers (if A imports B and B reaches the
 * client, A does too), so a chunk of client-free modules never imports a chunk of these.
 * One read per src file, then a reverse walk from the client. Over-approximating (an import in a comment) only puts
 * a module with the client, where it was before.
 */
export function clientReachers(root) {
  const client = toPosix(path.join(root, SUPABASE_CLIENT));
  if (!fs.existsSync(client)) throw new Error(`bootReach: ${SUPABASE_CLIENT} not found. Fix clientReachers.`);
  const importers = new Map();
  const walkDir = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walkDir(p);
      else if (/\.(tsx?|mjs|js)$/.test(e.name) && !e.name.includes(".test.") && !e.name.endsWith(".d.ts")) {
        const file = toPosix(p);
        for (const m of fs.readFileSync(p, "utf8").matchAll(STATIC)) {
          const dep = resolveSpecifier(root, file, m[1]);
          if (!dep) continue;
          if (!importers.has(dep)) importers.set(dep, []);
          importers.get(dep).push(file);
        }
      }
    }
  };
  walkDir(path.join(root, "src"));
  const out = new Set([client]);
  const stack = [client];
  while (stack.length) for (const imp of importers.get(stack.pop()) ?? []) if (!out.has(imp)) (out.add(imp), stack.push(imp));
  return out;
}
