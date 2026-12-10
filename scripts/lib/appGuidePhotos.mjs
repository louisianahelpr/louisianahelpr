// FTU-1577: the iOS app bundle leaves out the gift-guide photo folders (123 MB of cutouts alone), so
// the bundled guide data must point those photos at the live site. The app's own origin
// (capacitor://localhost) would serve nothing for them. Live copies are made absolute at runtime by
// src/lib/liveGuideData.ts (absolutePhotos); this does the same for the copy built into the app.
export const APP_DROPPED_GUIDE_DIRS = ["gift-guides/cutouts", "gift-guides/og", "gift-guides/og-wide", "gift-guides/deals"];

export const LIVE_SITE = "https://www.louisianahelpr.com";

/** The bundled modules that name those photos by a site-relative path. */
export const APP_GUIDE_PHOTO_MODULE_RE = /[\\/]src[\\/](content|lib)[\\/]giftGuide[^\\/]*\.(json|ts|mjs)$/;

const RELATIVE_RE = /(["'`])\/gift-guides\/(cutouts|og-wide|og|deals)\//g;

/** Rewrite every quoted "/gift-guides/<dropped dir>/..." path to the live site. */
export function absoluteGuidePhotos(code) {
  return code.replace(RELATIVE_RE, (_m, quote, dir) => `${quote}${LIVE_SITE}/gift-guides/${dir}/`);
}
