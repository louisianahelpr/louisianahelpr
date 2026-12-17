import { getPublicSiteUrl } from "@/lib/authRedirects";

/**
 * JOB-119 (audit 12-03): create-payment answers a gift-covered ($0) post with our own
 * `/payment-success?job_id=…&native=1` page, not a Stripe Checkout. Opening that in the in-app browser showed
 * "Taking you to secure checkout" and a Safari flash for a post with no checkout. True when the URL is that page
 * on our own site (or this origin), so the caller routes there in the app instead.
 */
export function isOwnPaymentReturnUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // Not a URL at all: it cannot be our page, so the caller hands it to openExternalUrl as before.
    return false;
  }
  const own = new Set<string>();
  try {
    own.add(new URL(getPublicSiteUrl()).origin);
  } catch {
    // No usable site URL configured: this origin (below) is still checked, and an unknown URL opens as before.
  }
  if (typeof window !== "undefined" && window.location?.origin) own.add(window.location.origin);
  return own.has(parsed.origin) && parsed.pathname === "/payment-success";
}
