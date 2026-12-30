import { defineConfig, loadEnv, type Plugin } from "vite";
import { entryBootPreloads, trimEntryRouteDeps, trimLoadedDeps, type EntryRouteBundle } from "./scripts/perf/entryRouteDeps.mjs";
import { movedPagesOf, pageListsModule, rewritePageImports } from "./scripts/perf/pageLists.mjs";
import { isReactRouterCore, trimReactRouter } from "./scripts/perf/trimReactRouter.mjs";
import { stripHtmlComments } from "./scripts/perf/stripHtmlComments.mjs";
import { isCssStringModule, stripCssStringComments } from "./scripts/perf/stripCssStringComments.mjs";
import { PRICE_FEED_FILE, buildPriceFeed } from "./scripts/lib/giftGuidePriceFeed.mjs";
import { buildLiveData } from "./scripts/lib/giftGuideLiveData.mjs";
import { PDF_WORKER_ID, pdfWorkerForIos15 } from "./scripts/lib/pdfWorkerIos15.mjs";
import { BUILD_INFO_FILE, readAppVersions } from "./scripts/lib/liveUpdateInfo.mjs";
import { APP_DROPPED_GUIDE_DIRS, APP_GUIDE_PHOTO_MODULE_RE, absoluteGuidePhotos } from "./scripts/lib/appGuidePhotos.mjs";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { createRequire } from "module";
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { VitePWA } from "vite-plugin-pwa";
import { visualizer } from "rollup-plugin-visualizer";
import { ITEM_PAGES_PINNED_RE, SHARED_DIR_RE, adminIconFiles, bootModules, clientReachers, bootIconFiles, declutterItemSplit, declutterTabSplit, directLinkSplit, guestIconSplit, guestBrowseSplit, sellingIconFiles, buyingIconFiles, guidesIconFiles, profileIconFiles, homeGuestIconFiles, homeIconFiles, homePageRoots, itemIconFiles, jobsBrowseFirstScreenModules, jobsBrowseReach, profileFirstScreenModules, signedInOnlyModules, signedInSplit, staticReach } from "./scripts/perf/bootReach.mjs";

const require = createRequire(import.meta.url);
/** The register-on-import English screen dictionaries (src/lib/i18n/en*.ts minus enCore/enRegistry and the en.ts type). */
const I18N_SCREEN_DICTS = readdirSync(path.join(process.cwd(), "src/lib/i18n"))
  .filter((f) => /^en[A-Z]\w*\.ts$/.test(f) && f !== "enCore.ts" && f !== "enRegistry.ts")
  .map((f) => f.replace(/\.ts$/, ""));
/**
 * One panel's words, imported by that one panel only (i18nDictionariesRideWithTheirScreens.test.ts checks it): no group,
 * so each is inlined into its panel's chunk instead of being one more small file on the item page (Q178).
 * enMoneyTiles and enJobLines left this set in the 11-18 train: area 11 M12/M13 gave each three importers
 * (HomeMoneyTiles, PayoutFailedCard, payoutProblems; OnTheWayNow, jobProgressState, reviewTimeLeft), so each is a
 * grouped dictionary with its own chunk now. enListForSeller left it in fix queue 12-03 (DEC-519/DEC-522): the Helpr's
 * ListForSellerPanelOpen and the seller's ListedForYouCard + ApprovePickupTimes all draw its words.
 * enPorchPlaces left it in land #5251: ConfirmPickupSpot (porch places, refund return, sell porch places) draws its
 * ppk.spot words too, so it is a grouped dictionary with its own chunk.
 * enBoughtWhatNext (land #5196, Q178): the on-demand "What next" sheet after paying; in enDeclBuy its words sat on
 * /declutter?tab=buying's critical path.
 */
const I18N_PANEL_DICTS = new Set(["enOffer", "enQuestions", "enFree", "enOfferTrade", "enSellSummary", "enFreeAsk", "enChatEvents", "enSellingNow", "enJobSteps", "enNextStep", "enAiDraft", "enItemPage", "enGuest", "enBoughtWhatNext", "enSignupWhy", "enZipWords"]);

// Build identity — baked into the bundle at build time so any running app
// can show exactly which commit it was built from without any API calls.
const appCommit = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf-8" }).trim();
  } catch {
    // Silence is correct: this is a probe, not a failure. Vercel's build
    // clone is not guaranteed to be a usable git checkout, so `git` being
    // absent or the directory not being a repo is the EXPECTED path there —
    // VERCEL_GIT_COMMIT_SHA is the answer in that case, and "dev" is the
    // answer for a tarball checkout. Reporting would fire on every CI build.
    return process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev";
  }
})();
const appBuiltAt = new Date().toISOString();

// OTA bundle number (docs/OTA_UPDATES.md): the UTC build time as yyyymmddHHMMSS,
// or OTA_BUNDLE when scripts/ota/build-ota.mjs passes the one it signs. The app
// installs a published OTA bundle only when its number is higher than this one,
// so a newer store build is never replaced by an older OTA bundle.
const otaBundle = /^[1-9][0-9]{13}$/.test(process.env.OTA_BUNDLE ?? "")
  ? (process.env.OTA_BUNDLE as string)
  : appBuiltAt.replace(/[^0-9]/g, "").slice(0, 14);

// FULL commit SHA, for the build stamp the prod-freshness gate reads back.
//
// `appCommit` above is deliberately SHORT (7 chars) because it is for human
// display. The freshness gate needs the full 40-char SHA so it can ask git
// whether the commit prod is serving is an ancestor of / equal to the commit
// CI just pushed — a 7-char prefix is a lookup, not an identity, and would
// make that check ambiguous.
//
// On Vercel, VERCEL_GIT_COMMIT_SHA is authoritative and is preferred over
// `git rev-parse`, because Vercel's build clone is not guaranteed to be a
// usable git checkout.
const appCommitFull = (() => {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromVercel && /^[0-9a-f]{40}$/i.test(fromVercel)) return fromVercel;
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
  } catch {
    // Same probe as `appCommit` above — see the comment there. VERCEL_GIT_COMMIT_SHA
    // was already preferred over git when it is present, so reaching here means
    // neither source exists and "dev" is the honest answer.
    return "dev";
  }
})();

// ─── Build-time env guard ───────────────────────────────────────────────────
// The VITE_* vars whose absence produces a bundle that CANNOT BOOT.
//
// `createClient` in src/integrations/supabase/client.ts runs at MODULE SCOPE
// and throws when handed undefined. App.tsx imports it eagerly, so the throw
// lands before createRoot().render(<App/>): React never mounts, the splash
// auto-hides after 1.5s, and the app sits on index.html's #boot-loader — a
// blank wrought-iron H — forever, with no error surfaced anywhere.
//
// The catastrophic part is that VITE BUILDS THIS PERFECTLY HAPPILY. `vite
// build` with no env exits 0 and emits a complete, well-formed, correctly
// hashed bundle; the defect only appears when a user launches the app. So
// every "did the build succeed?" signal — the green check, the exit code, the
// artifact size — reports healthy on an app that is 100% dead.
//
// This guard lives in the BUILD, not in a workflow, on purpose. The same fix
// was applied as inline shell inside ios-beta.yml on 2026-08-20; deploy.yml —
// the App Store release lane — was never given it and still shipped
// `npm run build:ios` with zero VITE_* env four months later. A guard that
// each new workflow author has to remember to copy is a guard that decays.
// Here, every call site gets it: both iOS lanes, Vercel, local fastlane, and
// any workflow written after this comment.
const REQUIRED_BUILD_ENV = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
] as const;

// `apply: "build"` + buildStart means this fires ONLY for a real `vite build`
// — never on config load, dev server, or vitest, all of which also evaluate
// this file.
/**
 * B86 speed (11-01): in the build, @supabase/auth-js's passkey (lib/webauthn) and Sign-In with Ethereum
 * (lib/web3/ethereum) helpers resolve to src/vendorStubs/authJsPasskeyStub.ts. GoTrueClient imports
 * them statically, so they rode in the supabase chunk on every page (4.2 KB gz) though Helpr never uses either.
 * Guard: src/test/authJsPasskeyStubMatchesImports.test.ts.
 */
const AUTH_JS_STUBBED = ["./lib/webauthn", "./lib/web3/ethereum"];
const authJsNoPasskeys = (): Plugin => ({
  name: "auth-js-no-passkeys",
  apply: "build",
  enforce: "pre",
  resolveId(source, importer) {
    if (!importer || !/[\\/]@supabase[\\/]auth-js[\\/]dist[\\/]module[\\/]GoTrueClient\.js$/.test(importer)) return null;
    // B87: GoTrueAdminApi (auth.admin) is a stand-in keeping only signOut, the one call a browser client makes
    // (src/vendorStubs/authJsAdminStub.ts; 1.4 KB gz). Guard: src/test/authJsAdminStubKeepsSignOut.test.ts.
    if (source === "./GoTrueAdminApi") return path.resolve(__dirname, "src/vendorStubs/authJsAdminStub.ts");
    if (!AUTH_JS_STUBBED.includes(source)) return null;
    return path.resolve(__dirname, "src/vendorStubs/authJsPasskeyStub.ts");
  },
});

/**
 * DEC-606 (2026-12-25): preload lists of pages that cannot be asked for before main has run leave main's chunk for their
 * own (scripts/perf/pageLists.mjs says why, which and how; src/boot/pageImport.ts is what runs). Build only: dev and
 * tests read App.tsx as written. Guard: src/test/pageListsLeaveBoot1225.test.ts.
 */
const pageLists = (): Plugin => ({
  name: "lh-page-lists",
  apply: "build",
  enforce: "pre",
  async transform(code, id) {
    const file = norm(id);
    if (file.endsWith("/src/App.tsx")) return rewritePageImports(code, movedPagesOf(process.cwd()), (await import("magic-string")).default);
    if (file.endsWith("/src/boot/pageLists.ts")) return { code: pageListsModule(movedPagesOf(process.cwd())), map: null };
    return null;
  },
});

/** DEC-606 (12-25): the framework and server-component code a <BrowserRouter> app never runs leaves react-router (scripts/perf/trimReactRouter.mjs). */
const routerWithoutFramework = (): Plugin => ({
  name: "react-router-without-framework",
  apply: "build",
  async transform(code, id) {
    return isReactRouterCore(id.split("?")[0], code) ? trimReactRouter(code, (await import("magic-string")).default) : null;
  },
});

/**
 * SPQ-02 / SPQ-03 (12-30): src/lib/declutter/api.ts only declares functions; loading it does nothing by itself. Said so to
 * the bundler, a page that takes one re-exported read from it (Search, a public profile, the job page) downloads that
 * read's own file (browseReads.ts, personCard.ts), not the whole API and the Declutter error table it imports.
 */
const declutterApiOnlyDeclares = (): Plugin => ({
  name: "declutter-api-only-declares",
  apply: "build",
  transform: (_code, id) => (/[\\/]src[\\/]lib[\\/]declutter[\\/]api\.ts$/.test(id.split("?")[0]) ? { moduleSideEffects: false } : null),
});

const requireBuildEnv = (mode: string): Plugin => ({
  name: "require-build-env",
  apply: "build",
  buildStart() {
    // `vite build --mode development` (npm run build:dev) is a debugging
    // artifact that is never shipped or uploaded, so it is exempt.
    if (mode !== "production") return;

    // loadEnv, not process.env: it merges the .env files Vite itself reads
    // (how local and fastlane builds get their config) with any VITE_-prefixed
    // process.env vars (how CI passes secrets). Reading process.env alone
    // would falsely fail every local build.
    const env = loadEnv(mode, process.cwd(), "VITE_");

    // A shipped native build with Turnstile off can never sign anyone in.
    // Supabase Auth has required a captcha token since 2026-10-07 (Q1314), and
    // an app built without VITE_TURNSTILE_ENABLED sends none, so every email
    // login, sign-up and password reset is refused ("no captcha_token found")
    // and the user sees "The security check didn't finish". A binary has no
    // OTA, so the only cure is another build. The gate defaulted to off and
    // ios-beta.yml / deploy.yml never set it: only the hand-cut 7117 had it.
    // build:ios now sets it; this refuses any native build that lost it.
    if (isCapacitorBuild && env.VITE_TURNSTILE_ENABLED !== "true") {
      throw new Error(
        "\n\n  Refusing to build: VITE_TURNSTILE_ENABLED is not \"true\" for a native (Capacitor) build.\n\n" +
          "  Supabase Auth requires a Turnstile captcha token (Q1314). Without it this app\n" +
          "  cannot log in, sign up or reset a password, and an installed binary cannot be fixed.\n" +
          "  Build with `npm run build:ios`, which sets it.\n",
      );
    }

    const missing = REQUIRED_BUILD_ENV.filter((key) => !env[key]);
    if (!missing.length) return;

    throw new Error(
      `\n\n  Refusing to build: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing.\n\n` +
        "  This build would produce a bundle that cannot boot. createClient() throws at\n" +
        "  module scope, React never mounts, and the app hangs on the boot-loader forever\n" +
        "  — a white screen with no error, on every launch.\n\n" +
        "  In CI:    add the repo secrets to the build step's `env:` block.\n" +
        "            Copy the block in .github/workflows/ios-beta.yml (\"Build web bundle\").\n" +
        "  Locally:  populate .env at the repo root. These are the PUBLISHABLE/anon keys —\n" +
        "            public by design, already in every shipped bundle, not service-role\n" +
        "            secrets. RLS is the real boundary.\n",
    );
  },
});

const reactEntry = require.resolve("react");
const reactDomEntry = require.resolve("react-dom");
const reactDomClientEntry = require.resolve("react-dom/client");
const reactJsxRuntimeEntry = require.resolve("react/jsx-runtime");
const reactJsxDevRuntimeEntry = require.resolve("react/jsx-dev-runtime");
const isCapacitorBuild = process.env.VITE_CAPACITOR_BUILD === "1";
// Opt-in bundle analyzer: `ANALYZE=1 npm run build` writes dist/stats.html.
// Off by default so normal builds don't pay the analysis overhead.
const isAnalyze = process.env.ANALYZE === "1";

// https://vitejs.dev/config/
/**
 * Dev only: when the dependency set changes under a running dev server
 * (npm install, an agent adding a package), restart it with a fresh
 * pre-bundle. Otherwise the server keeps answering lazy route chunks with
 * "504 (Outdated Optimize Dep)", and the route renders "This page hit a
 * problem." That hit the owner on /terms, /rules and /privacy twice on
 * 2026-09-12; both times the only fix was clearing node_modules/.vite and
 * restarting by hand.
 */
function restartOnDependencyChange(): Plugin {
  return {
    name: "lh-restart-on-dependency-change",
    apply: "serve",
    configureServer(server) {
      const lockfile = path.resolve(__dirname, "package-lock.json");
      server.watcher.add(lockfile);
      server.watcher.on("change", (file) => {
        if (path.resolve(file) !== lockfile) return;
        server.config.logger.info("[lh] package-lock.json changed: restarting with a fresh dependency pre-bundle", { timestamp: true });
        void server.restart(true);
      });
    },
  };
}

const { signedInOnly } = signedInOnlyModules(process.cwd());
const { deep: signedInDeep, declutterOnly, homeOff, homeLate } = signedInSplit(process.cwd());
const { browseFirst: declutterBrowseFirst, buyingFirst: declutterBuyingFirst } = declutterTabSplit(process.cwd(), { declutterOnly });
const { itemDeep: declutterItemDeep,itemPages: declutterItemPages, itemFirst: declutterItemFirst, itemShared: declutterItemShared } = declutterItemSplit(process.cwd(), { deep: signedInDeep, homeOff, declutterOnly });
const directLinks = directLinkSplit(process.cwd());
const { own: profileFirstScreen, shared: profileSharedLeaves } = profileFirstScreenModules(process.cwd(), { deep: signedInDeep, homeOff });
const jobsBrowseFirstScreen = jobsBrowseFirstScreenModules(process.cwd(), { homeOff });
// Q2705 pass 2 (11-17): all of /jobs' Browse reach; the jobs-late, jobs-signed-in and jobs-dock groups read it.
const jobsReach = jobsBrowseReach(process.cwd());
// SPQ-03 (12-30): everything a member's job page statically reaches; the job-page-bits group reads it.
const jobPageReach = staticReach(process.cwd(), [path.join(process.cwd(), "src/pages/jobs/jobPage/JobPage.tsx")]);
const homeIcons = homeIconFiles(process.cwd());
const homeGuestIcons = homeGuestIconFiles(process.cwd());
const bootIcons = bootIconFiles(process.cwd());
const itemIcons = itemIconFiles(process.cwd());
// Admin's own icons (bootReach.mjs adminIconFiles): pinned so the entriesAware merge cannot regroup them onto /admin.
const adminIcons = adminIconFiles(process.cwd());
const { own: guestIcons, shared: guestSharedIcons, declutter: declutterIcons } = guestIconSplit(process.cwd());
// Train 1120f (2026-11-20): the icons only the landing draws, their own pin (bootReach.mjs guestIconSplit `landing`).
const { landing: landingIcons } = guestIconSplit(process.cwd());
const sellingIcons = sellingIconFiles(process.cwd());
const buyingIcons = buyingIconFiles(process.cwd());
const guidesIcons = guidesIconFiles(process.cwd());
const profileIcons = profileIconFiles(process.cwd());
const bootSet = bootModules(process.cwd());
// B88: Home's PAGE reach. The every-page roots load after Home's first paint; with them here, their shared code
// (Legal's public page table, ...) rode app-shared onto every page's boot. Build: boot 204 -> 202 KB gz,
// /home 285 -> 282, /posts 205 -> 202, no route worse, rounds unchanged.
const homeSet = staticReach(process.cwd(), homePageRoots(process.cwd()));
// What Home's first screen runs: homePageRoots without its lazily loaded derivation (homeDerive.ts, through
// useNeedsYouTodos' loadModule), so signed-in-shared-away below can keep the derivation's own reads off /home's path.
const homeFirstPaintSet = staticReach(process.cwd(), homePageRoots(process.cwd()).filter((r) => !/[\\/]homeDashboard[\\/]homeDerive\.ts$/.test(r)));
// B86: the part of homeLate the dock itself runs (MobileNav's static reach). In one signed-in-late chunk with the
// other every-page roots' code (Legal's data export, the ID sheet's switch reads, award copy), the dock waited for all of it.
const dockSet = staticReach(process.cwd(), [path.join(process.cwd(), "src/components/MobileNav.tsx")]);
const bootOrHome = (f: string) => bootSet.has(f) || homeSet.has(f);
const homeOnly = (f: string) => homeSet.has(f) && !bootSet.has(f);
const norm = (id: string) => id.split("?")[0].replace(/\\/g, "/");
// Q178 12-03 (icons-boot): what boot runs besides its icons that lazy screens share: boot's components, the toast
// facade, Button's packages and lucide's runtime (every icon module imports it).
const bootDrawn = (id: string) =>
  (/[\\/]src[\\/]components[\\/]/.test(id) && bootSet.has(norm(id))) ||
  /[\\/]src[\\/]lib[\\/]sonnerFacade\.ts$/.test(id) ||
  /[\\/]node_modules[\\/](@radix-ui[\\/](react-slot|react-compose-refs)|class-variance-authority)[\\/]/.test(id) ||
  /lucide-react[\\/]dist[\\/]esm[\\/](?!icons[\\/]|lucide-react)/.test(id);
// Q2705 (Builder 4, 11-09): every src module whose static closure reaches the Supabase client (useFeature, authSignOut,
// socialAuth, the client itself...). See the home-shared-db and shared-late-db groups.
const reachesClient = clientReachers(process.cwd());
const lateShared = (id: string) => (SHARED_DIR_RE.test(id) || /[\\/]supabase[\\/]functions[\\/]/.test(id)) && !bootOrHome(norm(id));
const { browseOnly, homeShared: browseHomeShared } = guestBrowseSplit(process.cwd());
/** The bone guest /browse shares with the /home route skeleton; kept out of browse-first-screen (B86). */
// B87: Home's lazy section reads (see the home-declutter-reads and home-schedule-reads groups). Two groups, not one:
// api.ts imports myReads statically, so in one chunk the schedule reads rode onto /messages', /jobs' and /post-job's
// first screens (check-deferred-vendors).
const HOME_DECLUTTER_READS = /[\\/]src[\\/]lib[\\/]declutter[\\/](myReads|minePrefetchTake)\.ts$/;
const HOME_SCHEDULE_READS = /[\\/]src[\\/]lib[\\/](scheduleChange|scheduleClashes|notDeployedYet)\.ts$/;
// The per-user realtime channel (userRealtimeBus, realtimeRecovery, realtimeChannel): rides jobs-signed-in (see there).
const REALTIME_BUS = /[\\/]src[\\/]lib[\\/](userRealtimeBus|realtimeRecovery|realtimeChannel)\.ts$/;
// Q2706 (B98): Home's shop-order reads (useHomeSummary / useNeedsYouTodos import("@/lib/shops/orders")). In signed-in-deep
// they fetched that chunk and its closure (browse-first-screen, declutter-first-screen, signed-in-pages, ...) ~180 KB gz
// the moment the feature switches answered, before /home's money tile drew. src/test/homeLazyReadsStayLight.test.ts.
const HOME_SHOP_READS = /[\\/]src[\\/]lib[\\/]shops[\\/](orders|rpcErrorCopy|errors|louisianaClock|shopWords)\.ts$/;
// DEC-606 (12-25): shared code Home's first screen runs, boot never does, and SHARED_DIR_RE does not name: the edge
// functions' rule modules (cancellation fee, arrival, tip and Stripe fees...) and three constant files beside screens.
const HOME_ONLY_ELSEWHERE = /[\\/](supabase[\\/]functions[\\/]_shared[\\/]\w+|src[\\/](components[\\/](reviewPanel[\\/]types|job-card[\\/]trackerMounts)|pages[\\/]posts[\\/]postedJobs[\\/]applicantBadge))\.ts$/;
const HOME_DERIVE_LEAVES = /[\\/]src[\\/](pages[\\/]home[\\/]homeDashboard[\\/]useNeedsYouTodos|components[\\/]tracker[\\/]jobProgressSteps|components[\\/]job-card[\\/]helperStepRequest)\.ts$|[\\/]supabase[\\/]functions[\\/]_shared[\\/]stalledCompletion\.ts$/;
// Builder 1, 11-11: and BrowseViewToggle (the filter sheet's List/Map control): Declutter's browse bar imports it, and in
// browse-first-screen that one 0.4 KB module put the whole 20.6 KB gz guest-browse chunk on /declutter (481 -> 456 KB gz
// with feedPhase.ts in feed-phase). It rides alone.
// Builder 2, 11-14: and pull-to-refresh (usePullToRefresh, PullToRefreshWrapper): the You landing uses both, and in
// browse-first-screen they put that whole 20.3 KB gz guest-browse chunk (and the parish tables under it) on /profile's
// critical path. They ride outside it. Guard: src/test/avatarCropDialogLazy.test.ts.
// G1 (app audit 1123): and ScreenHeaderRow (SearchTriggerSlot), which guest /browse now reaches through its header row's
// BrowseTasksActions: in browse-first-screen it put that whole chunk and its closure on /gift-guides/:slug (GiftGuideShare
// draws ScreenHeaderRow; 313 -> 390 KB gz). It rides alone, as before. Guard: src/test/guestBrowseWebHeaderRow.test.tsx.
const PULL_TO_REFRESH = /[\\/]src[\\/](hooks[\\/]usePullToRefresh\.ts|components[\\/]PullToRefreshWrapper\.tsx)$/;
// First launch 12-03: and the guest intro lines (GuestIntro, GuestIntroLines): Declutter's loading frame
// (DeclutterSkeletons) draws them too, and in browse-first-screen they put that whole chunk and its closure on
// /declutter/item/:id (393 -> 421 KB gz, measured on this build). They ride outside it.
// Guard: src/test/firstLaunchPolish1203.test.tsx.
// Land train 12-22: and GuestFootRow (took the intro's place in DeclutterGuestHome) and guestJobsCount (GuestSectionSwitch reads it):
// the same route as GuestSectionSwitch below, /declutter?tab=selling 506 -> 536 KB gz. Guard: src/test/declutterMemberSkipsGuestBrowse.test.ts.
// Land #5223 (12-09): and GuestSectionSwitch (the guest's Jobs / Declutter switch). DeclutterGuestHome draws it, and
// DeclutterPage reaches DeclutterGuestHome statically for members too (DeclutterHomeEntry), so in browse-guest-screen it
// put that chunk, and through GuestBrowseSkeleton's JobCardSkeleton the whole browse-first-screen chunk and the parish
// tables, on every member's Selling and Buying first screen (Q178: /declutter?tab=selling 514 KB gz of 487 + 5%).
// It rides outside both. Guard: src/test/declutterMemberSkipsGuestBrowse.test.ts.
const BROWSE_GROUP_SKIPS = /[\\/]src[\\/](components[\\/]ui[\\/]skeleton\.tsx|hooks[\\/](useMembershipsOn|useArrivalGate|usePullToRefresh)\.ts|components[\\/]dashboard[\\/]browseTasksToolbar[\\/]BrowseViewToggle\.tsx|components[\\/]PullToRefreshWrapper\.tsx|components[\\/]ui[\\/]ScreenHeaderRow\.tsx|components[\\/]sections[\\/](GuestFootRow\.tsx|guestJobsCount\.ts)|components[\\/]sections[\\/]GuestSectionSwitch\.tsx)$/;
// Builder 3, 11-04: the dialog primitives guest /browse shares with Money (EarningsTab) and other signed-in screens. In
// browse-first-screen, Money's static import of them put that whole 28.9 KB gz guest-browse chunk on its critical path.
const DECLUTTER_CATEGORY_ICONS = /[\\/]src[\\/]lib[\\/]declutter[\\/]categoryIcons\.ts$/;
const DIALOG_PRIMITIVES = /[\\/]src[\\/]components[\\/]ui[\\/](dialog\.tsx|dialogProse\.tsx|dialogActions\.tsx|popupDismiss\.tsx|popupFooter\.ts|useDialogFocus\.ts)$/;

/**
 * THE ENTRY'S ROUTE PRELOAD LISTS SKIP WHAT main.tsx's LIST ALREADY NAMES (B48, 11-03).
 *
 * src/entry.ts starts main.tsx and, in the same tick and after it, the route's page chunks (routePreload.ts). Vite
 * writes each import's whole static closure into the entry's __vite__mapDeps lists, so every route list repeated
 * main's shared chunks (rolldown runtime, preload helper, React, app-shared, tanstack, supabase, the toast facade...).
 * The preload helper adds one <link rel="modulepreload"> per URL and skips a URL that already has one, and main's
 * import runs first, so those repeats never added a link: they were bytes in the chunk every page downloads first
 * (the entry, budget 5.0 KB gz +5% in scripts/perf/critical-path-budget.json). The route lists now name only what
 * main's closure does not; the links the page gets, and their order, are the same. Only the entry chunk's own
 * imports are trimmed, and never main's own list (scripts/perf/entryRouteDeps.mjs, src/test/entryRouteListsSkipMain.test.ts).
 */
let builtBundle: EntryRouteBundle | null = null;
const captureBundle = (): Plugin => ({
  name: "lh-capture-bundle",
  // Before vite:build-import-analysis (a post plugin) writes the preload lists from the same bundle.
  generateBundle: {
    order: "pre",
    handler(_opts, bundle) {
      builtBundle = bundle as unknown as EntryRouteBundle;
    },
  },
});

export default defineConfig(({ mode, command }) => ({
  define: {
    __APP_COMMIT__: JSON.stringify(appCommit),
    __APP_BUILT_AT__: JSON.stringify(appBuiltAt),
    // Full commit SHA, reused as the Sentry release tag when VITE_SENTRY_RELEASE
    // isn't set (lh-observability audit, OBS-005). VITE_SENTRY_RELEASE is only
    // ever set inside sentry-release.yml's build — a bundle built solely to
    // upload sourcemaps, never deployed. The bundle Vercel actually serves has
    // no VITE_SENTRY_RELEASE and no VITE_APP_VERSION, so every real production
    // Sentry event fell back to the hardcoded "1.0.0" string — a release
    // Sentry never received sourcemaps for, so no production stack trace could
    // ever symbolicate. `appCommitFull` already exists for the build-commit
    // meta tag and is correct on Vercel via VERCEL_GIT_COMMIT_SHA; exposing it
    // here closes the gap with zero new secrets.
    __APP_COMMIT_FULL__: JSON.stringify(appCommitFull),
    __OTA_BUNDLE__: JSON.stringify(otaBundle),
  },
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    captureBundle(),
    restartOnDependencyChange(),
    requireBuildEnv(mode),
    authJsNoPasskeys(),
    pageLists(),
    routerWithoutFramework(),
    declutterApiOnlyDeclares(),
    react(),
    // Saved-gift price alerts (owner 2026-11-21): every checked guide price, by shop link, as
    // /gift-guides/price-feed.json, so the gift-price-alerts edge function compares the prices the deployed guides show.
    // Not imported by any page (no bytes on any critical path). Guard: src/test/giftPriceAlerts.test.ts.
    {
      name: "lh-gift-price-feed",
      apply: "build",
      generateBundle() {
        const feed = buildPriceFeed(path.join(process.cwd(), "src/content/giftGuidePicks"));
        this.emitFile({ type: "asset", fileName: PRICE_FEED_FILE, source: JSON.stringify(feed) });
      },
    } satisfies Plugin,
    // Live gift-guide data (owner 2026-11-23: "make the app's guides pull the latest gifts, prices and deals from the
    // website, so later edits show up without new reviews"): every live guide data file as
    // /gift-guides/data/<name>.<hash>.json plus /gift-guides/data/manifest.json, read by src/lib/liveGuideData.ts after
    // the bundled copy has drawn. JSON only, never code. Not imported by any page. Guard: src/test/liveGuideData1123.test.ts.
    {
      name: "lh-gift-guide-live-data",
      apply: "build",
      generateBundle() {
        for (const a of buildLiveData(process.cwd(), appBuiltAt).assets) this.emitFile({ type: "asset", fileName: a.fileName, source: a.source });
      },
    } satisfies Plugin,
    // Stamp the built index.html with the commit it was built from.
    //
    // WHY: `__APP_COMMIT__` has existed in `define` above for months, but no
    // source file ever referenced it — and Vite's `define` is a token
    // substitution, so an identifier nobody uses is substituted nowhere and
    // reaches the bundle nowhere. The build identity was, in practice, not
    // emitted at all. Nothing could read it back, and nothing did.
    //
    // That is what made all three of this repo's "green CI over a stale prod"
    // incidents invisible: there was no way for any check to ask the live site
    // which commit it is actually serving. .github/workflows/prod-freshness.yml
    // now reads this tag after every push to main and fails if prod is behind.
    //
    // Emitted into index.html rather than into the JS bundle so it can be read
    // with a single HTTP GET, with no JS execution and no headless browser.
    // index.html is served `max-age=0, must-revalidate` (vercel.json), so the
    // value read is always the deployed one, never a CDN copy.
    {
      name: "html-build-stamp",
      apply: "build",
      enforce: "post",
      transformIndexHtml(html: string) {
        return html.replace(
          /<\/head>/i,
          `  <meta name="build-commit" content="${appCommitFull}">\n` +
            `    <meta name="build-time" content="${appBuiltAt}">\n` +
            `  </head>`,
        );
      },
    } satisfies Plugin,
    // Builder 2 (11-15): index.html's head starts a member's first-screen reads (see the script beside
    // <meta name="lh-signed-in-prefetch">). Its hashed inline script cannot name the chunk (the file name changes every
    // build, and so would the CSP hash), so the build writes the URL into the meta. No chunk, no build: a silent miss
    // would put the reads back at 2.9 s. Guard: src/boot/signedInPrefetchFromHead.test.ts.
    {
      name: "lh-signed-in-prefetch-url",
      apply: "build",
      enforce: "post",
      transformIndexHtml(html: string, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find(
          (c) => c.type === "chunk" && norm(c.facadeModuleId ?? "").endsWith("/src/boot/signedInPrefetch.ts"),
        );
        if (!chunk) throw new Error("lh-signed-in-prefetch-url: no chunk for src/boot/signedInPrefetch.ts");
        const meta = '<meta name="lh-signed-in-prefetch" content="" />';
        if (!html.includes(meta)) throw new Error("lh-signed-in-prefetch-url: index.html has no empty lh-signed-in-prefetch meta");
        return html.replace(meta, `<meta name="lh-signed-in-prefetch" content="/${chunk.fileName}" />`);
      },
    } satisfies Plugin,
    // Q2705 (11-09): index.html's history comments ship to no one: 29% of the built page's brotli bytes, all ahead
    // of the first frame on Slow 4G. Script and style blocks are left byte-identical (CSP hashes). See the module.
    {
      name: "html-strip-comments",
      apply: "build",
      enforce: "post",
      transformIndexHtml: { order: "post", handler: (html: string) => stripHtmlComments(html) },
    } satisfies Plugin,
    // Land #5221 (12-09): a comment inside a CSS-in-a-string module is string text the minifier keeps, so the gift
    // guide look's 81 rule histories (23.8 KB raw) rode every /gift-guides/:slug visit. Lines keep their numbers.
    {
      name: "css-string-strip-comments",
      apply: "build",
      enforce: "pre",
      transform: (code: string, id: string) => (isCssStringModule(id) ? { code: stripCssStringComments(code, id), map: null } : null),
    } satisfies Plugin,
    isAnalyze && visualizer({
      filename: "dist/stats.html",
      open: false,
      gzipSize: true,
      brotliSize: true,
      template: "treemap",
    }) as Plugin,
    // Strip the <meta http-equiv="Content-Security-Policy"> tag from the
    // web build. The meta exists for Capacitor (file:// loads can't get
    // HTTP headers), but on web Vercel injects a CSP header from
    // vercel.json. When BOTH are present the browser intersects them per
    // W3C CSP spec — the meta is more restrictive, so it silently blocks
    // resources the header allows (PostHog ingestion, OpenAI, Stripe
    // checkout iframes, blob: workers, unsafe-eval). This plugin keeps
    // the meta only for the Capacitor bundle where it's actually needed.
    // public/ota/ holds the published OTA release (docs/OTA_UPDATES.md). Vite
    // copies public/ into every build; the website serves it from there, but
    // the app bundle must not carry the previous release inside itself.
    isCapacitorBuild && {
      name: "ios-drop-ota-release",
      apply: "build",
      closeBundle() {
        rmSync(path.resolve(__dirname, "dist/ota"), { recursive: true, force: true });
        // FTU-1577: the guide photo folders (cutouts alone are 123 MB) made the App Store download ~190 MB.
        // The app reads them from the live site instead (ios-guide-photos-from-site below).
        for (const dir of APP_DROPPED_GUIDE_DIRS) rmSync(path.resolve(__dirname, "dist", dir), { recursive: true, force: true });
      },
    } satisfies Plugin,
    // IOS-01: what this bundle knows, for scripts/check-live-update-current.mjs to compare with the live database.
    isCapacitorBuild && {
      name: "ios-build-info",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: BUILD_INFO_FILE, source: JSON.stringify({ commit: appCommitFull, bundle: Number(otaBundle), ...readAppVersions(__dirname) }) + "\n" });
      },
    } satisfies Plugin,
    // IOS-02: pdf.js's worker is copied as is (`?url`), past the build target, and holds one static block.
    {
      name: "pdf-worker-ios15",
      apply: "build",
      enforce: "pre",
      load(id) {
        if (!id.endsWith(`${PDF_WORKER_ID}?url`)) return null;
        const source = pdfWorkerForIos15(readFileSync(id.slice(0, -"?url".length), "utf8"));
        return `export default "__VITE_ASSET__${this.emitFile({ type: "asset", name: "pdf.worker.min.mjs", source })}__"`;
      },
    } satisfies Plugin,
    isCapacitorBuild && {
      name: "ios-guide-photos-from-site",
      enforce: "pre",
      transform(code, id) {
        if (!APP_GUIDE_PHOTO_MODULE_RE.test(id.split("?")[0])) return null;
        const out = absoluteGuidePhotos(code);
        return out === code ? null : { code: out, map: null };
      },
    } satisfies Plugin,
    !isCapacitorBuild && {
      name: "html-strip-meta-csp",
      apply: "build",
      enforce: "post",
      transformIndexHtml(html: string) {
        return html.replace(
          /\s*<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>\s*/gi,
          "\n",
        );
      },
    } satisfies Plugin,
    // Avoid the main app stylesheet blocking first paint. Vite emits the entry
    // CSS as a synchronous <link rel="stylesheet">, which Lighthouse flagged as
    // a ~150ms render-blocking request on the critical path. We rewrite that
    // tag to the standard async-CSS pattern (media="print" + onload swap) and
    // add a <noscript> fallback so non-JS clients still get styled output.
    // This is build-time only and does not change any styles or load order
    // beyond moving the stylesheet off the render-blocking critical path.
    //
    // CSP (Q13): the swap used to be an inline `onload="this.media='all'"`
    // HANDLER. script-src no longer allows 'unsafe-inline', and inline handlers
    // cannot be hash-allowed without 'unsafe-hashes' (Safari < 15.4 ignores
    // that keyword, which would leave the whole app unstyled there). So the
    // swap is a tiny inline <script> whose sha256 is listed in vercel.json and
    // index.html's meta CSP. Change ASYNC_CSS_SWAP by one byte and
    // scripts/check-csp-inline-scripts.mjs fails the build with the new hash.
    {
      name: "html-async-entry-css",
      apply: "build",
      enforce: "post",
      transformIndexHtml(html: string) {
        const ASYNC_CSS_SWAP =
          '(function(){var l=document.querySelectorAll("link[data-async-css]");for(var i=0;i<l.length;i++){(function(k){var on=function(){k.media="all"};if(k.sheet)on();else k.addEventListener("load",on)})(l[i])}})();';
        let swapped = false;
        const out = html.replace(
          /<link rel="stylesheet"[^>]*?href="(\/assets\/[^"]+\.css)"[^>]*>/g,
          (_match: string, href: string) => {
            swapped = true;
            return (
              `<link rel="preload" as="style" href="${href}">` +
              `<link rel="stylesheet" href="${href}" media="print" data-async-css>` +
              `<noscript><link rel="stylesheet" href="${href}"></noscript>`
            );
          },
        );
        // One swap script after the last async link (it must run after the
        // links exist). No links, no script — an unused hash is harmless.
        if (!swapped) return out;
        const at = out.lastIndexOf("</noscript>") + "</noscript>".length;
        return out.slice(0, at) + `<script>${ASYNC_CSS_SWAP}</script>` + out.slice(at);
      },
    } satisfies Plugin,
    // Dev server only: index.html's meta CSP lists sha256 hashes and no
    // 'unsafe-inline', but @vitejs/plugin-react-swc injects an inline module
    // preamble (React Refresh) in dev that no hash covers. Relax the meta for
    // `vite serve` ONLY. Builds never pass through here (apply: "serve"), and
    // scripts/check-csp-inline-scripts.mjs verifies the built policy.
    {
      name: "html-dev-relax-meta-csp",
      apply: "serve",
      transformIndexHtml(html: string) {
        return html.replace(
          /(<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=")([^"]*)(")/i,
          (_m: string, a: string, policy: string, z: string) =>
            a +
            policy
              .replace(/\s'sha256-[A-Za-z0-9+/=]+'/g, "")
              .replace(/script-src 'self'/, "script-src 'self' 'unsafe-inline'") +
            z,
        );
      },
    } satisfies Plugin,
    // Hero LCP preload plugin removed 2026-05-04: HeroSection no longer
    // renders an <img> for hero-porch-garden-*.webp — those assets were
    // retired with the editorial brand polish. The plugin scanned the
    // bundle for filenames that no longer exist and silently no-op'd.
    // If hero imagery returns, restore from git history at this commit's
    // parent and update the regex to match the new asset name.
    // Service worker only ships in production. In dev it caused stale chunks
    // to be served across HMR reloads — code edits "didn't appear" because a
    // pre-cached bundle answered the request before Vite's transform pipeline
    // even ran. Disabling in dev removes that whole class of bug.
    mode === "production" && !isCapacitorBuild && VitePWA({
      registerType: "autoUpdate",
      // No injected /registerSW.js: src/main.tsx registers /sw.js itself, on
      // load, and CATCHES a refused registration. The plugin's script did not:
      // `navigator.serviceWorker.register('/sw.js')` with no catch, so every
      // refusal (a crawler that stubs register() to reject, a proxy's 403, an
      // Opera policy) was an unhandled rejection: 29 "Rejected" + 6 "Failed to
      // register a ServiceWorker" error_logs rows on /sponsor in the 8 days to
      // 2026-11-14 (stack: registerSW.js:1:98). One fewer request too.
      injectRegister: false,
      includeAssets: ["favicon.ico", "robots.txt", "apple-touch-icon.png"],
      workbox: {
        // Web push (owner approved 2026-10-29): the push and notificationclick
        // handlers live in public/sw-push-handlers.js and are loaded INTO this
        // one Workbox worker. A second worker (the old /sw-push.js) at the same
        // "/" scope replaced this one and was replaced by it in turn, so only
        // one of offline support and push ever worked at a time.
        importScripts: ["/sw-push-handlers.js"],
        // navigateFallback DISABLED (empty string is falsy, so workbox-build
        // emits no NavigationRoute).
        //
        // Why: vite-plugin-pwa defaults this to "index.html", which registers
        //   registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html")))
        // BEFORE the runtimeCaching rules below. Workbox matches routes in
        // registration order and first match wins, and a NavigationRoute
        // matches EVERY navigation — so the NetworkFirst navigation rule below,
        // and its precacheFallback to offline.html, were unreachable dead code.
        // Verified against a built dist/sw.js on 2026-08-10: an offline
        // navigation produced the browser's own error page, never offline.html.
        //
        // With it off, navigations fall through to the explicit rule below:
        //   online            -> network first, so a deploy lands next reload
        //   offline, cached   -> html-pages hit, real app shell + in-app offline UI
        //   offline, no cache -> precacheFallback serves offline.html
        // which is the intended three-tier behaviour.
        //
        // SPA deep links while ONLINE do not depend on this: the host rewrites
        // unknown paths to index.html (vercel.json), and vite preview does the
        // same locally. This only governs what the service worker does.
        navigateFallback: "",
        navigateFallbackDenylist: [/^\/~oauth/],
        // PRECACHE = critical-path first-paint files ONLY. Everything else
        // (route chunks, dialog chunks, vendor chunks not in the entry's
        // static graph, all src/assets/ imagery, social/marketing PNGs in
        // public/) falls through to the runtimeCaching rules below and is
        // cached on first use with StaleWhileRevalidate.
        //
        // Why: the previous globPatterns (`**/*.{js,css,…}` with a few
        // ignores) precached 231 entries / 5260 KiB on every first visit —
        // before the SW was even useful — and downloaded all 800+ KB
        // social-media images, every lazy route chunk, every dialog chunk
        // etc. up front. Trimmed precache is now <1 MB; the boot files the
        // browser is already fetching to render landing are the only ones
        // covered, and the SW just keeps them warm for repeat visits.
        //
        // Deliberately exclude `html` from precache. When index.html was
        // precached, a stale SW kept serving the old HTML (which references
        // old hashed bundle URLs) for hours after a deploy — users had to
        // manually unregister the SW to see updates. The navigation handler
        // below now NetworkFirst's HTML so deploys take effect on next reload.
        globPatterns: [
          // Entry chunks: the <script src=…> and the entry stylesheet the
          // index.html ships. Both are fetched on every cold load.
          "assets/index-*.js",
          "assets/index-*.css",
          // React + React DOM + scheduler + jsx-runtime — statically
          // imported by the entry chunk, so the browser fetches this on
          // every cold load regardless. Keeping it in the precache lets
          // repeat visits boot fully offline.
          "assets/react-vendor-*.js",
          // Favicon + PWA icon set referenced from index.html / the web
          // manifest. Tiny (<50 KB total), needed for tab + install UI.
          "favicon.ico",
          "favicon-16.png",
          "favicon-32.png",
          "apple-touch-icon.png",
          "pwa-192x192-v2.png",
          "pwa-512x512-v2.png",
          // The offline fallback page. This is the ONE html file that must be
          // precached — the `html` exclusion above exists so a stale SW can't
          // serve outdated index.html, which does not apply here: offline.html
          // references no hashed bundles and is entirely self-contained.
          //
          // Without this it was dead weight: nothing referenced offline.html
          // anywhere in the build or the SW, so it shipped and was never
          // served. An offline navigation that missed the html-pages cache
          // (first visit offline, or an evicted entry) fell through to the
          // browser's own error page.
          "offline.html",
        ],
        // Drop sourcemaps (never fetched by the browser) and the unrelated
        // `assets/index.es-*.js` vendor chunk (jspdf etc.) that happens to
        // share the `index` prefix — it's not part of the entry graph.
        globIgnores: ["**/*.map", "assets/index.es-*.js"],
        // 1 MiB ceiling on per-file precache. The trimmed boot set is well
        // under this (~23 KB entry JS, ~150 KB entry CSS, ~132 KB
        // react-vendor, ~45 KB total icons). If a future bundle balloons
        // past 1 MiB it fails loudly at build time rather than silently
        // re-shipping multi-MB precache.
        maximumFileSizeToCacheInBytes: 1024 * 1024,
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          // Always try network first for HTML page navigations so a new deploy
          // is picked up on the next reload. Falls back to cache only when the
          // network is slow/offline (3s timeout).
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkFirst",
            options: {
              cacheName: "html-pages",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
              // SEQ-01: the key is the page's path alone. By default it is the whole address, so a reset, claim or
              // unsubscribe token (or, for the two links that keep theirs in the path, that path) sat on the device for
              // a day. Workbox writes this function into sw.js as text: it may use nothing from outside itself.
              plugins: [
                {
                  cacheKeyWillBeUsed: async ({ request }: { request: Request }) => {
                    const url = new URL(request.url);
                    return url.origin + url.pathname.replace(/^(\/(?:rentals\/invite|gift-guides\/secret-santa))\/.*/, "$1/link");
                  },
                },
              ],
              // Last resort when BOTH the network and the html-pages cache
              // miss — a first visit while offline, or an evicted entry.
              // Previously that fell through to the browser's own error page,
              // because nothing in the build ever referenced offline.html.
              //
              // Ordering note: this only fires after the cache lookup fails,
              // so a returning user still gets the real app shell offline and
              // the app's own in-app offline handling. This page is the floor,
              // not the default.
              precacheFallback: { fallbackURL: "offline.html" },
            },
          },
          // NO rule for https://*.supabase.co/* (Q1174). It used to be
          // NetworkFirst into `api-cache` (50 entries, 300 s), which wrote the
          // signed-in user's rows (profile, applications, messages) to Cache
          // Storage on every load, proxied every read through the worker, and
          // survived sign-out, so a shared device could show the previous
          // account's data offline. A request no rule matches goes straight to
          // the network and is never stored. Do not add a cross-origin or API
          // rule back: src/test/swRuntimeCachingNeverStoresApi.test.ts pins the
          // exact rule list. Devices that already hold `api-cache` get it
          // deleted by src/lib/apiCachePurge.ts (at load and at sign-out).
          // Hashed/fingerprinted build assets not in the precache (route
          // chunks like Dashboard / Profile / PostJob, dialog chunks, vendor
          // chunks like motion / posthog / sentry / charts, all
          // `src/assets/` imagery emitted under `/assets/`, etc.). Fetched
          // on demand on first use, cached SWR so repeat visits are fast
          // while updates still propagate in the background.
          //
          // SWR is safe here because filenames are content-hashed: a new
          // deploy produces new URLs (no stale-version risk for a given
          // URL), and the revalidate step just keeps the cache pruned. The
          // expiration cap (50 entries / 30 days) bounds total disk usage
          // — older entries are evicted LRU when the cap is hit.
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/assets\/.*-[A-Za-z0-9_-]{8,}\.(js|css|webp|png|jpg|jpeg|svg|woff2?)$/.test(url.pathname),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "static-assets",
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          // Static images at the site root not covered above (splash icon,
          // OG/social images, marketing PNGs like helpr-wordmark, the
          // BR-021: the 1024 iOS icons live in branding/, not here,
          // etc.). Same SWR + 50/30d caps.
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\.(png|webp|jpg|jpeg|svg|ico)$/.test(url.pathname),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "static-images",
              expiration: { maxEntries: 50, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        id: "/?source=helpr-pwa",
        name: "Louisiana Helpr",
        short_name: "Helpr",
        description: "Hire help, find work, or buy and sell with neighbors across Louisiana.",
        // MUST match public/manifest.webmanifest and the five other places
        // index.html:14-24 enumerates. VitePWA emits manifest.webmanifest as a
        // build asset, so in the production build THIS object wins over the
        // static file — and it was still the old teal while every other surface
        // had moved to the parchment ground. index.html's own comment records
        // "the manifest was teal" as a fixed bug; the fix landed in public/ and
        // never reached the generator that overwrites it.
        theme_color: "#FFFFFF",
        background_color: "#FFFFFF",
        display: "standalone",
        orientation: "portrait",
        scope: "/",
        start_url: "/?source=pwa",
        icons: [
          { src: "/pwa-192x192-v2.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512x512-v2.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-512x512-v2.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(import.meta.dirname, "./src") },
      { find: /^react$/, replacement: reactEntry },
      { find: /^react-dom$/, replacement: reactDomEntry },
      { find: /^react-dom\/client$/, replacement: reactDomClientEntry },
      { find: /^react\/jsx-runtime$/, replacement: reactJsxRuntimeEntry },
      { find: /^react\/jsx-dev-runtime$/, replacement: reactJsxDevRuntimeEntry },
      // B56 speed: in the build, "sonner" is src/lib/sonnerFacade.ts (a queueing `toast`), so Sonner's Toaster UI
      // leaves the boot path; "sonner-real" is the package, loaded on the first toast or once the page settles.
      ...(command === "build" ? [{ find: /^sonner$/, replacement: path.resolve(import.meta.dirname, "./src/lib/sonnerFacade.ts") }] : []),
      // B86 speed: react-router 7 ships its production build (no dev warnings, no invariant messages) in
      // dist/production but its package exports only point at dist/development, so the build used the dev copy
      // (13.7 KB gz of app-shared on every boot). Build only; dev and tests keep the dev copy's warnings.
      ...(command === "build"
        ? [
            { find: /^react-router$/, replacement: path.resolve(import.meta.dirname, "./node_modules/react-router/dist/production/index.mjs") },
            { find: /^react-router\/dom$/, replacement: path.resolve(import.meta.dirname, "./node_modules/react-router/dist/production/dom-export.mjs") },
          ]
        : []),
      { find: /^sonner-real$/, replacement: path.resolve(import.meta.dirname, "./node_modules/sonner/dist/index.mjs") },
      // B75 speed: in the build, supabase-js's realtime and storage clients are stand-ins that load the packages on
      // first use (src/integrations/supabase/lazyRealtime.ts, lazyStorage.ts), so realtime-js, phoenix and
      // storage-js leave the boot path. "supabase-*-real" are the packages themselves.
      ...(command === "build"
        ? [
            { find: /^@supabase\/realtime-js$/, replacement: path.resolve(import.meta.dirname, "./src/integrations/supabase/lazyRealtime.ts") },
            { find: /^@supabase\/storage-js$/, replacement: path.resolve(import.meta.dirname, "./src/integrations/supabase/lazyStorage.ts") },
          ]
        : []),
      { find: /^supabase-realtime-real$/, replacement: path.resolve(import.meta.dirname, "./node_modules/@supabase/realtime-js/dist/module/index.js") },
      { find: /^supabase-storage-real$/, replacement: path.resolve(import.meta.dirname, "./node_modules/@supabase/storage-js/dist/index.mjs") },
    ],
    dedupe: ["react", "react-dom", "react/jsx-runtime"],
  },
  // Force Vite to pre-bundle React into a single dep graph. Without this,
  // @sentry/react and Radix can end up in separate optimized chunks with
  // their own React copy, which makes hooks like useRef return null at
  // runtime (TooltipProvider crash).
  // NOTE: Do NOT include @radix-ui/react-tooltip here — it's lazy-loaded in
  // App.tsx so it stays out of the critical entry chunk. Including it forces
  // it back into the main bundle.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
    exclude: ["@capacitor-community/in-app-review"],
  },
  build: {
    // IOS-02 (audit 2026-12-25): "es2022" alone kept class static blocks, which Safari and iOS read only from 16.4. One
    // in a shared Radix chunk was a syntax error on iOS 15.0-16.3, and Post a job, Messages, Sell, Support, Legal and
    // member profiles never opened there, while the App Store lets iOS 15.0 install the app.
    //   app      ios15: also rewrites class fields and private methods, which iOS 15 reads but runs wrongly in places
    //            (a WebKit bug fixed in 16). The files are on the phone, so the extra helpers cost no download.
    //   website  safari16: rewrites the static blocks only; the helpers would add over 1 KB gz to every page's boot.
    // scripts/check-bundle-ios15.mjs reads the built files and fails `npm run build` on anything iOS 15 cannot parse.
    target: isCapacitorBuild ? ["es2022", "ios15"] : ["es2022", "safari16"],
    cssCodeSplit: true,
    // Vite default emits <link rel="modulepreload"> for the entry AND walks
    // dynamic-import graphs to preload their dependencies too. That meant
    // chunks like `charts` (recharts, only used in /admin) and `posthog`
    // were being preloaded on the landing page even though no landing
    // component touches them — Lighthouse flagged 200KB+ of "unused JS"
    // on first paint.
    //
    // Setting `resolveDependencies` to an empty array keeps modulepreload
    // for the entry's static graph but stops the recursive walk into
    // dynamic-import branches. Lazy chunks still load on demand when the
    // user navigates — they just aren't preloaded ahead of time.
    //
    // CORRECTED 2026-09-23 (Q178). `() => []` also emptied the list for
    // DYNAMIC imports, not just index.html, so every lazy chunk walked its
    // static graph one network round per level: the landing's own chunk was
    // 20 JS rounds deep and requested last, at ~3.9 s on a slow phone. For a
    // dynamic import the list is exactly that chunk's static closure — code
    // the import will fetch anyway — so handing it over costs no unused bytes
    // and only makes the fetches parallel. index.html's list is the entry's
    // own static graph, which is now just the ~1 KB preload helper (the entry,
    // src/entry.ts, reaches the app only through dynamic imports), so the
    // 77-preload FCP regression above cannot come back through it;
    // scripts/perf/critical-path.mjs fails if the entry's static graph grows.
    // The page chunk the entry starts early (src/boot/routePreload.ts) gets
    // its list too; routePreload marks those links so index.html's boot
    // watchdog does not mistake a stale PAGE chunk for a stale HTML page.
    // Measured: withholding the list instead (a plain import()) cost the
    // landing +232 ms (2662 -> 2894 ms), its page-only deps walking 4 rounds.
    modulePreload: {
      // The entry's route lists skip main's closure (trimEntryRouteDeps above); every other list skips what is already
      // loaded when its import can run: the host's static closure and main's (trimLoadedDeps, home trim 12-01).
      // Q2705 (11-09): index.html's own list adds main's static closure, so the boot graph downloads in the entry's
      // round instead of one round trip after it (entryBootPreloads; main's closure only, never a lazy page's).
      resolveDependencies: (filename, deps, { hostId, hostType }) =>
        hostType === "html" ? entryBootPreloads(builtBundle, filename, deps) :
        hostType === "js" ? trimLoadedDeps(builtBundle, hostId, filename, trimEntryRouteDeps(builtBundle, hostId, filename, deps)) : deps,
    },
    // "hidden" = .map files are still emitted (so Sentry / DevTools can
    // symbolicate uploaded stacks) but no `//# sourceMappingURL=` comment
    // is appended to the JS. Browsers therefore never fetch / parse the
    // maps on the landing page — Lighthouse was attributing extra
    // main-thread work to the source-map fetch + parse step.
    sourcemap: "hidden",
    // oxc is Vite 8's built-in minifier — 10–20× faster than Terser with
    // comparable output size. Terser with passes:3 was the dominant build
    // bottleneck (≈46 of 60 s).
    //
    // CORRECTED 2026-09-02 (lh-observability audit, OBS-004): oxc does NOT
    // strip console.* calls — no drop_console/pure_funcs equivalent is
    // configured here, and console.error/console.warn calls are verifiably
    // present throughout dist/ (e.g. AdminUsers-*.js). Production stays free
    // of verbose console.log/debug/info noise for a different, real reason:
    // every first-party call site is gated behind `DEBUG_AUTH =
    // import.meta.env.DEV` (useAuthReady.ts, ProtectedRoute.tsx,
    // useCurrentUser.ts, jobsConstants.ts), which Vite's dead-code
    // elimination removes at build time. That is developer discipline, not
    // minifier config — any future unguarded console.log ships straight to
    // production with nothing here to catch it.
    minify: "oxc",
    rollupOptions: {
      // Native-only Capacitor plugins that aren't installed in the web build.
      // They're loaded via dynamic import() and silently no-op on web.
      // NOTE: do NOT add browser/runtime deps here. `react-is` was wrongly
      // listed and shipped as an unresolvable bare `import "react-is"` in the
      // output, crashing every chunk that pulls recharts (Profile charts,
      // post-job price stats) with "Failed to resolve module specifier".
      external: ["@capacitor-community/in-app-review"],
      output: {
        // B85 11-01: the entriesAware icon groups are named after every chunk that shares them
        // ("icons~Login~Signup~DashboardGuest~...~rk4z2qol", ~100 characters), and each name is written into the entry's
        // preload list and into every importer. A short name changes no chunk, only those strings.
        // L33 train 11-02: "icons-rest" (the leftover icons, below) is written the same short way: its name in the
        // entry's preload list put the entry 6 B gz over its band (5382 vs 5376); as "icons-<hash>" it shares the
        // other icon chunks' prefix. Only the file name changes.
        // The pdf.js worker (src/components/documents/PdfPages.tsx, `pdf.worker.min.mjs?url`) is emitted as an ASSET and
        // would keep its .mjs extension. The iOS app serves its files through Capacitor's WebViewAssetHandler, whose
        // MIME table knows "js" but not "mjs" (it falls back to UTType, then application/octet-stream), and a module
        // worker with a non-JavaScript MIME type is refused, so a PDF would never draw in the app. Every other asset
        // keeps its own name.
        assetFileNames: (asset) => (/\.mjs$/.test(asset.names?.[0] ?? "") ? "assets/[name]-[hash].js" : "assets/[name]-[hash][extname]"),
        chunkFileNames: (chunk) => (chunk.name.startsWith("icons~") || chunk.name === "icons-rest" || chunk.name === "icons-item" || chunk.name === "icons-selling" || chunk.name === "icons-buying" || chunk.name === "icons-guides" || chunk.name === "icons-profile" ?"assets/icons-[hash].js" : "assets/[name]-[hash].js"),
        // ── Chunk graph shape ────────────────────────────────────────────
        // Expressed as rolldown's `codeSplitting` rather than `manualChunks`
        // because the two are MUTUALLY EXCLUSIVE — rolldown logs
        // "`manualChunks` option is ignored because the `codeSplitting`
        // option is specified" and drops it — and only `codeSplitting`
        // carries the `minSize` floor this build needs.
        //
        // WHY THE FLOOR. `manualChunks` only ever named vendor chunks; every
        // first-party module shared by two or more route chunks was left to
        // rolldown's automatic common-chunk extraction, which emits ONE FILE
        // PER SHARE GROUP with no size floor at all. Measured on the 2026-09-07
        // build: 400 JS files in dist/assets, and a cold authed load of
        // /posts fetched 214 of them. The bytes were never the problem
        // (105 KB over the wire for that route) — the problem is that the
        // browser walks that graph one round-trip per level, so on Slow-4G the
        // last JS request did not even START until 4.26 s.
        //
        // `minSize` merges any chunk below the threshold back into its
        // importers. Duplicating a few KB into two route chunks is strictly
        // cheaper than a 150 ms round trip to fetch it once.
        //
        // Do NOT "fix" this with modulepreload instead — that was measured on
        // 2026-09-03 and is worse: injecting the 77 static-closure files as
        // <link rel="modulepreload"> moved FCP 0.70s → 3.22s and LCP
        // 1.14s → 5.29s, because 77 highest-priority preloads saturate the
        // pipe and starve first paint. Fewer files, not earlier files.
        codeSplitting: {
          // Chunks smaller than this are merged into their importers rather
          // than emitted as their own request. The named groups below are all
          // far larger than this, so the floor only ever collapses the
          // automatic first-party common chunks.
          minSize: 30_000,
          groups: [
            {
              // Vendor buckets. Highest priority so a node_modules module can
              // never be captured by the first-party groups below.
              priority: 100,
              // Bundle all lucide icons into a single chunk so we don't ship 40+
              // tiny per-icon files (HTTP overhead > byte savings).
              name(id) {
                if (!id.includes("node_modules")) return;
                // CRITICAL: Keep React, React DOM, scheduler and the JSX runtime
                // together in ONE chunk. Splitting react-dom away from react (or
                // letting Radix end up in a separate chunk that loads first)
                // causes "Cannot read properties of null (reading 'useRef')"
                // because React's internal dispatcher isn't initialized yet when
                // a hook in another chunk runs.
                if (
                  id.includes("/node_modules/react/") ||
                  id.includes("/node_modules/react-dom/") ||
                  id.includes("/node_modules/scheduler/")
                ) {
                  return "react-vendor";
                }
                // B68 11-01: only lucide's runtime (Icon, createLucideIcon, context) is pinned here; the icon
                // modules go to the "icons" group below.
                if (id.includes("lucide-react")) return id.includes("/icons/") ? undefined : "lucide";
                // NOTE: Do NOT manually chunk recharts/d3 OR framer-motion. The
                // same Rolldown behaviour that hoisted clsx into "charts" also
                // hoisted react/jsx-runtime (a CJS interop virtual module) into
                // the "motion" named chunk, which caused the entry to statically
                // import 45 kB gzip of framer-motion on every page even though
                // every importer (PageTransition, ScrollToTop, MobileNav,
                // DesktopSidebarNav) is already React.lazy'd. Letting
                // framer-motion ride with those lazy-loaded consumers keeps it
                // off the critical path entirely — same fix as recharts.
                if (id.includes("@stripe") || id.includes("stripe-js")) return "stripe";
                // B75 11-01: realtime-js, phoenix and storage-js load on first use (lazyRealtime.ts, lazyStorage.ts), in
                // their own chunk; pinned in "supabase" they would ride on every page's boot again.
                // Home boot JS (owner 11-20): realtime and storage are two chunks, not one. Signed-in chrome opens a realtime
                // channel while /home's first screen is still drawing, and in one chunk that pulled storage-js (+ its
                // iceberg-js) down with it (~8 KB on the wire) though no first screen touches a file.
                if (/@supabase[\\/](realtime-js|phoenix)[\\/]/.test(id)) return "supabase-realtime";
                if (/@supabase[\\/]storage-js[\\/]|[\\/]iceberg-js[\\/]/.test(id)) return "supabase-storage";
                if (id.includes("@supabase")) return "supabase";
                // react-day-picker is only imported by <Calendar> which is always
                // React.lazy'd — keep it off the critical path by not pinning it to
                // the eagerly-loaded "dates" chunk.
                if (id.includes("date-fns")) return "dates";
                // B68 11-01: only react-query rides in "tanstack" (boot needs it). The virtualizer (@tanstack/
                // react-virtual + virtual-core, ~7 KB gz) was captured too, so every first screen downloaded it
                // though only long lists (VirtualList, VirtualizedJobList) use it; it now rides with them.
                if (id.includes("@tanstack")) return /@tanstack[\\/](react-)?virtual/.test(id) ? undefined : "tanstack";
                if (id.includes("react-hook-form") || id.includes("zod") || id.includes("@hookform")) return "forms";
                // Split Sentry and PostHog out of the main bundle. They're only
                // imported from src/lib/sentry.ts and src/lib/posthog.ts, which are
                // dynamically imported AFTER first paint via requestIdleCallback in
                // main.tsx. Splitting them shaves ~70KB off the LCP-blocking main
                // chunk on the landing page.
                //
                // Session Replay (@sentry-internal/replay, replay-canvas) and the
                // Feedback widget are dynamic-imported separately from sentry.ts —
                // give them their own chunk so they don't fetch alongside the core
                // SDK on the deferred Sentry chunk. Without this rule the rule
                // below would catch them and lump them back into "sentry",
                // re-bloating the chunk that runs on first idle tick.
                if (
                  id.includes("@sentry-internal/replay") ||
                  id.includes("@sentry-internal/feedback")
                ) {
                  return "sentry-replay";
                }
                if (id.includes("@sentry") || id.includes("sentry-internal")) return "sentry";
                if (id.includes("posthog-js")) return "posthog";
              },
            },
            // B68 11-01: lucide's icon modules, grouped by the set of chunks that import them (entriesAware),
            // with sets under 40 KB merged into their nearest neighbour. One "lucide" chunk holding all 280 icons put
            // every icon the app draws on every first screen (26 KB gz of the 258 KB boot); one chunk per icon set
            // without the merge made ~120 tiny files. Measured with the virtualizer cut: boot 251 -> 236 KB gz for
            // +1 file (a 20 KB merge gave 230, but grew the entry's preload lists to 5.4 KB gz).
            // B79 11-01: the icons Home's page draws (bootReach.mjs homeIconFiles, ~34) get their own chunk. In the
            // merged icons groups they sat in one 166-icon chunk (~16 KB gz) that Home's first round downloaded whole.
            // Other screens that draw them fetch this chunk beside their own icons, in the same round.
            // B51 11-03: the icons main.tsx's own graph draws, with lucide's runtime (its dependencies, taken in here).
            // The merged "icons" groups below decided the boot chunk by import-set sizes, so an unrelated change to
            // which chunk imports one icon (Home's derivations going lazy) merged a 100-icon category set into the
            // chunk every page boots with (+5 KB gz on every route). Pinned here, the boot icons are what boot draws.
            // Q178 12-03: the one chunk for everything boot draws that lazy screens import too: the boot icons and
            // lucide's runtime (named, no longer taken in as dependencies), boot's own shared components (Button,
            // ChunkRecoveringState, InlineTextButton, BarkPillButton, RouteSuspenseFallback, desktopTitleSlot,
            // homeShell...), Button's three packages (Radix Slot, compose-refs, class-variance-authority) and the
            // toast facade (B56; the toast-facade chunk until today). Each of those was its own file on the boot path,
            // though all of them are on every page's boot anyway, so the split only added requests and per-file
            // overhead: 10 boot files 6.5 KB gz became one 5.8 KB file; /posts, /home and the KPI trend lines had gone
            // over budget on boot growth. The modules alone, and only boot's (a component no boot module imports never
            // rides here). The name stays icons-boot: the pin above every other icon group still holds.
            {
              name: "icons-boot",
              test: (id: string) => bootDrawn(id) || (/lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && bootIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, ""))),
              priority: 92,
              minShareCount: 2,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone */,
            },
            // The ones a guest page draws too (the job categories on /browse), apart, so it does not fetch all of Home's.
            {
              name: "icons-home-guest",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && homeGuestIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 91.5,
              minSize: 0,
              includeDependenciesRecursively: false // as icons-home
            },
            {
              name: "icons-home",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && homeIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 91,
              minSize: 0,
              includeDependenciesRecursively: false // lucide's runtime stays put: taken in here, every icon chunk imported this one onto boot
            },
            // L70 11-04: the icons the Declutter item page draws (bootReach.mjs itemIconFiles). With the admin
            // Subscriptions screen deleted, the merge below put 46 admin and Money icons into a chunk the item page
            // loads (item route 460 -> 465 KB gz, budget 441 +5%). Pinned, the item page fetches only what it draws.
            // Q2707/Q2708 (Builder 3, 11-05): the icons the guest first screens draw (bootReach.mjs guestIconFiles), pinned
            // so the entriesAware merge below cannot regroup them when another page's imports change.
            {
              name: "icons-guest",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && guestIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.6,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The icons only the landing draws (How it works steps): /login and /signup do not fetch them.
            {
              name: "icons-landing",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && landingIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.6,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The guest icons the Declutter first screen also draws: their own pin, so /declutter fetches ~30 icons it
            // draws instead of all 73 guest icons (bootReach.mjs guestIconSplit).
            {
              name: "icons-guest-shared",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && guestSharedIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.6,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The rest of the Declutter first screen's icons (bootReach.mjs guestIconSplit), so /declutter fetches the
            // icons it draws, not two merged 77-icon chunks.
            {
              name: "icons-declutter",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && declutterIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.55,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Lander 11-08: the icons the Declutter Selling tab draws (bootReach.mjs sellingIconFiles), pinned so the
            // entriesAware merge below cannot put them in chunks of icons the tab does not draw (selling 553 -> 563 KB gz).
            {
              name: "icons-selling",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && sellingIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.52,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q178 (11-20): the icons the Buying tab draws (bootReach.mjs buyingIconFiles), now that Buying is its own
            // module: unpinned, the merge put them in two chunks of other screens' icons on Buying's first screen.
            {
              name: "icons-buying",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && buyingIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.51,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "icons-item",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && itemIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.5,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Lander 11-22 (train 1122b): the icons a gift guide page draws (bootReach.mjs guidesIconFiles), pinned so the
            // entriesAware merge cannot hand /gift-guides/:slug a chunk of other screens' icons (4.8 -> 7.3 KB gz unpinned).
            {
              name: "icons-guides",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && guidesIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.45,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The same regroup split the icon chunk /profile shared with the guides: Profile's first-screen icons
            // (bootReach.mjs profileIconFiles), pinned, instead of two merged chunks for Pencil and RotateCw (+7 KB gz).
            {
              name: "icons-profile",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && profileIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.44,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q2705 follow-up (lead 11-14): Admin's own icons (bootReach.mjs adminIconFiles), pinned so a change to the
            // entry's imports elsewhere cannot regroup the merged chunks below onto /admin's critical path.
            {
              name: "icons-admin",
              test: (id: string) => /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/.test(id) && adminIcons.has(id.split("?")[0].replace(/^.*[\\/]/, "").replace(/\.mjs$/, "")),
              priority: 90.4,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "icons",
              test: /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/,
              priority: 90,
              entriesAware: true,
              entriesAwareMergeThreshold: 40_000,
            },
            // B85 11-01 (train 13): the icons the entriesAware split above leaves on their own (car, flame, map, x, ...)
            // were emitted one file per icon, and every route's preload list in the entry named each (entry 5.3 -> 5.7
            // KB gz). This catches those leftovers in one chunk.
            {
              name: "icons-rest",
              test: /lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/,
              priority: 89,
              minSize: 0,
            },
            // The app build's syntax helpers (build.target ios15): left to themselves they joined the Sentry and zod
            // chunks, and react-query, which every screen boots with, then loaded both (174 KB gz) before first paint.
            ...(isCapacitorBuild ? [{ name: "syntax-helpers", test: /@oxc-project[+\\/]runtime/, priority: 120, minSize: 0 }] : []),
            // Vite's dynamic-import preload helper (Q178). Every chunk that
            // lazy-loads imports it, so rolldown parked it inside app-shared —
            // and the entry (src/entry.ts), which exists to be tiny, then
            // statically pulled all 138 KB of app-shared plus Supabase just to
            // call it. Its own ~1 KB chunk keeps the entry to itself.
            {
              name: "preload-helper",
              // Q2705/Q2706 slice 4 (Builder 3, 11-04): src/lib/loadModule.ts rides here too (no imports, ~0.4 KB gz). The
              // supabase-js stand-ins (lazyRealtime.ts, lazyStorage.ts) import it, so the "supabase" bucket's recursive capture
              // took it and every boot module that lazy-loads anything statically imported the 30 KB gz supabase chunk for it.
              // Its own chunk cost every route ~0.4 KB gz more than this.
              test: (id: string) => /vite\/preload-helper/.test(id) || /src[\\/]lib[\\/]loadModule\.ts$/.test(id),
              // Above the vendor buckets (100), B75 11-01: supabase-js imports lazyRealtime/lazyStorage in the build, and
              // the "supabase" bucket's recursive capture took the helper they use with them, so the entry statically
              // imported the 45 KB supabase chunk and every other boot chunk started one round later (+0.7 s).
              priority: 110,
              minSize: 0,
            },
            // ── First-party shared code ───────────────────────────────────
            // Without this group, every src/ module imported by two or more
            // chunks became its OWN chunk. Measured on /posts: an
            // 18-level-deep serial waterfall, with waves of ONE file
            // (queryKeys, clsx, useIsWebDesktop, supabaseResult) each costing
            // a full round trip. `minShareCount: 2` captures exactly those
            // shared modules — a module used by a single chunk still rides
            // inside it and is not pulled forward.
            //
            // MEASURED TRADE (Slow-4G 1.6Mbps/150ms + 4x CPU, 390x844, median
            // of 3, against the built bundle served by `vite preview`):
            //   /posts   content 4543 -> 4169 ms, JS reqs 214 -> 113,
            //               transfer 105 -> 79 KB, LCP 1244 -> 1376 ms
            //   /home  content 5025 -> 4615 ms, JS reqs 217 -> 116,
            //               transfer 112 -> 86 KB, LCP 1300 -> 1312 ms
            // The LCP cost is the skeleton painting ~130 ms later because the
            // first wave now carries one 339 KB chunk; the real content lands
            // ~400 ms sooner, which is the number the user feels.
            //
            // DO NOT also add a `src/components/ui` group — measured, and it
            // is worse: it sweeps admin/dialog-only primitives into a second
            // 287 KB eager chunk and pushes LCP to 1592 ms for only 40 more
            // requests saved. Nor `entriesAware: true` on this group: it
            // splits per reachable-entry set and restores the original
            // 17-wave waterfall (215 requests), i.e. it undoes the fix.
            // zodConfig is shared by schemas + validateResult, so app-shared
            // captured it, and its static `import { config } from "zod"` then
            // put the whole forms chunk on every signed-in page's boot path
            // (PD-020). Riding with zod keeps it lazy with its only importers.
            {
              name: "forms",
              test: /[\\/]src[\\/]lib[\\/]zodConfig\.ts$/,
              priority: 20,
              minSize: 0,
            },
            // The PDF documents (Home History, Work Record) and the 32 KB
            // base64 crest they embed (helprMarkPng.ts). pdfDocument is shared
            // by the two profile tabs, so app-shared captured it — and with it
            // the crest, the single largest first-party module in that chunk —
            // onto the boot path of EVERY page, though only a PDF export reads
            // it (Q1158, 2026-10-03). Same shape as `forms` above: riding with
            // its only importers keeps it off every first screen.
            // scripts/check-deferred-vendors.mjs fails if a `pdf-documents-*`
            // chunk is ever reachable from a first screen again.
            {
              name: "pdf-documents",
              test: /[\\/]src[\\/]lib[\\/](pdfDocument|helprMarkPng)\.ts$/,
              priority: 20,
              minSize: 0,
            },
            // Money > Spent's Declutter reads (L32, 11-01): purchaseSpend.ts and the paidCents.ts it reads. No first
            // screen reaches them statically, so bootReach files them under signed-in-deep and declutter-first-screen,
            // and those big chunks put ~130 KB gz and one more round on /profile?tab=earnings (critical-path budget,
            // Q178). Same shape as pdf-documents: their own small chunk, fetched with their importers only.
            {
              name: "spent-reads",
              test: /[\\/]src[\\/]lib[\\/](?:declutter[\\/](purchaseSpend|paidCents|refundedCents|cardExtras)|shops[\\/]shopPurchases)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Q1158/Q654 (B48, 11-03): the refusal words (lifecycleErrorCopy.ts, ~120 KB raw) load on their own, on the
            // first input (lifecycleErrors.ts loadLifecycleErrorCopy), and so do the rentals refusal words only they and
            // the admin table read. Left to the groups below they rode in signed-in-deep (196 KB raw), so the first
            // tap downloaded ~47 KB gz for ~14 KB of words. Their own chunk: nothing else comes with them.
            {
              name: "error-copy",
              test: /[\\/]src[\\/]lib[\\/]lifecycleErrorCopy\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Q2706/Q2707 (Builder 3, 11-05): the rentals refusal words get their own chunk. Sharing error-copy with
            // lifecycleErrorCopy meant rentals/copy.ts's static import pulled all ~95 KB raw of refusal words onto
            // Posted's first screen (live /jobs?tab=posted Fast 4G: error-copy 17 KB on the wire, ending ~1957 ms,
            // LCP 2104/2196).
            {
              name: "rentals-error-copy",
              test: /[\\/]src[\\/]lib[\\/]rentals[\\/]errorCopy\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Rentals S1's client and screen words (behind the hidden 'rentals'
            // switch). Its screens, the admin ownership card and Post a Job's
            // maintenance prefill share them, so signed-in-shared below would
            // put them on every signed-in first screen (+3.4 KB gz on /posts,
            // measured 2026-10-17 against a 359.1 KB ceiling). Same shape as
            // pdf-documents: they ride with their importers only. The RPC
            // refusal words (src/lib/rentals/errorCopy.ts) are NOT in this
            // group: lifecycleErrors.ts reads them and sits in signed-in-shared.
            {
              name: "rentals",
              test: /[\\/]src[\\/]lib[\\/]rentals[\\/](api|copy)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The shared address search and its "Use my current location" pill (Post a job, the seller's address, and
            // since 11-01 checkout's Deliver to). Several screens share both, so each was its own chunk, and each chunk an
            // entry route reaches is named in the entry (budget 5.0 KB gz): one chunk for the pair.
            // Deep audit 11-22 #25: the search's Louisiana-only filter (src/lib/louisianaSuggestion.ts, used only here)
            // rides with it. Left to bootReach it joined signed-in-pages, which put that 21 KB gz chunk on
            // /declutter?tab=buying's critical path (552 -> 585 KB gz).
            {
              name: "address-search",
              test: /[\\/]src[\\/](?:components[\\/]postjob[\\/](AddressAutocomplete|CurrentLocationPill)\.tsx|lib[\\/]louisianaSuggestion\.ts)$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The close-on-Back hook every sheet shares, on its own. Since the confirm sheet loads on demand
            // (ConfirmSheetOnDemand.tsx, Q178 12-22) bootReach left it to signed-in-pages, which put that 21 KB gz chunk and
            // its closure on /declutter?tab=buying (541 -> 593 KB gz) and behind the first sheet a member opens.
            {
              name: "close-on-back",
              test: /[\\/]src[\\/]hooks[\\/]useCloseOnBack\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Turns a refused job step into plain words, on its own. Since applying loads it on demand (useApplyFlow.ts, Q178
            // 12-22) bootReach left it to leaves, which put that whole chunk on /declutter (457 -> 460 KB gz).
            {
              name: "lifecycle-errors",
              test: /[\\/]src[\\/]lib[\\/](lifecycleErrors|beforePhotoGate)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The Manager mode reads (list for a seller), on their own. Profile shares them, so bootReach had them in leaves,
            // which /declutter/item/:id and Selling load for NextStep and the profile link: 2.2 KB gz neither uses (Q178, 12-22).
            {
              name: "manager-mode",
              test: /[\\/]src[\\/]lib[\\/]declutter[\\/]managerMode\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The auth/account screens' words (Log in, Sign up, Finish your
            // profile, Delete account). Several lazy screens import them, so
            // app-shared would capture them onto EVERY page's boot (+~2 KB gz
            // on / and /posts; 1030c's bundle check, 2026-10-30). Same shape as
            // rentals: they ride with their importers only. Boot keeps enCore.
            // Spanish landing (Builder 2, 11-11): EVERY screen dictionary (enDeclutter, enHome, enPublic, enMessages...),
            // not only enScreens, and each in its own chunk. Home's page reaches enDeclutter/enHome/enPublic, so app-shared
            // put them on every route's boot (2026-11-11: / 212 vs 197 KB gz, 9 routes over Q178). One chunk per file: a screen ships
            // only its own words. Boot keeps enCore + enRegistry; Spanish (es*.ts) rides es.ts's dynamic chunk.
            ...I18N_SCREEN_DICTS.filter((dict) => !I18N_PANEL_DICTS.has(dict)).map((dict) => ({
              name: dict === "enScreens" ? "i18n-screens" : `i18n-${dict}`,
              test: new RegExp(`[\\\\/]src[\\\\/]lib[\\\\/]i18n[\\\\/]${dict}\\.ts$`),
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            })),
            // The job tracker's words (F260q, 11-12): enNextStep, enJobLines and enJobSteps have one importer each, but
            // signed-in-shared took them, so every signed-in route (/admin, /profile) carried ~2 KB gz of tracker words
            // (Q178). Their own chunk rides with the tracker's importers only.
            {
              name: "i18n-tracker",
              test: /[\\/]src[\\/]lib[\\/]i18n[\\/](enJobLines|enJobSteps)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The next-step line's words alone: jobNextStep (leaves) is on routes that never draw the tracker (the item page).
            {
              name: "i18n-next-step",
              test: /[\\/]src[\\/]lib[\\/]i18n[\\/]enNextStep\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The Spanish notice shapes (supabase/functions/_shared/noticeEs.ts, ~31 KB): as a supabase/functions file,
            // shared-late (every route's boot) took it. Its own chunk: only es.ts and the lazy push paths reach it.
            // With it, the app's re-export of it (src/lib/i18n/noticeEs.ts, land #5157, Q178): left to the groups, that
            // empty facade landed in signed-in-deep, so es.ts's chunk imported signed-in-deep and every lazy import of es
            // (language.ts on app-shared, the guest Spanish hooks on the landing and footer) carried an 80-chunk preload
            // list (app-shared +2.6 KB raw, on every route's boot).
            {
              name: "i18n-notice-es",
              test: /[\\/](supabase[\\/]functions[\\/]_shared|src[\\/]lib[\\/]i18n)[\\/]noticeEs(?:Shops|Sentences)?\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // VD2 land (12-12, Q178): main's preload map names every lazy chunk (~14 B gz each, on every route's boot;
            // /admin?kpi-sparkline and /posts sat within 0.01 KB of their budgets). Chunks that only ever load together
            // with another are one chunk: OpenMailButton and enVerify always load with confirm-link (/signup-pending),
            // ConditionMeanings with enDeclVd2 (its words), money.ts with formatPrice (price-words), NativePushSetup with
            // native-push, WebPushHooks with push-ask. Measured on the built graph: no route loads one without the other.
            // The scanner-safe confirm link rules (supabase/functions/_shared/confirmLink.ts, ~9 KB raw, zero imports)
            // and their one src/lib reader, signupResume.ts (only /signup and /signup-pending import it): shared-late
            // took both, so /login downloaded them. Their own chunk (land #5187, 2026-12-07: /login sat 0.05 KB over
            // its critical-path budget). Both files, not confirmLink alone: alone, shared-late (signupResume) still
            // imported it and /login kept it (CI run 47963963682).
            // ConditionMeanings (VD2 item 1) draws only enDeclVd2's and enDeclutter's words; every importer loads both.
            // Above the per-dictionary groups (20), which would otherwise take enDeclVd2 alone.
            {
              name: "i18n-enDeclVd2",
              test: /[\\/]src[\\/](lib[\\/]i18n[\\/]enDeclVd2\.ts|components[\\/]declutter[\\/]ConditionMeanings\.tsx)$/,
              priority: 21,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "confirm-link",
              test: /[\\/](supabase[\\/]functions[\\/]_shared[\\/]confirmLink\.ts|src[\\/](lib[\\/](signupResume|i18n[\\/]enVerify)\.ts|pages[\\/]auth[\\/]signupPending[\\/]OpenMailButton\.tsx))$/,
              priority: 21, // above the per-dictionary groups (20): enVerify rides here, see above
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The Shops item and digital-file checks (supabase/functions/declutter-ai-draft/shopItemSanitize.ts and
            // supabase/functions/_shared/digitalFileCheck.ts, ~12 KB): as supabase/functions files, shared-late (every
            // route's boot) took them, though only src/lib/shops/items.ts and digitalFiles.ts read them. Their own
            // chunk (2026-11-21, /login and /signup sat ~0.1 KB over their critical-path budgets after /shop-small).
            {
              name: "shops-checks",
              test: /[\\/]supabase[\\/]functions[\\/](declutter-ai-draft[\\/]shopItemSanitize|_shared[\\/]digitalFileCheck)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Shops deep-audit train (12-16): the small Shops screen parts several Shops screens share (cart, settings
            // bits, paused notice, daily cap, tab extras). Left to the bundler each was its own file, and every file is
            // one more name in the entry's preload map that every page boots with: /home sat 0.01 KB over its budget.
            // One chunk; only Shops screens import it.
            {
              name: "shops-screen-parts",
              test: /[\\/]src[\\/]components[\\/]shops[\\/](shopCart|ShopDailyCap|ShopEditNotices|shopSettingsUi|ShopTabExtras)\.tsx?$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The same for the Declutter handover's payout words and failed-payout link (Declutter and Shops handovers).
            {
              name: "handover-payout-words",
              test: /[\\/]src[\\/]components[\\/]declutter[\\/](declutterPayoutWords|FailedPayoutLink)\.tsx?$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The crew pay split (supabase/functions/_shared/crewShares.ts, ~8 KB): shared-late took it as a
            // supabase/functions file, though only the job checkout, cancellation and activity dialogs read it. Its own
            // chunk (2026-11-21, with shops-checks above, so /login and /signup stay inside their budgets).
            {
              name: "crew-shares",
              test: /[\\/]supabase[\\/]functions[\\/]_shared[\\/]crewShares\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The Pro tier perk table (supabase/functions/_shared/tierPerks.ts, zero imports): app-shared took it as a
            // supabase/functions file shared by two lazy readers (applicant scoring, smart sort, product prices, the tier
            // badge), so every page's boot carried it though boot never reads it (2026-12-12, land/ftud-1211: /home,
            // /posts and /admin?kpi-sparkline sat just over their critical-path budgets). Its own chunk, with its readers.
            {
              name: "tier-perks",
              test: /[\\/]supabase[\\/]functions[\\/]_shared[\\/]tierPerks\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* zero imports */,
            },
            // More supabase/functions files shared-late (every route's boot) took though only one area reads them
            // (2026-11-21: /login and /signup sat over their critical-path budgets after /shop-small and the header
            // follow-ups). Each gets its own chunk, so it loads with its readers only.
            // the sponsor claim form, its admin page and src/lib/sponsor/types.ts.
            {
              name: "sponsor-signup",
              test: /[\\/]supabase[\\/]functions[\\/]_shared[\\/]sponsorSignup\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay with their readers */,
            },
            // supabase/functions/_shared/money.ts (src/lib/declutter/delivery.ts reads it) rides in price-words below.
            // the post-job checkout and src/lib/cardHoldRead.ts. With it, the card-hold plan and the sales tax rules
            // (2026-12-23, round four): shared-late took both (~27 KB raw), so guest /browse downloaded them for page
            // meta it runs from the same chunk (291 KB gz, over its critical-path budget). Only the job checkout, the
            // job forms and the Shops tax codes read them.
            {
              name: "card-hold-copy",
              test: /[\\/](supabase[\\/]functions[\\/]_shared[\\/](cardHoldCopy|cardHoldPlan|salesTax)|src[\\/]lib[\\/]salesTax)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay with their readers */,
            },
            // Five small rule files (budget limits, 3D Secure floor, refund rush, giveaway clock, no-show 24 hours),
            // 2026-12-23, round four: shared-late took them, though only the job, payment and refund screens and the
            // giveaway card read them, and guest /browse sat 0.15 KB over its critical-path budget. One chunk, one name.
            {
              name: "small-rules",
              test: /[\\/]supabase[\\/]functions[\\/]_shared[\\/](jobBudgetLimits|threeDSecure|refundRush|giveawayClock|noShowGrace)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay with their readers */,
            },
            // The after-season page heads (seasonPageMeta.mjs) and the giveaway's end time it reads, 2026-12-26: signed-in-deep
            // and home-shared took one each, so /sponsor downloaded both chunks and their closure (577 KB gz against its
            // 258 KB budget). Only the 25 Days pages and the Holiday Hub read them.
            {
              name: "season-words",
              test: /[\\/]src[\\/]lib[\\/](seasonPageMeta|giveawayOver)\.mjs$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* the two import nothing else */,
            },
            // Two sign-in helpers only the sign-in screens read (the last sign-in method, the Google account-choice retry):
            // the same reason. And authErrors and splitName, the only two /profile runs of shared-late: it downloaded every
            // public page's titles, the town list and the human check for them (7.7 KB gz, 2026-12-28).
            {
              name: "sign-in-helpers",
              test: /[\\/]src[\\/]lib[\\/](accountChoiceRetry|lastAuthMethod|authErrors|splitName)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay with their readers */,
            },
            // the Declutter sell form and the address lookup. And two small rules the job page reads (through
            // signed-in-pages): in shared-late they cost it every public page's titles (9 KB gz, 2026-12-28).
            {
              name: "address-match",
              test: /[\\/]supabase[\\/]functions[\\/]_shared[\\/](addressMatch|addressWithoutUnit|listedPaymentStatus)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay with their readers */,
            },
            // The parish tables and the location hook. Only the job lists, the
            // location hook and address checks read them, but several lazy
            // screens share them, so app-shared captured them onto EVERY page's
            // boot (/posts 279 KB gz against a 278 edge, 2026-10-30). Same shape
            // as rentals: they ride with their importers only. The job-list
            // filter hook (useDashboardFilters) left this group 10-31: signed-in
            // Home fetches this chunk for its location, and the filter hook here
            // imported guest /browse's own chunk onto /home's critical path
            // (468 KB gz vs 441); it rides in browse-first-screen now.
            {
              name: "parish-data",
              // deriveFallbackLocation left useUserLocation (FTU audit 2026-12-16) and statically
              // imports parishCentroids, so it rides here as it did inside the hook.
              test: /[\\/]src[\\/](lib[\\/]parishCentroids|lib[\\/]deriveFallbackLocation|hooks[\\/]useUserLocation)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The parish names table. No first screen imports it statically since
            // /signup's ZIP hint loads it on demand, so it leaves parish-data, which
            // Home and the job lists do fetch first (check-deferred-vendors). Its
            // importers are lazy screens: same shape as rentals.
            // B56 speed: the build's "sonner" (src/lib/sonnerFacade.ts) is imported from boot and from every
            // screen; on its own it was captured by signed-in-deep, which then rode onto the boot path. It rides in
            // the boot chunk now (icons-boot, Q178 12-03), whose priority is above signed-in-deep's too.
            // The arrival rule's client words and the card-hold capture wrapper (B75, 11-01). Signed-in
            // screens only (job cards, the tracker, crew lifecycle); no signed-out cold load imports them.
            // bootReach puts them in signed-in-shared / signed-in-pages, but once the import loaders
            // (src/lib/loadModule.ts) landed rolldown placed both in app-shared, on every page's boot, with
            // no static import from boot (check-deferred-vendors went red). Same shape as parish-names:
            // they ride alone with their importers. Boot 236 -> 235 KB gz, every route -1.
            {
              name: "job-lifecycle",
              // + HelperDoneWhatNext and RefundsSwitch (L38, train 3): the admin job preview's lazy ConfirmedSection
              // shared them, so on their own they were two more chunks named in the entry (5387 B gz, over its band).
              test: /[\\/]src[\\/](lib[\\/](arrivalGate|cardHoldCapture)\.ts|components[\\/](whatNext[\\/]HelperDoneWhatNext|refund[\\/]RefundsSwitch)\.tsx)$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The poster's ID at the offer (owner 11-20, src/lib/posterIdAtOffer.ts): the hire screens import it (offer
            // handlers, instant book, series dates, Post a job). Left to bootReach it joined signed-in-pages, and one of
            // those importers in /declutter's closure then put that whole 19.9 KB gz chunk on its critical path
            // (selling 519 KB, buying 579 KB gz, over budget). It rides alone with its importers.
            {
              name: "poster-id-at-offer",
              test: /[\\/]src[\\/]lib[\\/]posterIdAtOffer\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Money's payout reads (useEarningsData). Profile's tab panels start them beside the Earnings tab's chunk
            // (B72), so rolldown put the module in the Profile chunk, and the lazy Earnings tab then imported the whole
            // Profile chunk and its closure: 7 rounds and 500 KB gz on /profile?tab=earnings against 6 and 460 (train
            // 13, B85 11-01). Alone, both import this small chunk.
            // The Earnings tab's own skeleton (B85 11-01, train 13). Rolldown merged it with Profile's page skeleton and
            // You menu, so the lazy tab imported that chunk and, through ProfilePageSkeleton, the title bar's chain
            // (AppTopBar -> ExploreSwitcher -> useSectionTabs -> ...): 8 rounds on /profile?tab=earnings against 6.
            {
              name: "earnings-skeleton",
              test: /[\\/]src[\\/]components[\\/](profile[\\/]earningsTab[\\/]EarningsPageSkeleton\.tsx|payouts[\\/]payoutSourcesLine\.ts)$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            {
              name: "earnings-reads",
              test: /[\\/]src[\\/](?:components[\\/]profile[\\/]earningsTab[\\/]useEarningsData|lib[\\/](?:otherEarnings|bankDays))\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Money's Spent counts the gift cards a member bought (FTU-0676, src/lib/giftPurchases.ts). bootReach puts that
            // module in signed-in-deep (Receipts and the gift card page share it), so Spent's static import put that whole
            // chunk and its closure on /profile?tab=earnings: 7 rounds and 632 KB gz against 5 and 380 (#5202, Q178).
            // Alone it is one small chunk; its imports (posterFees, earningsTabHelpers, utils, inLang) are already there.
            {
              name: "gift-purchases",
              test: /[\\/]src[\\/]lib[\\/]giftPurchases\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The small reads Home's first screen fires lazily (B87, 11-01): its Declutter tile and Coming up
            // (src/lib/declutter/myReads.ts, with B81's minePrefetchTake.ts it takes /declutter's boot reads from) and the schedule-change and clash reads useActivityData makes
            // (scheduleChange, scheduleClashes, notDeployedYet). bootReach puts them in signed-in-pages /
            // signed-in-deep, so each import fetched that whole chunk and its ~150 KB gz closure (Radix, dates,
            // browse-first-screen, ...) while the dock was loading. Same shape as parish-names: they ride alone.
            // src/test/homeLazyReadsStayLight.test.ts.
            {
              name: "home-declutter-reads",
              test: HOME_DECLUTTER_READS,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            {
              name: "home-schedule-reads",
              test: HOME_SCHEDULE_READS,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            {
              name: "home-shop-reads",
              test: HOME_SHOP_READS,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            {
              name: "parish-names",
              test: /[\\/]src[\\/]lib[\\/]parishes\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Shared code no signed-OUT cold load reaches (Q654). app-shared sits
            // on the boot path of every page, and the modules two SIGNED-IN pages
            // share (useActivityData, subscriptionTiers, nativePush, ...) rode in
            // it, so every public visitor downloaded and parsed them: Lighthouse's
            // unused-javascript put 138-146 KiB on each public route. The set is
            // computed from source on every build (scripts/perf/bootReach.mjs:
            // static imports from main.tsx and each guest first screen in
            // ENTRY_ROUTE_CHUNKS), so there is no list to go stale. Signed-in
            // first screens fetch this chunk beside their own page chunk, in
            // the same round. scripts/check-deferred-vendors.mjs fails if any of
            // these modules is found in a chunk of the boot graph again.
            // The signed-in shared code no FIRST SCREEN reaches (scripts/perf/bootReach.mjs
            // signedInSplit: every page in ENTRY_ROUTE_CHUNKS, ProtectedRoute, and the
            // components App.tsx mounts beside every page). It rode in signed-in-shared,
            // so /posts, /home, /messages, ... each fetched it on their first round
            // although only a lazy page or dialog runs it (Declutter's api, crew
            // lifecycle, en-route tracking, admin and support helpers): ~8 KB gz on
            // /posts, 2026-10-17. Above signed-in-shared's priority so it wins those
            // modules; scripts/check-deferred-vendors.mjs fails if a first-screen
            // closure carries a chunk holding one of them again.
            // The signed-in code only Declutter's first screen reaches (bootReach.mjs
            // signedInSplit). It would otherwise ride in signed-in-shared, which every
            // signed-in first screen downloads (~16 KB gz, 2026-10-30).
            // AUD31-61 (B63, 2026-11-01): leaves the /admin first screen imports whose own deps are already on the boot
            // path: capturedPayment's status helpers, the sidebar's useIsMobile and the alert badge's useInstantQuery (they
            // sat in signed-in-deep, which dragged in declutter-first-screen, rentals and parish-names), and AdminRoute's
            // useProfileWaitPhase (useFeedPhase sat in signed-in-pages, 49 KB gz). Measured on built dist/ chunk closures.
            {
              name: "small-leaves",
              test: /[\\/]src[\\/](lib[\\/]capturedPayment\.ts|hooks[\\/](use-mobile\.tsx|useInstantQuery\.ts))$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Q178 (12-11): every chunk of its own is one more hashed name in main's and index's preload maps, which every
            // page downloads. These are leaves of a few hundred bytes the bundler had given a chunk each: seven that the
            // Declutter item page and the Buying tab both load, and seven with no imports of their own (landingShell, fieldSurface and focusSheetItself
            // stay apart: /home and the item page load them, and this group put all ten there: +0.7 KB gz on /home, on the item page).
            // lib/declutter/orderTalkUnread.ts (12-11): useMarkTalkRead (item page, Buying) reads its event name; in
            // signed-in-dock it put the dock's whole chunk (~4 KB gz) on /declutter/item/:id and /declutter?tab=buying.
            // It is in tiny-leaves (no imports), NEVER decl-leaves: decl-leaves imports decl-item-first, which imports
            // declutter-item-pages (useMarkTalkRead's chunk), so a chunk cycle. Entered from My Posts, decl-item-first
            // then ran before declutter-item-pages and threw "reading 'set'" (addDesignedKeys' map), the import resolved
            // undefined, and chunkReload reloaded /jobs?tab=posted in a loop (#5251 smoke, fa947daac5).
            // KidsSafetyLine.tsx (VD-8, 12-11): the item page and the sell form both load it; a chunk of its own put one more
            // name in main's preload maps and took /admin?kpi-sparkline over its budget (154 KB gz vs 146 +5%).
            {
              name: "decl-leaves",
              test: /[\\/]src[\\/]components[\\/]declutter[\\/](BuyerTotal\.tsx|ItemViewsCount\.tsx|useMyTrades\.ts|KidsSafetyLine\.tsx)$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "tiny-leaves",
              test: /[\\/]src[\\/](components[\\/](profile[\\/]strikeNote|landing[\\/](heroSearch|hireSteps)|ui[\\/]chromeIcon|admin[\\/]adminEmptyState)|pages[\\/]info[\\/]shortInfoCard|lib[\\/]declutter[\\/]orderTalkUnread)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Its own chunk, not small-leaves: Profile's first screen also imports it, and must not reach the
            // signed-in-deep modules above (check-deferred-vendors).
            // + lib/feedPhase.ts (Builder 1, 11-11): useFeedPhase's only import. In browse-first-screen it made this chunk import
            // that whole guest-browse chunk, onto /declutter's first screen.
            {
              name: "feed-phase",
              test: /[\\/]src[\\/](hooks[\\/]useFeedPhase|lib[\\/]feedPhase)\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Q178 (11-20): the part of declutter-first-screen the public item page reaches (bootReach.mjs
            // declutterItemSplit itemFirst). In declutter-first-screen it put Selling's and Browse's first-screen code
            // (~53 modules: seller delivery, wanted, saved searches, Helpr tasks' errors) on every cold item page. Above
            // declutter-first-screen (17) so it wins them; /declutter fetches both in the same round.
            {
              name: "decl-item-first",
              test: (id: string) => declutterItemFirst.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 17.1,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q178 (11-20): declutter-first-screen split by tab (bootReach.mjs declutterTabSplit). In one chunk Browse
            // and Selling downloaded Buying's checkout code and the member tabs' code too. Browse fetches only
            // decl-browse-first; only Buying fetches decl-buying-first; a member's tabs fetch the rest beside them.
            {
              name: "decl-browse-first",
              test: (id: string) => declutterBrowseFirst.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 17.05,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "decl-buying-first",
              test: (id: string) => declutterBuyingFirst.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 17.02,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "declutter-first-screen",
              test: (id: string) => declutterOnly.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 17,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The signed-in-deep modules the public Declutter item page reaches (bootReach.mjs declutterItemSplit,
            // B67): in signed-in-deep they put that whole chunk (~33 KB gz) on every cold item page. Above its
            // priority so it wins them.
            {
              name: "declutter-item-deep",
              test: (id: string) => declutterItemDeep.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 16.5,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // SPQ-02 / SPQ-03 (2026-12-28): the same for the pages opened cold from an email, a search or a shared link
            // (bootReach.mjs DIRECT_LINK_ROOTS): Help, Support, Page not found, Reset password, the town pages, Search, a
            // Helpr's page and the job page each imported signed-in-deep for one to six small helpers.
            // The tiny ones they share with a first screen, which sat in that screen's chunk (jobs-browse, signed-in-pages,
            // declutter-item-pages) and brought it along: by what each imports, so no page gets a chunk it has no use for.
            // Not one chunk: /jobs, /home, Money and the item page each use one or two of them, and would download the rest.
            ...Object.entries({
              "help-slug": /[\\/]src[\\/]lib[\\/]helpTopicSlug\.ts$/,
              "check-drift": /[\\/]src[\\/]lib[\\/]checkDrift\.ts$/,
              "fee-words": /[\\/]src[\\/]lib[\\/]declutter[\\/](bumpPrices|money)\.ts$/,
              "page-bits": /[\\/]src[\\/](lib[\\/](pageColumn|payoutTiming|profileLink[\\/]memberProfilePath)|hooks[\\/]useFooterAfterContent)\.ts$/,
              "page-rules": /[\\/]src[\\/](lib[\\/](reportErrors|moneyLimits)|hooks[\\/](useOverlayFocus|useWheelStep))\.ts$/,
              "town-words": /[\\/]src[\\/]lib[\\/](louisianaCities|matchmakerLink)\.ts$/,
              "profile-read": /[\\/]src[\\/]hooks[\\/]useProfile\.ts$/,
              // The job page's gallery, person card and boost: Declutter's item page and Browse use the same, and nothing more here.
              "card-bits": /[\\/]src[\\/]lib[\\/](trustLine|declutter[\\/](pagePhoto|reviewTags|moveDates|movingSale))\.ts$/,
              // Apart: Declutter's Browse uses these two and none of the rest (1.9 KB gz).
              "photo-frame": /[\\/]src[\\/](components[\\/]declutter[\\/]itemPhotoFrame|lib[\\/]declutter[\\/]memberSince)\.ts$/,
              "decl-cat-icons": /[\\/]src[\\/]lib[\\/]declutter[\\/]categoryIcons\.ts$/,
              "store-pause": /[\\/]src[\\/]lib[\\/]storePurchasePause\.ts$/,
              // Declutter's Browse draws with one of each (its Filters sheet's Back, a saved search's words). In the Jobs
              // page's first screen they cost every Declutter visitor that whole screen again (+35 KB gz, 2026-12-28).
              "browse-bits": /[\\/]src[\\/](hooks[\\/]useFiltersSheetEntry|lib[\\/]jobCategoryGroups)\.ts$/,
              // The hire rule YouCard draws with: in signed-in-late it cost /profile that whole chunk (6.2 KB gz).
              "award-gate": /[\\/]src[\\/]lib[\\/]awardGate\.ts$/,
              // 2026-12-30 (SPQ-02, SPQ-03, DEC-606): the few modules Search, a public profile, Support, the job page and
              // Declutter's Browse use out of the big shared chunks, by what uses them together. Each big chunk came along whole
              // for them: 55 to 98 KB gz a page never ran. Guard: src/test/coldPagesStayLight.test.ts.
              "decl-reads": /[\\/]src[\\/]lib[\\/](personCard|safeProfiles|declutter[\\/](browseReads|invokeDeclutter|photoSizes|safePhotoSrc|landingCardPhoto|itemPrefetchTake|steadyRetry|saveCounts|demand))\.ts$/,
              "decl-card-bits": /[\\/]src[\\/](lib[\\/]declutter[\\/](distance|displayTitle|conditionLabels|wantedLinks)|hooks[\\/]useScreenfulBelow|components[\\/]declutter[\\/]BuyerPrice)\.tsx?$/,
              "decl-list-bits": /[\\/]src[\\/](lib[\\/](i18n[\\/]enGuest|declutter[\\/](bundleErrors|afterCard|bundle|priceDrop|reportBack))|components[\\/]declutter[\\/](declutterLightActions|handoverCopy))\.ts$/,
              "find-bits": /[\\/]src[\\/]lib[\\/](savedSearches|declutter[\\/](searchMatch|isBumped|bump|freeWords))\.ts$/,
              "few-bits": /[\\/]src[\\/](lib[\\/](shopPhotoBase|proofPhotoSignCache|unexpectedSignOut|offerSessionKeys)|components[\\/]sections[\\/]createFabHidden)\.tsx?$/,
              // Parts every page that has one has the others of: each file of its own is one more name in the entry (its band is 5 KB gz).
              // App mounts the permission ask beside every page; in browse-home-shared it brought that chunk (11 KB gz) to all of them.
              "ask-first": /[\\/]src[\\/]hooks[\\/]usePermissionRationale\.ts$/,
              "your-page": /[\\/]src[\\/]components[\\/]profile[\\/](YourPageLink\.tsx|publicPageQuery\.ts)$/,
              "home-tabs": /[\\/]src[\\/]components[\\/](profile[\\/]useMyPageHidden|sections[\\/]useSectionPrefs)\.ts$/,
              "auth-shell": /[\\/]src[\\/](components[\\/]auth[\\/](AuthShell|AuthCardHead)|pages[\\/]auth[\\/]useHeldLink)\.tsx?$/,
              "auth-form": /[\\/]src[\\/]components[\\/]auth[\\/](AuthModeTabs|TurnstileField)\.tsx$/,
              "page-head": /[\\/]src[\\/]components[\\/](PageHeader\.tsx|header[\\/](useTitleShrinksWhenItWraps|useTitleBelowActions)\.ts|help[\\/]HelpEntry\.tsx)$/,
              "public-frame": /[\\/]src[\\/]components[\\/](Footer\.tsx|Navbar\.tsx|landing[\\/]useGuestSpanish\.ts|marketing[\\/]PublicLayout\.tsx)$/,
              "money-tiles": /[\\/]src[\\/](components[\\/]money[\\/]payoutProblems|pages[\\/]home[\\/]homeDashboard[\\/]HomeMoneyTiles)\.tsx?$/,
              "tile-bones": /[\\/]src[\\/](components[\\/]ui[\\/]GlassTileButton|pages[\\/]home[\\/]homeDashboard[\\/]MoneyTilesLoading)\.tsx$/,
              // Declutter's Browse needs the refusal words but not the selling and checkout calls that rode with them; the job
              // page's photo picker needs the photo cleaning and neither; the hand-over chat has its own words.
              "decl-errors": /[\\/]src[\\/]lib[\\/]declutter[\\/]errors\.ts$/,
              "photo-clean": /[\\/]src[\\/]lib[\\/](imageCompression|declutter[\\/](photos|photoRules|listingPhotoError))\.ts$/,
              "talk-bits": /[\\/]src[\\/](components[\\/]declutter[\\/]useMarkTalkRead|lib[\\/]declutter[\\/](orderTalk|talkTime|talkRead|talkSafety))\.ts$/,
              "tab-words": /[\\/]src[\\/]lib[\\/](declutter[\\/](tabs|tradeLine)|assertNever)\.ts$/,
              "help-rules": /[\\/]src[\\/]lib[\\/](supportTopics|guestIdCheckAnswer|useIdCheckOnForViewer|refundWords|reviewWindow|releaseCopy|onMyWayWindow|guarantee[\\/]rules)\.ts$/,
              "job-bits": /[\\/]src[\\/](lib[\\/](statusColors|categoryIcons|sameDayJob|reviewStats|crewSpots|starColor)|components[\\/](job-card[\\/](activityConstants|JobHelprsChip)|job[\\/]cardGeometry|ui[\\/]skeletons[\\/]JobCardSkeleton))\.tsx?$/,
              "search-words": /[\\/]src[\\/](lib[\\/](jobSearchWords|browseSearch|jobCategoryTint|searchHistory)|components[\\/]job[\\/]CategoryIcon)\.(tsx?|mjs)$/,
              "payout-bits": /[\\/]src[\\/]lib[\\/](payoutSetupPaused|payoutSetupQueries)\.ts$/,
              "job-ref": /[\\/]src[\\/](lib[\\/]toast|hooks[\\/](useJobRef|usePendingSaveConsumer|useImpersonation))\.tsx?$/,
              "share-link": /[\\/]src[\\/]lib[\\/](nativeShare|helprTeam|profileLink[\\/](api|errorCopy))\.ts$/,
              // Signing out, and what each screen keeps on the phone that it clears. In home-shared and home-shared-db every
              // guest page downloaded it (about 5 KB gz on guest /browse, 2026-12-28). typedPlace and
              // giftPlannerDevice stay: guests' Declutter and the gift guides read them, and this chunk brings the database client.
              "sign-out": /[\\/]src[\\/](hooks[\\/]useSignOutAction|lib[\\/](authSignOut|sessionLoss|authDiagnostics|declutter[\\/](bunchSaved|setupLinkPending)|postDraftDevice|chatDevice|signupDraft|offerDaySaid))\.ts$/,
            }).map(([name, test]) => ({ name, test, priority: 18 /* above the Declutter groups (17.x) */, minSize: 0,includeDependenciesRecursively: false })),
            ...(["publicPages", "findPages", "jobLink", "jobPage"] as const).map((set) => ({
              name: { publicPages: "public-helpers", findPages: "find-helpers", jobLink: "job-link", jobPage: "job-page" }[set],
              test: (id: string) => directLinks[set].has(norm(id)),
              minShareCount: 2,
              priority: 17 /* whole number: above signed-in-deep, after the Declutter groups listed first */,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as signed-in-chrome */,
            })),
            // The few signed-in-deep modules the chrome App mounts beside EVERY signed-in page reaches
            // (Builder 77's measured proposal, B79 11-01): TermsReconsentDialog (consent.ts), DesktopTopNav's
            // DeliveryOnlinePill (helprTasks/online.ts) and their small helpers. In signed-in-deep they made
            // every page fetch that whole chunk, and through it rentals, declutter and signed-in-pages, ~4 s
            // into a Slow 4G load (B75's late 26.5 KB). Above signed-in-deep so it wins them. Not in
            // signed-in-shared: that put them on /home's first screen (378 -> 387 KB gz, B77).
            // The Vinted header's shared pieces (owner 11-08). Every section screen imports them, so rolldown split each
            // into its own file, and each name in the entry's preload list pushed the entry over its 5 KB budget (5.3 KB
            // on #4239). Two chunks by reach, not one: Home runs the create pill and its step-aside rule, but not the
            // search bar, whose icons in one chunk with the pill put icons-guest-shared on /home (282 -> 289 KB gz).
            {
              name: "section-create",
              test: /[\\/]src[\\/]components[\\/]sections[\\/]SectionCreateFab\.tsx$/,
              minShareCount: 2,
              priority: 16.6,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as signed-in-chrome */,
            },
            {
              name: "section-search",
              test: /[\\/]src[\\/]components[\\/]sections[\\/](searchPill\.ts|SectionSearchBar\.tsx)$/,
              minShareCount: 2,
              priority: 16.6,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as signed-in-chrome */,
            },
            // The public pages' own shared code (speed 11-20): the 25 Days page's reads and the gift guides' wish list,
            // fun tools and name check. They sat in signed-in-deep, so a guest's /sponsor and every /gift-guides page
            // fetched that whole chunk and, through its static imports, ~95 files (shops, rentals, declutter and job
            // code) beside the page's own, on a phone link it all shared: on prod (Slow 4G + 4x, 375, guest) /sponsor's
            // first words drew at 8.0-8.6 s. Their own deps are light (the client, loadModule, the pages' own words).
            // The two pages' shared words (content/sponsorPage.ts, content/giftGuideFun1120.ts: only these pages and admin
            // read them) ride along: two chunks both pages fetched become this one, which keeps main's preload table
            // (on every page's path, /home's budget among them) from growing. Above the signed-in groups so it wins them. Kept out on purpose: the share sheet (nativeShare; its own chunk
            // cost /home 0.4 KB gz, so the gift guides' countdown loads it once the page has settled) and the deep
            // link's matchmakerLink / moneyLimits (here they put the 25 Days words on /profile?tab=earnings, +39 KB gz;
            // GiftGuideHelpr writes its one param out instead). Guard: src/test/publicPagesSkipSignedInChunks.test.ts.
            // The covers' content hashes (src/lib/giftGuideCoverVersions.mjs, ~3 KB, no imports, 2026-11-21) ride here too: in
            // signed-in-deep they put /gift-guides/<slug> at 593 KB gz on the critical path (budget 336; #4857 bundle-size run).
            // So do the gift lists' retailerCart.ts and wishLinks.ts (11-21; 610 KB gz in signed-in-deep, train 1121f build); they
            // import only src/content/giftGuideConstants.ts (here too: no imports, two constants), never the catalog, so this
            // chunk stays light for /sponsor. giftGuideOfferCopy.mjs (no imports) and use-mobile.tsx (React only) joined
            // 11-21 (holiday batch 6 sales copy; the phone guide header's width check), both reached from the guide pages.
            // The live guide data loader (src/lib/liveGuideData.ts + giftGuideLiveDataShared.mjs, owner 2026-11-23; imports only
            // errorLogger, a boot module) joined 11-23: in signed-in-deep it put /gift-guides/<slug> at 611 KB gz (budget 306).
            // src/lib/our25DaysPage.mjs (no imports; the guide row, My Wish List and seoBodies read it, walk 12-1 #170) joined
            // 12-1 (walk2 train): bootReach calls it signed-in-only, so no signed-in group may take it off the guide pages.
            {
              name: "public-page-reads",
              test: /[\\/]src[\\/](lib[\\/](giftGuideFunApi|giftWishListApi|giftNameClean|retailerCart|wishLinks)|content[\\/](giftGuideFun1120|giftGuideConstants))\.ts$|[\\/]src[\\/]lib[\\/]giftGuideCoverVersions\.mjs$|[\\/]src[\\/]lib[\\/]pickPriceShown\.mjs$|[\\/]src[\\/]lib[\\/]giftGuideOfferCopy\.mjs$|[\\/]src[\\/]hooks[\\/]use-mobile\.tsx$|[\\/]src[\\/]lib[\\/]our25DaysPage\.mjs$|[\\/]src[\\/]lib[\\/](liveGuideData\.ts|giftGuideLiveDataShared\.mjs)$/,
              priority: 16.7,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as signed-in-chrome */,
            },
            // The Holiday Hub's "Directions" link helper (src/lib/mapsLink.ts; imports only nativeInit, a boot module). bootReach
            // calls it Declutter-only (the Buying tab is its one signed-in reader; the Hub is started by pathPageRoute.ts, which
            // publicRoots does not read), so decl-buying-first (17.02) won it, and a cold /holidays fetched that chunk and its
            // Declutter closure (decl-item-first, declutter-item-pages, signed-in-late, ...) before the Hub could run (guide
            // speed 1124, speed-1122n S2/S8; local build, Slow 4G + 4x, 375). Its own tiny chunk, ranked above every Declutter
            // group. Guard: src/test/publicPagesSkipSignedInChunks.test.ts.
            // 12-7: storagePath.ts (its openableDocumentUrl checks the Hub's organizer links; import-free) joins it. It was boot
            // code while authSignOut.ts imported proofPhotoStorage.ts; with the sign cache split out (Q178, /home's budget)
            // bootReach calls it signed-in-only (Declutter, Messages), so a cold /holidays would have fetched a signed-in chunk
            // for it. The Hub already loads this chunk; Declutter's and Messages' screens get one ~1 KB leaf chunk.
            {
              name: "maps-link",
              test: /[\\/]src[\\/]lib[\\/](mapsLink|storagePath)\.ts$/,
              priority: 18 /* rolldown reads priority as a whole number: 17.5 tied the 17.x Declutter groups, which come first */,
              minSize: 0,
              includeDependenciesRecursively: false /* the module alone (maps-link) */,
            },
            // DSE-15 (12-28): how a typed amount is read (src/lib/moneyInput.ts, no imports). The gift planner reads it and so
            // does every price box, so a signed-in group would own it and a cold /gift-guides would fetch that whole group;
            // in public-page-reads every price box would fetch the gift guides' reads. Its own small file, ranked like maps-link.
            {
              name: "money-input",
              test: /[\\/]src[\\/]lib[\\/]moneyInput\.ts$/,
              priority: 18 /* = maps-link (above every signed-in and Declutter group) */,
              minSize: 0,
              includeDependenciesRecursively: false /* the module alone (money-input) */,
            },
            // The 25 Days page's own reads (its words, src/content/sponsorPage.ts ~44 KB raw, and src/lib/sponsor/api, dates,
            // placeholders) used to ride in public-page-reads, so every /gift-guides/<slug> downloaded them for nothing: the guides need none of them (the landing's giveaways button reads the Facebook link from
            // giftGuideConstants.ts, which sponsorPage.ts imports too). Their own group, ranked like public-page-reads so it
            // still wins them from the signed-in groups (admin's sponsors page reads them too). It imports only
            // public-page-reads (giftGuideConstants), never the reverse, so the two chunks form no cycle. Measured 11-22
            // (critical-path.mjs, local build): /gift-guides/:slug 360,281 -> 313,771 B gz (312,159 on train f), since
            // lib/sponsor/api's own imports (the supabase chunk, home-shared-db) left the guides' path with it; /sponsor
            // 262,175 -> 262,629 B. 12-3: lib/sponsor/prizeText (the lineup's prize text, import-free, split out of
            // components/sponsor/Sections.tsx) joins them, as the page's own read.
            {
              name: "sponsor-page-reads",
              // 12-16 (FTU train): lib/sponsor/lineup (the lineup data, split out of Sections.tsx for the size ratchet) joins them.
              test: /[\\/]src[\\/](lib[\\/]sponsor[\\/](api|dates|placeholders|prizeText|lineup)|content[\\/]sponsorPage)\.ts$/,
              priority: 16.7 /* = public-page-reads (written apart so that group's @mutate find stays unique) */,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as public-page-reads */,
            },
            // The two modules giftGuideFun1120 (public-page-reads) imports, both import-free: the finder's lists and the
            // price bands. Left to the bundler they joined the gift guides' catalog chunk, which itself imports
            // public-page-reads (the covers' hashes, the fun tools' names); once the fun pages and /shop-small shared the
            // guides' menu (holiday audit 1121 #13 / #73) the two chunks imported each other and whichever loaded second
            // read the other's exports as undefined: /gift-guides, Swipe, the planner and Secret Santa all stopped at
            // "Loading…" in a vite build (measured 2026-11-21). A chunk with no imports cannot be part of a cycle.
            {
              name: "gift-guide-leaf",
              test: /[\\/]src[\\/]content[\\/](giftGuideExtras1120|giftPickBand)\.ts$/,
              priority: 16.8,
              minSize: 0,
              includeDependenciesRecursively: false /* both modules are import-free */,
            },
            {
              name: "signed-in-chrome",
              test: /[\\/]src[\\/](lib[\\/](capturedPayment|consent|helprTasks[\\/]online|helprTasks[\\/]onlineHandoff)\.ts|lib[\\/]ownBottomBar\.ts|hooks[\\/](useInstantQuery\.ts|use-mobile\.tsx))$/,
              priority: 16.5, // above signed-in-deep (16)
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-deep */,
            },
            {
              name: "signed-in-deep",
              test: (id: string) => signedInDeep.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 16,
              minSize: 0,
              // As signed-in-shared below (no trailing comma: that group's @mutate
              // in src/test/bootReach.test.ts matches its own line).
              includeDependenciesRecursively: false
            },
            // The signed-in first-screen code /home never runs (bootReach.mjs
            // signedInSplit homeOff: the job lists', Messages', You's and Post a
            // job's). It rode in signed-in-shared, so every signed-in visitor's
            // Home downloaded it (AUD31-60/66). Those screens fetch this chunk
            // beside signed-in-shared, in the same round; Home does not fetch it.
            // src/test/homeSkipsOtherScreensCode.test.ts reads the built graph.
            // The signed-in-pages modules the Declutter item page reaches (declutterItemSplit itemPages, B67).
            // The signed-in-pages modules Profile's first screen reaches (bootReach.mjs profileFirstScreenModules, B90):
            // their own chunk, so /profile (Money, Notifications) fetches neither signed-in-pages nor, through it,
            // declutter-item-pages. Above both so it wins its modules from them.
            {
              name: "profile-first-screen",
              test: (id: string) => profileFirstScreen.has(id.split("?")[0].replace(/\\/g, "/")),
              priority: 15.8, // above declutter-item-pages (15.7) and signed-in-pages (15.5)
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The few of those the other big signed-in pages also run (profileFirstScreenModules `shared`): a tiny chunk.
            // Short name on purpose: each chunk an entry route reaches is named once in the entry (budget 5.0 KB gz).
            // Not in signed-in-chrome: App mounts that beside Home too, and there they cost Home ~0.1 s (B90 lab).
            // Builder 2 (11-11, Q178): the push module (30 KB source) on its own. In "leaves" (a Profile first-screen leaf)
            // every route that needed any other leaf (the item page, Selling: lifecycle errors, openExternalUrl) downloaded it.
            {
              name: "native-push",
              test: /[\\/]src[\\/](lib[\\/](nativePush|deepLinkRouter)\.ts|components[\\/]NativePushSetup\.tsx)$/,
              // Q2705 pass 3: with deepLinkRouter (only nativePush imports it; /jobs' feed reached it through nativePush,
              // and alone in signed-in-deep it made this chunk import that one). Above signed-in-deep (16). Once /jobs' feed stopped importing it, no first screen reaches
              // it, so signedInSplit counts it as deep; at 15.9 it fell into signed-in-deep and every lazy import of it
              // (sign-out, the Notify tap) preloaded that chunk's 77 files. Measured: 16.7 still lost to signed-in-deep
              // (the build acts as if only the whole number counts, the earlier group winning a tie); 18 wins.
              priority: 18,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // 11-18 train (Q178): the payout words Profile's Earnings tab and Declutter's sale cards share. In signed-in-deep
            // they put that whole chunk and its closure (declutter-first-screen, browse-first-screen, rentals, sponsorPage...)
            // on /profile?tab=earnings: 368 -> 576 KB gz, 5 -> 6 rounds. Their one dependency (formatPrice) has its own
            // price-words chunk below. Above 16 for the reason native-push gives above:
            // signed-in-deep (16) wins anything lower.
            {
              name: "payout-words",
              test: /[\\/]src[\\/]lib[\\/]declutter[\\/]payoutWords\.ts$/,
              priority: 19, // above signed-in-deep (16); 19, not 18, so jobsFirstScreen's @mutate on native-push stays unique
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // formatPrice (11-18 train, Q178): the dependency-free price words distance.ts and payoutWords share, on its own
            // (~0.1 KB gz). Left to the bundler (or in leaves at 15.8) it fell into declutter-first-screen, and payout-words
            // then imported that chunk (Earnings 367 -> 450 KB gz, 5 -> 6 rounds).
            {
              name: "price-words",
              test: /[\\/](src[\\/]lib[\\/]declutter[\\/]formatPrice|supabase[\\/]functions[\\/]_shared[\\/]money)\.ts$/,
              priority: 19, // above every group that wanted it (signed-in-deep 16, declutter-first-screen)
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // usePayoutChecking (DEC-287, land #5157, Q178): the "Stripe is checking your bank" hook You › Money's Earnings
            // tab and Declutter's sale cards share. Only Declutter's first screens reach it statically, so bootReach files it
            // under declutterOnly, and in declutter-first-screen (17) it put that chunk and its closure (decl-item-first,
            // the Selling and Declutter words, ~45 KB gz) on /profile?tab=earnings. Above 17 for the reason payout-words gives.
            {
              name: "payout-checking",
              test: /[\\/]src[\\/]hooks[\\/]usePayoutChecking\.ts$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The Declutter sale payout reads (salePayouts.ts, land #5157, Q178): You › Money's reads, Home's sale tile
            // (a lazy import in homeMoney.ts) and Declutter's sale cards share them. Once Profile's first screen stopped
            // importing useEarningsData, bootReach filed the module under signed-in-deep, so the Earnings tab took that
            // whole chunk and its closure (/profile?tab=earnings 379 -> 620 KB gz, 5 -> 6 rounds, CI 47675819473), and
            // Home's lazy import of it carried that chunk's preload list (the same build: MoneyTilesLoading, on /home's
            // path, 3.38 -> 4.37 KB gz with no source change).
            {
              name: "sale-payouts",
              test: /[\\/]src[\\/]lib[\\/]declutter[\\/]salePayouts\.ts$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Its payout row read (payoutReads.ts, same train): Declutter's item first screen and the sale payout reads
            // share it. With salePayouts off Profile's first screen, bootReach filed it under decl-item-first, and
            // sale-payouts then imported that chunk and its closure (/profile?tab=earnings 428 KB gz, 6 rounds, CI
            // 47676198813). Its own chunk; its two imports (the Supabase client, supabaseResult) stay where they are.
            {
              name: "payout-reads",
              test: /[\\/]src[\\/]lib[\\/]declutter[\\/](?:payoutReads|openProblemOrders)\.ts$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The push ask's modules (land #5157, Q178), off boot since SessionManager mounts WebPushHooks from its own
            // chunk. Unpinned, bootReach filed the job-action event module (useNotificationPermissionPrompt) under
            // declutter-item-pages, so the apply flow put that whole chunk and signed-in-shared on /jobs (314 -> 362 KB gz,
            // CI 47681205584), and pushNotifications' new home grew every preload list naming it (home-shared-db 4.86 ->
            // 6.01 KB gz, same modules). Three small chunks: the event (the apply flow, Declutter and the post flow raise
            // it), the push support checks (the panel and nativePush read them), and the ask itself (WebPushHooks and the
            // SMS prompt). Their imports are boot modules, so each is the module(s) alone.
            {
              name: "push-event",
              test: /[\\/]src[\\/]hooks[\\/]useNotificationPermissionPrompt\.ts$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "push-support",
              test: /[\\/]src[\\/]lib[\\/]pushNotifications\.ts$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "push-ask",
              test: /[\\/]src[\\/]((hooks[\\/]useWebPush|lib[\\/]pushPermissionNudge|lib[\\/]webPushSupport)\.ts|components[\\/]WebPushHooks\.tsx)$/,
              priority: 19,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q2705 pass 2 (11-17): the leaves signed-in /jobs' Browse screen runs (the apply flow's lifecycle errors and
            // online check, jobLinkRef, deepLinkRouter...). In leaves, /jobs also downloaded the next-step line, celebrate
            // and the payout reads, and through NextStep's import the whole signed-in-shared chunk (20.6 KB gz).
            {
              name: "jobs-leaves",
              test: (id: string) => (profileSharedLeaves.has(norm(id)) && jobsReach.has(norm(id)))
                // storageCacheControl / storageExt (12-17 jobs train, Q178): JOB-163 took the apply sheet's dead upload out of
                // useApplyFlow, so /jobs no longer reaches them. They fell into leaves, and the Declutter first screens'
                // static import put leaves (+5.2 KB gz) on /declutter. Here, a chunk those screens already fetch, as on main.
                || /[\\/]src[\\/]lib[\\/](storageCacheControl|storageExt)\.ts$/.test(id.split("?")[0]),
              priority: 15.85, // above leaves (15.8); native-push sits at 18
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Three small modules that fell into signed-in-deep on the 12-17 jobs train (Q178), each its own chunk, ranked above
            // signed-in-deep (16) at gift-purchases' 20 (src/test/earningsSkipsSignedInDeep.test.ts):
            // - uploadTypes: the JOB-163 cut above left no first screen reaching it, and the rentals reads Home loads
            //   lazily then pulled signed-in-deep's whole closure into Home's preload list.
            // - celebrate: the first-post confetti moved from useJobSubmit to PaymentSuccess, so no first screen reaches it,
            //   and EarningsTab's milestones (useHelperMilestones) put signed-in-deep and its closure on
            //   /profile?tab=earnings (+299 KB gz, 7 rounds).
            // - taxWords: the payouts CSV left earningsTabHelpers (Home's money tiles read that file), so its sales tax
            //   note now rides only the Money tab's CSV and the earnings export.
            {
              name: "upload-types",
              test: /[\\/]src[\\/]lib[\\/]uploadTypes\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "celebrate",
              test: /[\\/]src[\\/]lib[\\/]celebrate\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "tax-words",
              test: /[\\/]src[\\/]lib[\\/]taxWords\.ts$/,
              priority: 20,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // FTU train 12-16 (Q178): the spendable-gift-cards read, which Money's balance row (MoneyBalances) added to
            // EarningsTab's reach. In leaves it rode onto plain /profile (+0.6 KB gz over the band); left to the bundler it
            // went into declutter-item-pages and pulled that onto /profile?tab=earnings. It rides alone.
            {
              name: "gift-cards-read",
              test: /[\\/]src[\\/]hooks[\\/]useSpendableGiftCards\.ts$/,
              priority: 15.9,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "leaves",
              // NextStep and jobNextStep (owner 11-01, the shared next-step line): the job page, Messages and Declutter's
              // cards share them, so on their own they were two more chunks named in the entry (5.3 KB gz, over its band).
              test: (id: string) => profileSharedLeaves.has(id.split("?")[0].replace(/\\/g, "/")) || /[\\/]src[\\/]components[\\/](ui[\\/]NextStep\.tsx|tracker[\\/]jobNextStep\.ts)$/.test(id.split("?")[0])
                // nextLineCode (F260q, 11-12): dependency-free codes jobNextStep and jobProgressState share; left to the bundler
                // it rode jobProgressState's chunk, so jobNextStep pulled all of that onto /jobs, the item page, /profile and
                // Declutter (+11 KB gz each, Q178).
                || /[\\/]src[\\/]components[\\/]tracker[\\/]nextLineCode\.ts$/.test(id.split("?")[0])
                // payoutAccountReady (11-11, Q178): one dependency-free check the Declutter Selling cards and the job
                // payout notices share; in signed-in-pages it put that whole chunk on /declutter?tab=selling (+18 KB gz).
                || /[\\/]src[\\/]lib[\\/]payoutAccountReady\.ts$/.test(id.split("?")[0])
                // usePageRestored (12-03 train, Q178): a dependency-free hook Declutter's Buying trades and Post a Job's
                // checkout hand-off share (JOB-096); in signed-in-pages it put that chunk, signed-in-dock and shared-late
                // on /declutter?tab=buying (555 -> 589 KB gz).
                || /[\\/]src[\\/]hooks[\\/]usePageRestored\.ts$/.test(id.split("?")[0]),
              priority: 15.8,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q654/Q1158 (B41, 11-03): the declutter-item-pages modules the rest of signed-in-pages also runs (bootReach.mjs
            // declutterItemSplit itemShared: the job lists' error copy, offer clock, upload helpers). In that chunk they
            // put Declutter's api and seller tools on signed-in /jobs' first round (lab, 375). Above it (15.7), below
            // profile-first-screen and leaves (15.8), which keep the few Profile shares. Short name: the entry names it.
            {
              name: "item-shared",
              test: (id: string) => declutterItemShared.has(id.split("?")[0].replace(/\\/g, "/")),
              priority: 15.75,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "declutter-item-pages",
              // + useMarkTalkRead (0.2 KB gz; the order and handover chats share it, and it reads talkRead.ts, already
              // here): on its own it was one more chunk named in the entry, 5.3 KB gz, over its band (L32, 11-01).
              // + the order chat's reads (lib/declutter/orderTalk.ts) and the time wheel's useWheelStep (L46, 11-02): in
              // signed-in-pages they were the only reason Selling's trade cards (DeclutterOrderTalk, and the problem
              // form's TimePickerWheel) put that whole chunk and signed-in-dock (~23 KB gz) on /declutter?tab=selling.
              // Every other page that imports them already reaches this chunk through signed-in-pages.
              test: (id: string) => declutterItemPages.has(id.split("?")[0].replace(/\\/g, "/")) || ITEM_PAGES_PINNED_RE.test(id.split("?")[0]),
              minShareCount: 2,
              priority: 15.7,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q1158 (11-06): the signed-in-pages modules /jobs' Browse screen reaches (bootReach.mjs
            // jobsBrowseFirstScreenModules: the save toast, useJobRef, the keyboard inset, the apply flow's checks). In
            // signed-in-pages they put that whole chunk and signed-in-late on a cold /jobs before its first job card.
            // Above signed-in-pages, below declutter-item-pages (15.7), which keeps what the item page shares.
            {
              name: "jobs-browse",
              test: (id: string) => jobsBrowseFirstScreen.has(id.split("?")[0].replace(/\\/g, "/")),
              priority: 15.6,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // SPQ-03 (12-30): the part of signed-in-pages the job page runs (its clocks, crew and money words, the photo picker).
            // The rest is Messages', Post a job's and quotes', and brought Post a job's words along (33 KB gz in all).
            {
              name: "job-page-bits",
              test: (id: string) => jobPageReach.has(norm(id)) && homeOff.has(norm(id)),
              minShareCount: 2,
              priority: 15.5 /* = signed-in-pages, listed first so it wins its modules */,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "signed-in-pages",
              test: (id: string) => homeOff.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 15.5,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // The signed-in shared code Home's PAGE never runs, only the every-page roots App mounts lazily beside it
            // (bootReach.mjs signedInSplit homeLate: MobileNav's unread counts and message previews, Legal's data
            // export, ...). Those load after Home's first paint, so it left Home's first round (B79, 11-01); the
            // every-page roots fetch it beside signed-in-shared. src/test/homeSkipsOtherScreensCode.test.ts.
            // Q2705 pass 2 (11-17): the dock code signed-in /jobs' Browse screen also runs (needsYouStore, userBlocks). In
            // signed-in-dock they put the dock's unread and archived conversation code (~3 KB gz) on /jobs' first round.
            {
              name: "jobs-dock",
              test: (id: string) => homeLate.has(norm(id)) && dockSet.has(norm(id)) && jobsReach.has(norm(id)),
              minShareCount: 2,
              priority: 15.35,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "signed-in-dock",
              test: (id: string) => homeLate.has(norm(id)) && dockSet.has(norm(id)),
              minShareCount: 2,
              priority: 15.3,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            {
              name: "signed-in-late",
              test: (id: string) => homeLate.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 15.2,
              minSize: 0,
              includeDependenciesRecursively: false
            },
            // Q2705 pass 2 (11-17): the part of signed-in-shared signed-in /jobs' Browse screen runs. In one chunk, /jobs
            // downloaded the rest too (Profile's tab reads, poster spend, Declutter to-dos, the share sheet: ~33 KB raw).
            // Home and the other screens fetch this beside signed-in-shared, in the same round.
            // Land #5225 (12-09): and the per-user realtime channel (REALTIME_BUS). /jobs' Browse reached it through
            // useRealtimePush until Q4-61 dropped that hook's page pop-up; without it the channel fell into signed-in-shared,
            // and /admin (its alert badges and bell bind the channel) fetched that whole chunk and browse-home-shared behind
            // it: 286 -> 324 KB gz over its critical-path budget. In a chunk of its own it cost /home a chunk more (294.7 KB,
            // over by rounding). Here it rides where it rode on main. src/test/adminMoneyFirstScreenCuts.test.ts.
            {
              name: "jobs-signed-in",
              test: (id: string) => signedInOnly.has(norm(id)) && (jobsReach.has(norm(id)) || REALTIME_BUS.test(norm(id))),
              minShareCount: 2,
              priority: 15.05,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as in signed-in-shared */,
            },
            // FTU train (12-17): the part of signed-in-shared /home's first screen never runs (its to-do derivation's
            // Declutter to-dos and tabs, status words, tips, the share text: ~15 KB raw). /home downloaded it all on its
            // critical path; the derivation's lazy load and the screens that run it fetch it beside signed-in-shared.
            {
              name: "signed-in-shared-away",
              test: (id: string) => signedInOnly.has(norm(id)) && !homeFirstPaintSet.has(norm(id)) && !jobsReach.has(norm(id)),
              minShareCount: 2,
              priority: 15.01,
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as in signed-in-shared */,
            },
            {
              name: "signed-in-shared",
              test: (id: string) => signedInOnly.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 15,
              minSize: 0,
              // Without this rolldown also captures every module these ones import
              // (utils, the Supabase client, react-router, ...), and the chunk
              // then holds boot code too, so boot imports it and nothing moves.
              includeDependenciesRecursively: false,
            },
            // Shared code a public cold load reaches only through guest /browse (bootReach.mjs
            // guestBrowseOnlyModules: its map, filters and job-card helpers, shared with signed-in
            // pages). It rode in app-shared, so /posts, /, /login and /signup each downloaded it
            // (LEAD-POSTS-BOOT-SHRINK, 10-31). Above app-shared's priority so it wins those modules.
            {
              name: "dialog-primitives",
              test: (id: string) => DIALOG_PRIMITIVES.test(id) || DECLUTTER_CATEGORY_ICONS.test(id),
              priority: 13,
              minSize: 0,
              includeDependenciesRecursively: false /* the primitives alone */,
            },
            // Builder 2, 11-14: pull-to-refresh (see BROWSE_GROUP_SKIPS). In shared-late the hook put 0.3 KB gz on `/`'s
            // critical path (207 KB against 206.9); alone it reaches only the screens that pull.
            {
              name: "pull-to-refresh",
              test: PULL_TO_REFRESH,
              priority: 13,
              minSize: 0,
              includeDependenciesRecursively: false /* the two modules alone */,
            },
            // Q2705 pass 3 (11-17): the part of browse-first-screen signed-in /jobs never runs (guest /browse's route
            // skeleton, its section switch and filter chips). In one chunk every cold /jobs downloaded them too.
            // Guest /browse fetches this beside browse-first-screen, in the same round.
            {
              name: "browse-guest-screen",
              test: (id: string) => browseOnly.has(norm(id)) && !jobsReach.has(norm(id)) && !BROWSE_GROUP_SKIPS.test(id),
              minShareCount: 2,
              priority: 12.05,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in browse-first-screen */,
            },
            // The one piece of /browse's first screen that Declutter's list draws too: in browse-first-screen it made every
            // Declutter visitor download the Jobs page and its words (about 29 KB gz) for one button (2026-12-28).
            {
              name: "remove-filter-chip",
              test: /[\\/]src[\\/]components[\\/]ui[\\/]RemoveFilterChip\.tsx$/,
              minShareCount: 2,
              priority: 12.5,
              minSize: 0,
              includeDependenciesRecursively: false /* the chip alone; its icon and React stay where they are */,
            },
            {
              name: "browse-first-screen",
              // Not the skeleton bone (BROWSE_GROUP_SKIPS): with it here, the /home route skeleton (App.tsx, drawn
              // while Home's chunk resolves) preloaded all of guest /browse's code and its closure on signed-in
              // /home: lab 406 vs 445 KB on the wire through the dock (B86, 11-01). Taking the dialog primitives
              // out too cost /browse 2 KB gz, so they stay.
              test: (id: string) => !BROWSE_GROUP_SKIPS.test(id) && browseOnly.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 12,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // The part of it signed-in Home's first screen also runs (guestBrowseSplit homeShared: the job
            // price, notification panel, location, pull-to-refresh). In browse-first-screen it put the whole
            // of guest /browse's code on /home's critical path (466 KB gz vs 441, 10-31); here /home and
            // /browse fetch it and nothing else does.
            // B51 11-03: the three small modules Home's first draw shares with its lazily loaded derivations (the to-do
            // hook, the tracker's step names, the Helpr step request). Each was its own file, and each file is one
            // more name in the entry's /home preload list (the entry's band is 5376 B gz): one chunk here.
            // SPQ-03 (12-30): the three step rules on their own. The job page draws with them and never runs Home's to-dos.
            {
              name: "step-rules",
              test: /[\\/](src[\\/]components[\\/](tracker[\\/](jobProgressSteps|JobProgress|stepWords)|job-card[\\/]helperStepRequest)|supabase[\\/]functions[\\/]_shared[\\/]stalledCompletion)\.tsx?$/,
              priority: 13,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are */,
            },
            {
              name: "home-derive-leaves",
              test: HOME_DERIVE_LEAVES,
              priority: 12,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are */,
            },
            {
              name: "browse-home-shared",
              test: (id: string) => browseHomeShared.has(id.split("?")[0].replace(/\\/g, "/")),
              minShareCount: 2,
              priority: 12,
              minSize: 0,
              includeDependenciesRecursively: false /* deps stay where they are, as in signed-in-shared */,
            },
            // Shared code (the app-shared directories, and supabase/functions modules the client imports) that
            // neither boot nor Home's first screen runs (B83, 11-01), for example messageScanner,
            // userFacingError, turnstile and the edge copy modules. One chunk,
            // not rolldown's per-share split: that emitted ~40 tiny files and pushed the entry's preload list
            // past its budget (a two-way split by public reach also did, by 8 bytes, whatever the names).
            // Q2705 (Builder 4, 11-09): shared-late's modules that reach the Supabase client (socialAuth, ...), as
            // home-shared-db below: the guest landing runs shared-late's page meta and nothing that reads the database.
            {
              name: "shared-late-db",
              test: (id: string) => lateShared(id) && reachesClient.has(norm(id)),
              minShareCount: 2,
              priority: 10,
              minSize: 0,
              includeDependenciesRecursively: false /* their deps stay put, as in shared-late */,
            },
            // Q2705 pass 2 (11-17): the few shared-late modules signed-in /jobs' Browse screen runs (the search box's
            // keyboard, job categories, the apply flow's error copy, lazyModule). In shared-late they made every cold
            // /jobs download the whole chunk (13.7 KB gz: page meta, sponsor and card-hold copy, message scanner) for
            // ~4 KB raw of it. Not the client reachers (shared-late-db keeps those, so a guest page that runs one of
            // these never imports the client). Above shared-late so it wins them.
            {
              name: "jobs-late",
              test: (id: string) => lateShared(id) && jobsReach.has(norm(id)) && !reachesClient.has(norm(id)),
              minShareCount: 2,
              priority: 10.5,
              minSize: 0,
              includeDependenciesRecursively: false /* their deps stay put, as in shared-late */,
            },
            // The hook that sets a page's title, and /browse's own title: in shared-late the guest Jobs page downloaded
            // every public page's titles, the sign-in errors and the human check to set one title (2026-12-28).
            {
              name: "page-title",
              // guestHasLandingPage: its readers (/browse, the town pages, Page not found) all set a title too.
              test: /[\\/]src[\\/](hooks[\\/]usePageMeta\.ts|lib[\\/](browsePageMeta\.mjs|guestHasLandingPage\.ts))$/,
              minShareCount: 2,
              priority: 18 /* above the signed-in groups, which would take guestHasLandingPage */,
              minSize: 0,
              includeDependenciesRecursively: false /* the two modules alone */,
            },
            {
              name: "shared-late",
              test: lateShared,
              minShareCount: 2,
              priority: 10,
              minSize: 0,
              includeDependenciesRecursively: false /* their deps stay put, as in signed-in-shared */,
            },
            // Q2705/Q2706 slice 4 (Builder 3, 11-04): the shared code Home's first screen runs but boot does not. In
            // app-shared (a boot chunk) its modules that import the Supabase client (useFeature, useActivityData,
            // authSignOut...) put the client, createClient and the 30 KB gz supabase chunk on every page's boot, though
            // no boot module imports the client statically. Its own chunk, the modules alone (their deps stay where
            // they are: with the recursive capture, boot modules they import would ride here and pull it onto boot).
            // Q2705 (Builder 4, 11-09): home-shared's modules that reach the Supabase client, in their own chunk. In one
            // chunk with the rest, a page that runs only client-free ones (the guest landing: i18n, format, dates...)
            // imported the chunk and with it the client and the 29 KB gz supabase chunk. clientReachers is closed
            // under importers, so home-shared never imports this chunk.
            {
              name: "home-shared-db",
              test: (id: string) => SHARED_DIR_RE.test(id) && homeOnly(norm(id)) && reachesClient.has(norm(id)),
              minShareCount: 2,
              priority: 11,
              // Land #5229 (12-09): with the proof-photo signer off Home's reach the group fell under the global
              // minSize (30_000 above), was not formed, and its modules (authSignOut, useFeature...) joined home-shared, which
              // the guest landing imports: the Supabase client went onto Index's first paint (check-deferred-vendors,
              // CI 48437688225). The split is by what a module imports, never by size.
              minSize: 0,
              includeDependenciesRecursively: false /* the modules alone, as in home-shared */,
            },
            {
              name: "home-shared",
              // DEC-606 (12-25): and the Home-only shared code outside those directories (HOME_ONLY_ELSEWHERE): no group
              // named it, so it was written into app-shared and every page's boot carried it.
              test: (id: string) => (SHARED_DIR_RE.test(id) || HOME_ONLY_ELSEWHERE.test(id)) && homeOnly(norm(id)),
              minShareCount: 2,
              priority: 11,
              includeDependenciesRecursively: false /* the home-only modules, not their deps */,
            },
            // Only the shared code boot runs (bootReach.mjs bootModules: the static closure of src/main.tsx)
            // plus what Home's first screen runs (every signed-in visitor lands there; splitting that out cost
            // /home 0.13 s LCP in the lab). With the directory test alone every shared module two chunks import
            // rode here on every page's boot. Build: boot 215 -> 209 KB gz, /home 295 -> 290, /posts 215 -> 209.
            {
              name: "app-shared",
              test: (id: string) => SHARED_DIR_RE.test(id) && bootOrHome(norm(id)),
              minShareCount: 2,
              priority: 10,
            },
          ],
        },
      },
    },
  },
}));
