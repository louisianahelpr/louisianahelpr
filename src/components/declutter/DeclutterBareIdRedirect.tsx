/** A listing id is a UUID; anything else under /declutter/<x> that is not a real page stays Not Found. */
const LISTING_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * FTUD-286: /declutter/<id> (no /item/) was a 404 (Sentry JAVASCRIPT-6C: people type or trim the link). A listing id
 * goes to its item page; the web does the same redirect before the app loads (vercel.json). In the app the path falls
 * to the Not Found route, which asks this first (pages/info/NotFound.tsx): no route of its own, so the boot chunk
 * every page loads does not grow (critical-path budget, 12-12: /admin?kpi-sparkline sat at its band).
 */
export function bareListingPath(pathname: string): string | null {
  const id = /^\/declutter\/([^/]+)\/?$/.exec(pathname)?.[1] ?? "";
  if (LISTING_ID_RE.test(id)) return `/declutter/item/${id}`;
  return null;
}
