/**
 * A Rentals invite link (/rentals/invite/<token>) lets whoever holds it join as
 * the tenant for 14 days, and a Secret Santa reveal link opens that person's match,
 * so neither token ever leaves the device in analytics or error reports (lh-authz-rls review of 3e84eea25, #5; re-review N1, N2).
 * PostHog's sanitize_properties, Sentry's beforeSend/beforeBreadcrumb, our
 * error_logs.url (errorLogger) and analytics_events.url (analytics) run every
 * URL through this. Pure.
 */
// Literal or URL-encoded (a signed-out open redirects to /login?redirect=%2Frentals%2Finvite%2F<token>).
// A Secret Santa reveal link (/gift-guides/secret-santa/<code>/<token>, 20261120062334) opens that person's match and
// lets its holder change their wish list until the group expires (security review of #4791, item 2): its token goes too.
const PATH_TOKEN = /((?:\/|%2F)(?:rentals(?:\/|%2F)invite|gift-guides(?:\/|%2F)secret-santa(?:\/|%2F)[a-f0-9]{10})(?:\/|%2F))[^/?#&%\s"'\\]+/gi;

/**
 * SEQ-01 (12-27): a one-time token or signed value carried as a parameter: password reset and sign-up confirm
 * (token_hash, token), a gift card claim (claim), an unsubscribe link (e, sig), and a sign-in that comes back from
 * Supabase (code, access_token, refresh_token: any name with "token" in it). In a query or a fragment, literal or encoded any number of times (a
 * signed-out open nests the whole address inside /login?redirect=).
 */
const SECRET_PARAM = /((?:[?&#]|%(?:25)*(?:3F|26|23))(?:\w*token\w*|code|claim|e|sig)(?:=|%(?:25)*3D))(?!\[redacted)(?:(?!%(?:25)*2[36])[^&#\s"'<>\\])+/gi;

export function redactInviteToken<T>(value: T): T {
  if (typeof value !== "string") return value;
  return value.replace(PATH_TOKEN, "$1[redacted]").replace(SECRET_PARAM, "$1[redacted]") as T;
}

/** The window event for "this page's own address is a secret": VercelInsights.tsx says it, sentry.ts stops a replay. */
export const SECRET_ADDRESS_EVENT = "helpr:secret-address";

/** True when this address (path, query or fragment, literal or encoded) holds a token of any kind above. */
export function carriesSecretToken(url: string): boolean {
  return redactInviteToken(url) !== url;
}

/**
 * An address as an outside service may have it: no query and no fragment, and no token in its path (SEQ-01). A query
 * can hold a token, an email or where a sign-in was headed, and a new parameter must not have to be remembered here.
 */
export function bareAddress(url: string): string {
  return redactInviteToken(url.replace(/[?#].*$/s, ""));
}
