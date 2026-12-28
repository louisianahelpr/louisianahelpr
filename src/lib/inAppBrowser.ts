/**
 * 11-07: Facebook, Messenger and Instagram open shared links in their own built-in browser (an embedded web view).
 * Google refuses OAuth sign-in inside embedded web views (its "disallowed_useragent" policy), so "Continue with Google"
 * cannot work there; email sign-up and Apple still do. Matched by the marks these apps put in the user agent
 * (Android Messenger may send only "Orca-Android" or "Messenger", no FBAN/FBAV).
 */
const SOCIAL_IN_APP = /\b(FBAN|FBAV|FB_IAB|FBIOS|FB4A|Instagram|MessengerForiOS|MessengerLiteForiOS|Messenger|Orca-Android)\b/;

export function isSocialInAppBrowser(ua: string | null | undefined = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return SOCIAL_IN_APP.test(ua ?? "");
}

type RealBrowser = { name: "Safari" | "Chrome"; href: string };

/**
 * GRO-01: a link that asks the phone to open this same page in its own browser: iPhone's x-safari-https:, Android's
 * intent: for Chrome. Not proven inside the Facebook app on a real phone yet (2026-12-28), so the page keeps "Copy link"
 * beside it. `source` goes along as utm_source, or the new browser would count the person as having come from nowhere
 * (GRO-05). Null on anything that is not a phone or not https.
 */
export function openInRealBrowser(pageUrl: string, source: string | null, ua: string): RealBrowser | null {
  const url = new URL(pageUrl);
  if (url.protocol !== "https:") return null;
  if (source && source !== "direct" && !url.searchParams.has("utm_source")) url.searchParams.set("utm_source", source);
  const rest = `${url.host}${url.pathname}${url.search}`;
  if (/Android/.test(ua)) return { name: "Chrome", href: `intent://${rest}#Intent;scheme=https;package=com.android.chrome;end` };
  if (/iPhone|iPad|iPod/.test(ua)) return { name: "Safari", href: `x-safari-https://${rest}` };
  return null;
}
