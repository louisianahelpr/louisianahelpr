import { Analytics, type BeforeSend } from "@vercel/analytics/react";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { bareAddress, carriesSecretToken, SECRET_ADDRESS_EVENT } from "@/lib/redactInviteToken";
import { SpeedInsightsRouted } from "@/components/SpeedInsightsRouted";
import { MetaPixelRoutes } from "@/components/MetaPixelRoutes";

/**
 * Vercel Web Analytics and Speed Insights, in their own lazy chunk (Q2705, Builder 4, 2026-11-09).
 *
 * Both only inject Vercel's own script tag (/_vercel/insights/script.js, /_vercel/speed-insights/script.js), which
 * loads async anyway, so nothing on screen waits for them. In main.tsx's static graph they were ~2 KB gz of every
 * page's boot download. App.tsx mounts this with React.lazy inside the router (SpeedInsightsRouted reads the route).
 * Speed Insights' web-vitals reads LCP, FCP and CLS from buffered performance entries, so a script injected one chunk
 * later still sees the first paint. Guard: scripts/check-deferred-vendors.mjs (DEFERRED_PACKAGES).
 *
 * The Meta Pixel's route listener rides in the same lazy chunk (owner, 2026-11-22): it too only injects a third-party
 * async script (after load + idle, the website only; src/lib/metaPixel.ts), and here it costs no page's boot anything.
 */
export default function VercelInsights() {
  return (
    <>
      <SpeedInsightsRouted />
      <Analytics beforeSend={redactVercelEvent} />
      <MetaPixelRoutes />
      <ReplayOffOnTokenPages />
    </>
  );
}

/**
 * SEQ-01: a Sentry replay records the page's whole address. A Secret Santa or Homes invite link keeps its token in the
 * path, and in the app it opens without a page load, so a replay already running stops there (errors still report).
 * An event, heard by src/lib/sentry.ts: Sentry is not downloaded only to stop a replay it never started (PD-005).
 */
function ReplayOffOnTokenPages() {
  const { pathname, search, hash } = useLocation();
  const address = pathname + search + hash; // the query too: a signed-out invite sits in /login?redirect=
  useEffect(() => {
    if (carriesSecretToken(address)) window.dispatchEvent(new Event(SECRET_ADDRESS_EVENT));
  }, [address]);
  return null;
}

/**
 * Holiday audit D M5 (11-20): a page view's url never carries a Secret Santa reveal token or a Rentals invite token
 * to Vercel, as PostHog, Sentry, error_logs and analytics_events already redact them. SEQ-01 (12-27): nor any query or
 * fragment at all (a password reset link's token was sent whole). Exported for its test.
 */
export const redactVercelEvent: BeforeSend = (event) => ({ ...event, url: bareAddress(event.url) });
