/**
 * The member's language (English or Spanish) and the t() that reads the
 * dictionary. A tiny module store (useSyncExternalStore), so no provider is
 * needed: a screen rendered in a test, a portal or a lazy chunk reads the same
 * value. English is bundled (boot words in enCore.ts; screen words in enScreens.ts, a chunk the screens load); Spanish (es.ts) is fetched on first use, so an
 * English member downloads none of it.
 *
 * Remembered per device in safeStorage ("helpr_lang", mirrored to native
 * Preferences). With nothing saved it follows the browser/phone language.
 * A signed-in member's pick is also saved to profiles.language (saveLanguage.ts) for server-written words.
 */
import { useSyncExternalStore } from "react";
import { safeStorage } from "@/lib/safeStorage";
import type { MsgKey } from "./en";
import { englishWords } from "./enRegistry";
import { loadModule, untilReload } from "@/lib/loadModule";
import { setCurrentLang } from "./currentLang";

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const esModule = () => loadModule(() => import("./es"));
// F260q: the account's copy (profiles.language), on its own chunk so boot never carries the Supabase write.
const saveModule = () => loadModule(() => import("./saveLanguage"));

export type Lang = "en" | "es";
export const LANG_KEY = "helpr_lang";
export const LANGS: readonly Lang[] = ["en", "es"];

/** "es", "es-US", "es-419" -> Spanish; anything else -> English. */
export function detectLang(browser: string | undefined | null): Lang {
  const s = (browser ?? "").toLowerCase();
  return s.startsWith("es") ? "es" : "en";
}

function initialLang(): Lang {
  const saved = safeStorage.getItem(LANG_KEY);
  if (saved === "en" || saved === "es") return saved;
  // Owner 2026-12-09: "make sure everything always opens in English". No browser/phone-language guess:
  // Spanish only once the member picks it in the language switcher (a saved "es").
  return "en";
}

let lang: Lang = initialLang();
let esDict: Record<MsgKey, string> | null = null;
let esNotice: ((text: string, isMessage?: boolean) => string) | null = null;
let esRow: ((text: string) => string | null) | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
// Bumps on every change (language or a dictionary arriving) so subscribers re-render.
let version = 0;

function emit() {
  version += 1;
  for (const l of listeners) l();
}

function applyHtmlLang() {
  setCurrentLang(lang);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}

/** Fetch the Spanish dictionary if Spanish is chosen. Resolves when ready. */
export function ensureLangLoaded(): Promise<void> {
  if (lang !== "es" || esDict) return Promise.resolve();
  if (!loading) {
    loading = esModule().then(
      (m) => {
        // A recovery reload is under way: stay in English, and let the next call try again.
        if (!m) {
          loading = null;
          return;
        }
        esDict = m.es;
        esNotice = m.noticeInSpanish;
        esRow = m.jobRowPhraseEs;
        emit();
      },
      (err: unknown) => {
        // A failed chunk (offline, stale deploy) leaves the app in English
        // rather than blank; the next setLang/visit retries.
        loading = null;
        console.warn("[i18n] Spanish dictionary failed to load; showing English", err);
      },
    );
  }
  return loading;
}

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang) {
  if (next !== "en" && next !== "es") return;
  lang = next;
  safeStorage.setItem(LANG_KEY, next);
  applyHtmlLang();
  emit();
  // The signed-out first screens (landing/useGuestSpanish.ts) read the language without this module; tell them.
  if (typeof window !== "undefined") window.dispatchEvent(new Event("helpr:lang"));
  void ensureLangLoaded();
  // The member PICKED it: save it to their account too (a signed-out visitor writes nothing; see saveLanguage.ts).
  // An empty module (a recovery reload is on its way) waits on untilReload(), so the account's copy is never dropped.
  void saveModule()
    .then((m) => m ?? untilReload())
    .then((m) => m.saveLanguage(next), (err: unknown) => console.warn("[i18n] language save skipped", err));
}

/**
 * Fills each {name} in `s` from `vars`; one with no value stays as written. SELL-17: a value that already ends with a
 * period ("10:40 p.m." in Spanish) takes the sentence's own period with it, so no line ever reads "p.m..".
 */
export function fill(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}(\.(?!\.))?/g, (m, k: string, dot = "") => {
    if (!(k in vars)) return m;
    const v = String(vars[k]);
    return dot && v.endsWith(".") ? v : v + dot;
  });
}

/** The words for `key` in the current language (English until Spanish arrives). */
export function t(key: MsgKey, vars?: Record<string, string | number>): string {
  // English: the boot words plus any screen words already loaded (enRegistry.ts).
  const dict: Record<string, string | undefined> = lang === "es" && esDict ? esDict : englishWords;
  return fill(dict[key] ?? englishWords[key] ?? key, vars);
}

/**
 * A server-written notice in Spanish (noticeEs.ts's known shapes), once the Spanish chunk has arrived; until then (and
 * in English) the text as written, so it switches in the same render as t()'s words. `isMessage`: a message alert, whose
 * words are the sender's own and stay theirs.
 */
export function spanishNotice(text: string, isMessage = false): string {
  return esNotice ? esNotice(text, isMessage) : text;
}

/** A Jobs list row's phrase (JobQuietRow) in the reader's language: the English as written, or jobRowEs.ts's Spanish. */
export function rowPhrase(text: string): string {
  return (lang === "es" && esRow?.(text)) || text;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Re-renders the caller when the language (or its dictionary) changes. */
export function useLanguage(): { lang: Lang; setLang: (l: Lang) => void; t: typeof t } {
  useSyncExternalStore(subscribe, () => version, () => version);
  return { lang, setLang, t };
}

/** Test seam: back to the device default with no dictionary cached. */
export function __resetLangForTests() {
  lang = "en";
  esDict = null;
  esNotice = null;
  esRow = null;
  loading = null;
  applyHtmlLang();
  emit();
}

applyHtmlLang();
void ensureLangLoaded();
