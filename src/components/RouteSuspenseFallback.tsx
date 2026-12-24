import type { ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
/**
 * Per-route Suspense fallback. Rendered while a lazy() route chunk is
 * resolving — see `lazyRoute()` in `src/App.tsx`.
 *
 * PLAIN PAGE BACKGROUND, nothing drawn (owner decision 2026-09-23, Q201:
 * "Plain background"). It used to draw generic grey bones (a title bar and
 * two big blocks) that matched almost no page's real layout, so a visitor saw
 * one shape and then a different page: the "skeletons are not even the page
 * shape" report. A chunk wait is usually a split second; the page's own
 * data skeleton (shaped like that page) takes over once the chunk lands.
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
