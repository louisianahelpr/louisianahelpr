/**
 * The gift guides' own words in the reader's language (audit 11-30 #55: in Español every guide, the menu, the deals page
 * and the Holiday Hub stayed English, and the guides were shared in Spanish Facebook groups).
 *
 * `giftGuides` (giftGuides.ts) is wrapped by inGuideLang(): every read checks the language at READ time, so a file that
 * keeps `const W = G.menuHint` at module scope still switches. English readers get the English object's own values
 * (no Spanish downloaded: giftGuidesEs.ts is its own chunk, fetched the first time a Spanish reader reads a guide word).
 * A Spanish reader whose chunk has not arrived yet reads English, never a blank; the page re-renders when it lands
 * (useGuideLang). Product names, store names and the owner's pick lines stay English (audit #55: "Product names stay
 * English"); only the UI words have Spanish twins.
 *
 * No imports from language.ts (its lazy chunks pull in the app wherever content is imported); currentLang.ts is a leaf.
 */
import { useEffect, useSyncExternalStore } from "react";
import { getLang } from "@/lib/i18n/currentLang";
import { loadModule } from "@/lib/loadModule";

type Node = Record<string, unknown>;

let es: Node | null = null;
let loading: Promise<void> | null = null;
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  for (const l of listeners) l();
}

/** The Spanish words' chunk, loaded alone (src/test/dynamicImportThenDoesNoWork.test.ts); null on a prevented preload. */
const spanishWords = () => loadModule(() => import("./giftGuidesEs"));

/** Fetch the Spanish words (once). Resolves when they are in, or quietly stays English if the chunk fails. */
function loadGuideSpanish(): Promise<void> {
  if (es) return Promise.resolve();
  if (!loading) {
    loading = spanishWords().then(
      (m) => {
        // A prevented preload (recovery reload under way) resolves null: stay English, retry next time.
        if (!m?.giftGuidesEs) {
          loading = null;
          return;
        }
        es = m.giftGuidesEs as unknown as Node;
        emit();
      },
      (err: unknown) => {
        loading = null;
        console.warn("[gift guides] Spanish words failed to load; showing English", err);
      },
    );
  }
  return loading;
}

/** Re-renders the caller when the guides' Spanish arrives, and asks for it while the reader is in Spanish. */
export function useGuideLang(lang: "en" | "es"): void {
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => version,
    () => version,
  );
  useEffect(() => {
    if (lang === "es") void loadGuideSpanish();
  }, [lang]);
}

const isPlain = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function esAt(path: readonly string[]): unknown {
  let n: unknown = es;
  for (const k of path) {
    if (!isPlain(n)) return undefined;
    n = n[k];
  }
  return n;
}

const proxies = new WeakMap<object, unknown>();
const fns = new WeakMap<object, unknown>();

function wrap<T extends object>(target: T, path: readonly string[]): T {
  const cached = proxies.get(target);
  if (cached) return cached as T;
  const p = new Proxy(target, {
    get(t, prop, recv) {
      const v = Reflect.get(t, prop, recv);
      if (typeof prop !== "string") return v;
      const here = [...path, prop];
      if (isPlain(v)) return wrap(v, here);
      if (typeof v === "function") {
        const known = fns.get(v as object);
        if (known) return known;
        const f = (...args: unknown[]) => {
          const twin = getLang() === "es" ? esAt(here) : undefined;
          return typeof twin === "function" ? (twin as (...a: unknown[]) => unknown)(...args) : (v as (...a: unknown[]) => unknown)(...args);
        };
        fns.set(v as object, f);
        return f;
      }
      if (getLang() !== "es") return v;
      if (!es) {
        void loadGuideSpanish();
        return v;
      }
      const twin = esAt(here);
      return twin === undefined ? v : twin;
    },
  });
  proxies.set(target, p);
  return p;
}

/**
 * A guides words object, reading Spanish twins (giftGuidesEs.ts) for a Spanish reader. `root`: where its twin sits in
 * giftGuidesEs (none for giftGuides itself; "wish" for WISH_CORE, "hints" for HINTS).
 */
export function inGuideLang<T extends object>(english: T, root?: string): T {
  return wrap(english, root ? [root] : []);
}

/** Test seam: the Spanish words in hand (tests import giftGuidesEs and pass it), or null for none. */
export function __setGuideSpanishForTests(words: object | null): void {
  es = words as Node | null;
  loading = null;
  emit();
}
