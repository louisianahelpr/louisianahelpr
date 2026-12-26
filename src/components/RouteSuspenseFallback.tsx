import { useEffect, useState, type ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";

/** How long a wait stays plain before the mark fades in: the same 600 ms as index.html's boot loader. */
export const ROUTE_WAIT_PLAIN_MS = 600;
/** Two fallbacks this close together (the page's chunk, then its sign-in check) are one wait to the person watching. */
const SAME_WAIT_MS = 400;
/** The wait on screen now (performance.now() clock; 0 = the page load itself), how many fallbacks draw it, and when the last one left. */
const wait = { from: 0, showing: 0, leftAt: 0 };

/** When this fallback's wait began. A cold load's began with the page, under #boot-loader, which React's first commit removes. */
function waitBegan(now: number): number {
  const goesOn = wait.showing > 0 || now - wait.leftAt < SAME_WAIT_MS || !!document.getElementById("boot-loader");
  return goesOn ? wait.from : now;
}

/**
 * The slim loading bar (and, on a page load, the H above it) of a wait that has lasted ROUTE_WAIT_PLAIN_MS. It is drawn
 * with index.html's boot loader's own size, place and timing (.boot-h-mark, .route-wait in index.css), so on a slow
 * phone the loader a visitor is already looking at simply stays until the page is there.
 */
export function RouteWaitMark({ bare = false }: { bare?: boolean }) {
  const [wasWaiting] = useState(() => {
    const now = performance.now();
    return { from: waitBegan(now), ms: now - waitBegan(now) };
  });
  useEffect(() => {
    wait.from = wasWaiting.from;
    wait.showing += 1;
    return () => {
      wait.showing -= 1;
      wait.leftAt = performance.now();
    };
  }, [wasWaiting]);
  return (
    <div
      className="route-wait"
      data-rail-inset
      data-route-wait
      aria-hidden="true"
      style={{ animationDelay: `${Math.round(ROUTE_WAIT_PLAIN_MS - wasWaiting.ms)}ms` }}
    >
      <div className="route-wait-stack">
        {!bare && <div className="boot-h-mark" />}
        <div className="route-wait-bar"><div /></div>
      </div>
    </div>
  );
}

/**
 * Per-route Suspense fallback. Rendered while a lazy() route chunk is
 * resolving — see `lazyRoute()` in `src/App.tsx`.
 *
 * PLAIN PAGE BACKGROUND for a split-second wait (owner decision 2026-09-23,
 * Q201: "Plain background"). It used to draw generic grey bones (a title bar
 * and two big blocks) that matched almost no page's real layout, so a visitor
 * saw one shape and then a different page: the "skeletons are not even the
 * page shape" report. The page's own data skeleton (shaped like that page)
 * takes over once the chunk lands.
 *
 * On a slow phone that wait is 1 to 4 SECONDS (UI-01, audit 12-25: Help, Find
 * a Helpr, Shops, Post a job, Terms, 25 Days and Holidays were plain white
 * between the boot loader and the page), so past ROUTE_WAIT_PLAIN_MS the
 * launch mark shows: RouteWaitMark. No page shape, so nothing to mismatch.
 *
 * - No fill: the region is transparent so the shell and page ground show.
 * - min-h keeps the footer where the page will be, so nothing jumps.
 * - `aria-busy` + a sr-only "Loading…" still announce the wait.
 *
 * `heading`: a route that waits on its own data (/explore, /book/<id>) names itself here, as an sr-only h1, so a
 * screen reader hears which page is opening. A chunk wait passes none: the page behind it brings its own h1.
 */
export const RouteSuspenseFallback = ({ heading }: { heading?: string } = {}) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    className="w-full min-h-[60vh]"
    data-testid="route-suspense-fallback"
  >
    {heading && <h1 className="sr-only">{heading}</h1>}
    <span className="sr-only">{wordInLang("home.loading", "Loading…")}</span>
    <RouteWaitMark />
  </div>
);

/**
 * A route that only forwards (/explore) but must first wait for an answer: the forward draws nothing, and this draws the
 * named wait beside it until the forward leaves the route. The route table reads through it (parseAppRoutes), so the
 * page inside still has to be a pure <Navigate>.
 */
export const RedirectWait = ({ heading, children }: { heading: string; children: ReactNode }) => (
  <>
    {children}
    <RouteSuspenseFallback heading={heading} />
  </>
);

export default RouteSuspenseFallback;
