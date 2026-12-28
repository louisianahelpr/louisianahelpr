export const getPublicResetPasswordUrl = () => {
  const publishedUrl = "https://www.louisianahelpr.com";

  return `${publishedUrl}/reset-password`;
};

export const getPublicSiteUrl = () => {
  return "https://www.louisianahelpr.com";
};

/**
 * The https:// URL to hand a third party (Stripe, an OAuth provider) so it can
 * send the user back to where they are standing.
 *
 * MUST NOT be `window.location.href`. Inside the shipped iOS/Android build the
 * page origin is `capacitor://localhost`, and that is not a URL anyone else can
 * resolve: Stripe rejects it outright with `url_invalid` and returns a 400, so
 * the edge function 500s and the user just sees a button that does nothing.
 * That is exactly how Connect onboarding was failing on device (found
 * 2026-08-25) — the tap reached the server, Stripe refused the return_url, and
 * the error never made it anywhere the user could see it.
 *
 * On the web we keep the real href so a preview/staging deploy returns to
 * itself rather than bouncing the user to production. On native there is no
 * meaningful current origin, so we rebuild the same path against the canonical
 * site — the universal-link domain, which routes back into the app.
 */
/**
 * The origin to build links that must resolve OFF this device — verification
 * emails, OAuth returns, invite links, share sheets.
 *
 * Same reason as getPublicReturnUrl: on native the origin is
 * `capacitor://localhost`, which is meaningless to an email client, an OAuth
 * provider, or whoever you just sent an invite to. Web keeps its real origin so
 * preview deploys stay self-contained.
 */
export const getPublicOrigin = (): string => {
  if (typeof window === "undefined") return getPublicSiteUrl();
  return window.location.protocol.startsWith("http")
    ? window.location.origin
    : getPublicSiteUrl();
};

/**
 * FTU-1572: true inside the shipped app. Capacitor's own isNativePlatform() is the test (Android serves the app from
 * https://localhost, so the page protocol alone misses it); a non-http origin (iOS capacitor://) counts too, in case
 * the Capacitor global is not there yet. Read at call time, so it never goes stale.
 */
export const isInNativeApp = (): boolean => {
  if (typeof window === "undefined") return false;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.isNativePlatform?.() === true || !window.location.protocol.startsWith("http");
};

/**
 * FTU-1572: a phone's web browser (iPhone, iPad or Android), not the app. Only there can the "Open the app" link on
 * /signup-pending open the app; on a computer it does nothing, so the page goes on into the website instead.
 */
export const isPhoneBrowser = (): boolean => {
  if (typeof navigator === "undefined" || isInNativeApp()) return false;
  const ua = navigator.userAgent || "";
  // iPadOS 13+ says it is a Mac; a touch screen tells them apart (same test as webPushSupport.ts).
  return /iPhone|iPad|iPod|Android/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
};

/**
 * Where the signup-confirmation link lands: `/signup-pending`, the 3-step
 * "Check Your Email" page. It is public (no ProtectedRoute to bounce a
 * still-arriving session to /login), supabase-js consumes the session in the
 * URL fragment on load, and the page's poll then sends the confirmed user
 * into the app. ONE definition for Signup's first email and every resend
 * (Q193: it was `/account-pending`, a screen that no longer exists).
 * Q2496: `jobId`, the job a guest came for, rides along as `?job=` (the email
 * hook copies it into the confirm link), because the job intent in this
 * browser's storage is gone when the email is opened in another browser.
 */
export const getSignupConfirmRedirect = (jobId: string | null = null, itemId: string | null = null,
  resume: "post" | "sell" | null = null): string => {
  // 11-07: the Declutter item a guest came for rides along as `?item=` the same way (the hook copies a uuid only).
  const q = new URLSearchParams();
  if (jobId) q.set("job", jobId);
  if (itemId) q.set("item", itemId);
  // FTU-0141: a guest's kept job post or listing (peekSignupResume), so the link opened elsewhere opens its screen.
  if (resume) q.set("resume", resume);
  // FTU-1572: a sign-up made in the app says so, so the page the email opens in the phone's browser can send the new
  // member back to the app instead of on into the website.
  if (isInNativeApp()) q.set("from", "app");
  const qs = q.toString();
  return `${getPublicOrigin()}/signup-pending${qs ? `?${qs}` : ""}`;
};

export const getPublicReturnUrl = (): string => {
  if (typeof window === "undefined") return getPublicSiteUrl();

  const isCapacitorOrigin = !window.location.protocol.startsWith("http");
  if (!isCapacitorOrigin) return window.location.href;

  // NB-001: every caller hands this to Stripe Connect, which opens in the
  // in-app sheet. Tag it like buildRedirectUrl tags Checkout returns, so the
  // page Stripe lands on bounces back into the app (nativeReturnBounce.ts).
  const url = new URL(`${getPublicSiteUrl()}${window.location.pathname}${window.location.search}`);
  url.searchParams.set("native", "1"); // NB-001 native return tag
  return url.toString();
};

/**
 * FTU-1447: where a Stripe payout setup started away from Money sends the member back: You > Money
 * (/profile?tab=earnings). That page reads ?connect=success / ?connect=refresh (ConnectReturnBanner), says what
 * happened, names the button to tap, and strips the param. The job card, the "You're hired" prompt and the Declutter
 * delivery screens have no such line, so a Helpr who came back there (or whose link ran out) heard nothing.
 * Web keeps its own origin (a preview deploy returns to itself); native uses the site and the NB-001 `native=1` tag.
 */
const MONEY_PATH = "/profile?tab=earnings";
export const getMoneyReturnUrl = (): string => {
  if (typeof window === "undefined") return `${getPublicSiteUrl()}${MONEY_PATH}`;
  // eslint-disable-next-line no-restricted-syntax -- only on http(s): a web origin Stripe accepts (never capacitor://), as getPublicReturnUrl does with href
  if (window.location.protocol.startsWith("http")) return `${window.location.origin}${MONEY_PATH}`;
  const url = new URL(`${getPublicSiteUrl()}${MONEY_PATH}`);
  url.searchParams.set("native", "1"); // NB-001: the Money URL carries the native tag too
  return url.toString();
};

/**
 * Sanitize a post-login `?redirect=` target. Returns the path only when it
 * is a safe SAME-ORIGIN relative path — guarding against open-redirect
 * attacks where a crafted `?redirect=https://evil.com` or `//evil.com`
 * would bounce an authenticated user off-site. Anything that isn't a single
 * leading-slash relative path (no scheme, no protocol-relative `//`, no
 * backslash trick) is rejected and the caller should fall back to its
 * default destination.
 */
export const safeInternalRedirect = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    // Silent by design: a redirect target that will not even decode is
    // rejected, and the caller falls back to its default destination. This is
    // the reject branch of a SECURITY check — refusing is the whole point, and
    // hostile input is not an error worth paging anyone about.
    return null;
  }
  // A target that already reads as a path is handed on AS IT IS. `?redirect=` was decoded once when it was read from the
  // address; handing on the second decode broke what it carried: "black & decker" came back as "black", and "100% cotton"
  // no longer decoded at all. The second decode is still what every check below looks at in the path, so an encoded
  // "//host" or "/login" is refused as before.
  const asIs = raw.startsWith("/");
  if (asIs) value = `${value.split(/[?#]/)[0]}${/[?#].*$/s.exec(raw)?.[0] ?? ""}`;
  // Tab / newline / NUL and other C0 controls are STRIPPED by the URL parser
  // before a browser resolves a location, so `"/\t/evil.com"` becomes
  // `"//evil.com"` — a protocol-relative URL — after the prefix checks below
  // have already waved it through. Reject anything carrying a control
  // character outright rather than trying to normalize it. Space (0x20) goes
  // with them: leading/trailing spaces are trimmed by the same parser, and no
  // route in this app has one in its path, so there is nothing to lose.
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return null;
  }
  // Must be a relative path anchored at root, and NOT a protocol-relative
  // (`//host`) or backslash (`/\host`) URL that browsers treat as absolute.
  if (!value.startsWith("/")) return null;
  if (value.startsWith("//") || value.startsWith("/\\")) return null;
  // Belt-and-braces: a same-origin path has no scheme. Anything with a colon
  // before the first `?`/`#` is not a path we recognize.
  if (/^[^?#]*:/.test(value)) return null;
  // Never loop a user back onto an auth screen.
  if (/^\/(login|signup|forgot-password|reset-password)\b/.test(value)) return null;
  return asIs ? raw : value;
};