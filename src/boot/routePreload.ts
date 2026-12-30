/**
 * Start the current route's page chunk on the FIRST network round (Q178).
 *
 * WHY THIS EXISTS. Measured 2026-09-23 (production build, 375, 1.6 Mbps /
 * 150 ms RTT, 4x CPU): the landing's own chunk (Index) was requested LAST, at
 * ~3.9 s, 20 JS request rounds deep. The browser cannot request a lazy route
 * chunk until App.tsx has RUN, and App.tsx cannot run until its whole static
 * import graph (50 chunks, ~356 KB gzip) has downloaded level by level. A
 * preload placed at App.tsx module scope therefore cannot help — it was tried
 * and measured (4492 -> 4502 ms) — because it runs after that same graph.
 *
 * So the ENTRY (src/entry.ts) is now tiny and calls this before it imports the
 * app: the route's chunk and the app's graph are requested side by side, and
 * vite.config.ts `modulePreload.resolveDependencies` hands each dynamic import
 * its full static closure, so neither walks its graph one level per round.
 *
 * RULES FOR THIS FILE. It is part of the entry chunk, so it must stay tiny:
 * import NOTHING from src/lib, src/hooks, src/utils, src/contexts,
 * src/integrations, src/config or src/constants — vite.config.ts's
 * `app-shared` group captures any module there that two chunks share, and one
 * static import of it would drag that whole 137 KB chunk (and Supabase behind
 * it) back into the entry. scripts/perf/critical-path.mjs fails if the entry
 * grows. Only dynamic `import()`s of page chunks belong here.
 *
 * The specifiers must be the SAME ones App.tsx lazy-loads, so both resolve to
 * one module instance: when App renders `<Index />`, its lazy factory finds
 * the chunk already fetched (or in flight) instead of starting it.
 */

/**
 * Same probe as `hasPersistedAuthToken()` in src/lib/persistedAuthToken.ts,
 * copied rather than imported because of the rule above. A signed-in visitor
 * on `/` or `/browse` is redirected to /home by MarketingRedirect, so
 * preloading the guest page for them would spend their bandwidth on a page
 * they will not see.
 */
export const hasToken = (): boolean => {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) return true;
    }
  } catch {
    /* storage blocked: treat as signed out, as the original does */
  }
  return false;
};

// No PageTransition here: App.tsx's PageTransition wrapper no longer suspends
// the page behind framer-motion on a cold load (Q178), so the page chunk is all
// a public route needs.
const protectedRoute = () => import("@/components/ProtectedRoute");
// One loader per page, shared by every route that starts it: each `() => import()` compiles to its own copy of the
// page's preload list in the ENTRY chunk, so a page named by three routes paid for three lists (critical-path
// budget, entry band; train 1, 11-02).
const homeDashboard = () => import("@/pages/home/HomeDashboard");
const login = () => import("@/pages/auth/Login");
const signup = () => import("@/pages/auth/Signup");
const profileRoute = () => import("@/boot/profileRoute");
// B52 (11-03): the Posted / Working lists are JobsSection's lazy chunk; a link that opens on one starts it from here
// (see that file, which keeps the URL test and the lists' preload list out of the entry).
const jobsListRoute = () => import("@/boot/jobsListRoute");
// postJobRoute keeps PostJob's preload list out of the entry (see that file).
const postJobRoute = () => import("@/boot/postJobRoute");
// declutterRoute: /declutter's page, gate and first tab, for members and guests alike (see that file).
const declutterRoute = () => import("@/boot/declutterRoute");
// Q2705 (11-06): a Declutter item page, Help center and the /hire town pages, matched by PATH_PAGE_PATH below;
// pathPageRoute.ts picks the page by path and keeps their preload lists out of the entry.
const pathPageRoute = () => import("@/boot/pathPageRoute");
// The Supabase client a guest's /declutter cards wait on (useAuthReady loads it lazily; see the /declutter row).
const supabaseClient = () => import("@/integrations/supabase/client");

/** Path -> the chunks that route cannot paint without. Exported for tests. */
export const ENTRY_ROUTE_CHUNKS: Record<string, { guest: Array<() => Promise<unknown>>; signedIn: Array<() => Promise<unknown>> }> = {
  "/": {
    guest: [() => import("@/pages/info/Index")],
    signedIn: [homeDashboard, protectedRoute],
  },
  "/browse": {
    guest: [() => import("@/pages/home/DashboardGuest")],
    signedIn: [homeDashboard, protectedRoute],
  },
  "/login": {
    guest: [login],
    signedIn: [login],
  },
  "/signup": {
    guest: [signup],
    signedIn: [signup],
  },
  // profileRoute: Home's bottom tabs on a phone (accountPageChunksFor there).
  "/home": {
    guest: [protectedRoute],
    signedIn: [homeDashboard, protectedRoute, profileRoute],
  },
  // Messages' preload list (103 files) moved to profileRoute's boot chunk (11-10): in the entry it cost every visitor
  // bytes on every load, and after #4297's sponsor chunks the entry stood at 5.4 KB gz, over its 5 KB band. A cold
  // signed-in /messages on the web pays one network round before its chunks start (the app loads them from disk).
  "/messages": {
    guest: [protectedRoute],
    signedIn: [profileRoute, protectedRoute],
  },
  "/jobs": {
    guest: [protectedRoute],
    signedIn: [() => import("@/pages/jobs/JobsSection"), protectedRoute, jobsListRoute],
  },
  "/posts": {
    guest: [protectedRoute],
    signedIn: [() => import("@/pages/posts/PostsPage"), protectedRoute],
  },
  // A guest too: since 11-20 a signed-out visitor starts a post on the same page (UI-06, audit 12-25: 7.3 s to its words).
  "/post-job": {
    guest: [postJobRoute, protectedRoute],
    signedIn: [postJobRoute, protectedRoute],
  },
  // profileRoute keeps Profile's preload list out of the entry (see that file).
  "/profile": {
    guest: [protectedRoute],
    signedIn: [profileRoute, protectedRoute],
  },
  // profileRoute also starts /admin's gate and page together (see accountPageChunksFor there).
  "/admin": {
    guest: [protectedRoute],
    signedIn: [profileRoute, protectedRoute],
  },
  // declutterRoute keeps Declutter's long preload list out of the entry (see that file). A signed-out visitor sees
  // the same page as a guest (DeclutterGuestRoute, BUY-16), so it starts the same chunks (Q2705, 11-07: a guest's
  // page chunks started only once App.tsx had rendered the route, at 4.0 s, and Browse's a round later, at 6.5 s,
  // while the entry fetched Login, a page the guest never saw).
  // A guest's first round carries the Supabase client only, not ProtectedRoute's closure (Q2705, 2026-11-14): its other ~15
  // files (auth shell, footer, logo, icons) shared the throttled link with the HTML-drawn first photos, the LCP, and
  // the page reaches them anyway through DeclutterGuestRoute's own preload list. The client stays here because the
  // first cards wait on it (dropping it too: LCP 3044 -> 2720 ms but the cards 5234 -> 5584 ms). Measured (cwv-lab,
  // guest, 375, Slow 4G + 4x, local build vs prod, 3 runs each): LCP 3044 -> 2928 ms, cards 5234 -> 5206 ms.
  "/declutter": {
    guest: [declutterRoute, supabaseClient],
    signedIn: [declutterRoute, protectedRoute],
  },
};

/**
 * The routes the table above cannot key by exact path, all started by one boot chunk (pathPageRoute.ts):
 * - every /declutter/item/<id> (Q2708, 11-05): an item link, how most guests arrive, starts the gate and the page
 *   beside the app;
 * - /help and every /hire/<service>/<town> (Q2705, 11-06): public pages a guest opens cold from search, the footer or
 *   a support reply; their page chunk waited for App.tsx (/help: frame 3.1 s, topic list 4.9 s live, Slow 4G + 4x).
 *   Not the policy pages (/legal, /rules, ...): measured, Legal already drew with the app (2.8 s), and starting it
 *   here drew it at 3.7 s.
 * - every /jobs/<uuid> (F288a, 11-14): a job link from an email, a push or a share starts the job page beside the app
 *   instead of after it (pathPageRoute.ts).
 * - /gift-guides, every /gift-guides/<slug>, /sponsor and /25days (speed 11-20): their page chunk waited for App.tsx
 *   too (prod, Slow 4G + 4x, 375, guest: /sponsor's first words at 8.3-8.6 s; pathPageRoute.ts).
 * - /holidays, the Holiday Hub (guide speed 1124, speed-1122n S2: 5.7 s, its chunk waited for App.tsx).
 * - /fees, /safety, /support and /helprs (exec review 12-07 E2): their chunk waited for App.tsx, so a cold load drew the
 *   blank route fallback (a white screen) for 0.2-1.4 s on the live site before the page.
 * - /shops (audit 12-25 UI-01): white from 2.9 s to 5.1 s on a slow phone while its chunk waited for App.tsx.
 * - /search and every /u/<handle> (SPQ-02, 2026-12-30): Slow 4G + 4x, 375, guest: SearchPage was asked for at 3.9 s, once
 *   App.tsx and its page lists were in, and arrived at 5.4 s.
 * - the 404 page: api/share.ts marks an unknown address's #root with data-lh-404 (no path pattern can say "unknown").
 * One pattern and one loader: separate rows and loaders put the entry chunk +69 B gz, over its band (lander l108).
 */
const PATH_PAGE_PATH = /^\/(?:declutter\/item\/[^/]+|help|hire\/[^/]+\/[^/]+|jobs\/[0-9a-f-]{36}|gift-guides(?:\/[^/]+)?|sponsor|25days|holidays|fees|safety|support|helprs|shops|search|u\/[^/]+)$/i;

/** Set on every <link rel="modulepreload"> the page preload adds; index.html's watchdog skips them. */
const PAGE_PRELOAD_ATTR = "data-lh-page-preload";

/**
 * Kick off the chunks for `pathname`. Fire-and-forget: a failure here is not
 * handled here — App.tsx's own lazy import of the same module owns the error
 * UI (RouteErrorBoundary / chunkReload), exactly as before.
 *
 * MUST run AFTER the entry has started main.tsx. Vite's preload helper adds
 * one <link rel="modulepreload"> per chunk, synchronously, and never twice for
 * the same file; the links added here are then only this page's OWN chunks
 * (the app's are already in the head), and each is marked PAGE_PRELOAD_ATTR.
 * index.html's boot watchdog reads a failed /assets/*.js <link> before first
 * paint as a stale HTML page (hard reload, then "Helpr couldn't load"); a
 * stale PAGE chunk is not that, so the watchdog skips marked links and the
 * in-app route recovery keeps the case it always had
 * (e2e/journeys/stale-deploy.spec.ts, "cold load with route chunk aborted").
 */
export function preloadEntryRoute(pathname: string): void {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const entry =
    ENTRY_ROUTE_CHUNKS[path] ??
    (PATH_PAGE_PATH.test(path) || document.querySelector("#root[data-lh-404]") ? { guest: [pathPageRoute], signedIn: [pathPageRoute] } : undefined);
  if (!entry) return;
  const before = new Set(document.querySelectorAll('link[rel="modulepreload"]'));
  for (const load of hasToken() ? entry.signedIn : entry.guest) {
    load().catch(() => {
      /* App.tsx's lazy import of the same module owns the failure */
    });
  }
  for (const link of document.querySelectorAll('link[rel="modulepreload"]')) {
    if (!before.has(link)) link.setAttribute(PAGE_PRELOAD_ATTR, "");
  }
}
