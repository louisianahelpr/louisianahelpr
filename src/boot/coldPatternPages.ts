/**
 * Cold-load page starts keyed by PATTERN (guide speed 1124, speed-1122n S1-S3), beside App.tsx's exact-path
 * COLD_ROUTE_PAGES. The gift guides (every slug is one page) and the Holiday Hub already start their chunk beside the
 * app (routePreload.ts PATH_PAGE_PATH, pathPageRoute.ts), but App.tsx asked lazy() for it only at the first render, so
 * the route drew its blank fallback first and the page came in as a held retry. App.tsx calls preloadColdPatternPage as
 * it runs, so lazyWithPreload draws the page as itself. Measured in ~/.lh-shots/guide-speed-1124.
 * Imports nothing: App.tsx passes its own lazy pages in. Guard: src/boot/routePreload.publicPages.test.ts.
 */

/** Every gift guide page GiftGuides draws; the fun pages and printables are their own chunks. */
export const COLD_GUIDE_PAGE = /^\/gift-guides(?:\/(?!(?:draw-names|swipe|planner|printables)\/?$)[^/]+)?\/?$/;
/** The Holiday Hub (not its hire page or the legacy redirects). */
export const COLD_HUB_PAGE = /^\/holidays\/?$/;
/** A member's public page (SPQ-02, 2026-12-30). */
export const COLD_PROFILE_PAGE = /^\/u\/[^/]+\/?$/;

/** Start the first row's page whose pattern matches this load's path (none on the server or for other paths). */
export function preloadColdPatternPage(
  rows: ReadonlyArray<readonly [RegExp, { preload: () => void }]>,
  pathname: string | undefined = typeof window === "undefined" ? undefined : window.location.pathname,
): void {
  if (pathname === undefined) return;
  rows.find(([re]) => re.test(pathname))?.[1].preload();
}

/**
 * Cold-load page starts keyed by EXACT path (App.tsx's COLD_ROUTE_PAGES), plus the 404 page. A cold load's own page
 * starts its import as App.tsx runs, so the import has answered before the first render and lazyWithPreload draws the
 * page as itself: no route fallback, no retry for React to hold 500 ms (Builder 2, 11-15; cwv-lab signed-in /jobs,
 * Slow 4G + 4x, 375). The entry has already downloaded the chunk (routePreload.ts), so this only takes the module.
 * Exec review 12-07 E2: /fees, /safety, /support and /helprs drew the blank route fallback (a white screen) first on a
 * cold load, 0.2-1.4 s live. The 404 page has no path to key on: api/share.ts marks an unknown address's #root with
 * data-lh-404, and the entry already started its chunk. Guard: src/lib/lazyWithPreload.test.tsx.
 */
export function preloadColdRoute(
  pages: Readonly<Record<string, { preload: () => void }>>,
  notFound: { preload: () => void },
  pathname: string | undefined = typeof window === "undefined" ? undefined : window.location.pathname,
): void {
  if (pathname === undefined) return;
  pages[pathname.replace(/(.)\/+$/, "$1")]?.preload();
  if (typeof document !== "undefined" && document.querySelector("#root[data-lh-404]")) notFound.preload();
}
