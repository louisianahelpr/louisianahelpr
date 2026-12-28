// Native-only initialization — runs once at app boot.
// Sets the iOS/Android status bar style and platform attributes. It does NOT
// hide the splash screen — that is done from src/main.tsx on the frame after
// React's first paint (see the NOTE beside the SplashScreen import below).
//
import { loadModule } from "./loadModule";
// Safe on web: every call is wrapped in a try/catch and no-ops if the
// plugin isn't available (i.e. you're in a browser).

import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";

export const isNativePlatform =
  typeof window !== "undefined" &&
  (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

/** The native iOS app (a genuine platform rule, not layout: Apple's pre-permission guideline 5.1.1(iv)). */
export const isNativeIos =
  isNativePlatform && (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === "ios";

// Tag <html> with the runtime platform so CSS can diverge a handful of
// color tokens between the native iOS WebView (Display-P3 wide gamut,
// where saturated accents pop harder and cool near-whites read warmer)
// and desktop web (sRGB). Set at module import — before createRoot — so
// the `html[data-platform="ios"]` overrides apply on the very first paint
// with no flash. Web stays `data-platform="web"` (no overrides = base
// :root tokens). See the `html[data-platform="ios"]` block in index.css.
if (typeof document !== "undefined") {
  const platform =
    (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() ??
    "web";
  document.documentElement.setAttribute("data-platform", platform);
}

export async function initNative() {
  if (!isNativePlatform) return;

  // Pinch-zoom off — NATIVE ONLY.
  //
  // A packaged app that zooms doesn't read as an app: the whole UI scales,
  // the fixed nav dock and headers scale with it, and there is no obvious way
  // back to 100%. No native iOS app does this.
  //
  // Deliberately NOT done in index.html's viewport tag, because that tag also
  // serves the website, and `user-scalable=no` there would break WCAG 1.4.4
  // (text must reach 200%). A low-vision visitor on louisianahelpr.com keeps
  // full zoom; only the WKWebView shell loses it.
  //
  // This is the narrow "true native capability" exception to the rule that the
  // phone website and the app are one surface — it changes no layout, no nav
  // and no behaviour, only whether the OS gesture is allowed.
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport) {
    viewport.setAttribute(
      "content",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, " +
        "viewport-fit=cover, interactive-widget=resizes-content",
    );
  }

  // IPH-04: Terms, Rules, Privacy and every other new-window link to our own pages open over the screen, in the
  // in-app browser (iOS drops them silently otherwise). Not awaited: it must not wait on the bridge calls below.
  void loadModule(() => import("./ownPageLinks"))
    .then((m) => m?.openOwnPagesInApp())
    .catch((err: unknown) => console.warn("[links] could not load the in-app page links", err));

  // IPH-07: pop-ups move up with the keyboard. The same: not awaited.
  void loadModule(() => import("./popupKeyboard"))
    .then((m) => m?.keepPopupsAboveKeyboard())
    .catch((err: unknown) => console.warn("[keyboard] pop-ups will not move with it", err));

  await clearNativeWebCaches();

  // Initialize @capgo/capacitor-social-login so the Apple/Google sign-in
  // buttons can call SocialLogin.login() via the native plugin path.
  // Idempotent (the helper guards against re-init). Best-effort —
  // sign-in buttons fall back to the web flow if init fails.
  // Loaded here, on native only (B86): a static import put socialAuth, authErrors and the OAuth helpers
  // (~2.5 KB gz) on every web page's boot, where this function returns at its first line.
  try {
    const social = await loadModule(() => import("./socialLogin"));
    await social?.initSocialLogin();
  } catch { /* ignore */ }

  try {
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setOverlaysWebView({ overlay: true });
  } catch { }

  // NOTE: the splash is NOT hidden here. It is hidden from src/main.tsx on
  // the frame after React's first paint. Hiding it at the tail of initNative
  // coupled the branded splash to unrelated native bridge work
  // (clearNativeWebCaches, initSocialLogin, StatusBar) that has nothing to do
  // with the app being ready to look at — and any one of those bridge calls
  // hanging would have held the splash up. The 1.5s safety net in
  // ./splashSafetyNet.ts still guarantees the splash can never stick.
}

async function clearNativeWebCaches() {
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((registrations ?? []).map((registration) => registration.unregister()));
  } catch { /* service workers unavailable in native webview */ }

  try {
    const keys = await window.caches?.keys?.();
    await Promise.all((keys ?? []).map((key) => window.caches.delete(key)));
  } catch { /* cache storage unavailable in native webview */ }
}

/**
 * Hide the native splash screen with a short fade. Safe to call from web
 * (no-op). Use this from the top-level App useEffect to guarantee the
 * splash comes down as soon as the first paint is ready.
 */
export async function hideSplash() {
  if (!isNativePlatform) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch { /* ignore */ }
}

// The 1.5s splash safety net lives in ./splashSafetyNet.ts, imported first by
// main.tsx so it arms before the Supabase client's top-level await (NB-009).

/**
 * Set status bar style for the current screen. Call from a useEffect in
 * any page that needs a different style (e.g. dark hero sections).
 */
export async function setStatusBarStyle(style: "light" | "dark") {
  if (!isNativePlatform) return;
  try {
    // Style.Light = dark text/icons (for light backgrounds)
    // Style.Dark  = light text/icons (for dark backgrounds)
    await StatusBar.setStyle({
      style: style === "dark" ? Style.Dark : Style.Light,
    });
  } catch { /* ignore */ }
}
