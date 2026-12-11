/**
 * Whether the app will start in Spanish (saved choice, else the browser's language): the same rule as language.ts
 * initialLang. The server-drawn first screens (gift guides, /browse) are English only, so a Spanish start drops them.
 * Shared by guideShellHandoff.ts and browseShellHandoff.ts (review 12-03); kept in main's boot chunk, no i18n import.
 */

/** The app's saved language key (src/lib/i18n/language.ts LANG_KEY; guideShellLive1201.test.ts pins the two equal). */
const LANG_KEY = "helpr_lang";

export function startsSpanish(doc: Document): boolean {
  const win = doc.defaultView;
  let saved: string | null = null;
  try {
    saved = win?.localStorage.getItem(LANG_KEY) ?? null;
  } catch {
    // Storage blocked (Safari private mode): no saved choice, the browser's language decides, as in safeStorage.
  }
  if (saved === "en" || saved === "es") return saved === "es";
  // Owner 2026-12-09: the app always opens in English; Spanish only after the member picks it (a saved "es").
  return false;
}
