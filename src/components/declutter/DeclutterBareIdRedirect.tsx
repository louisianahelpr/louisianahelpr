import { Navigate, useLocation, useParams } from "react-router-dom";
import { lazy, Suspense } from "react";

const NotFound = lazy(() => import("@/pages/info/NotFound"));

/** A listing id is a UUID; anything else under /declutter/<x> that is not a real page stays Not Found. */
export const LISTING_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * FTUD-286: /declutter/<id> (no /item/) was a 404 (Sentry JAVASCRIPT-6C: people type or trim the link). A listing id
 * goes to its item page; the web does the same redirect before the app loads (vercel.json).
 */
export function DeclutterBareIdRedirect() {
  const { id = "" } = useParams();
  const { search, hash } = useLocation();
  if (LISTING_ID_RE.test(id)) return <Navigate to={`/declutter/item/${id}${search}${hash}`} replace />;
  return <Suspense fallback={null}><NotFound /></Suspense>;
}
export default DeclutterBareIdRedirect;
