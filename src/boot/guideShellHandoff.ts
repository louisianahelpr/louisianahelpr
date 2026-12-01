/**
 * The hand-off of a gift guide's server-drawn first screen (audit 11-30 High #9, src/lib/guideShell.mjs) into the app,
 * on the pattern of /browse's (browseShellHandoff.ts).
 *
 * api/share.ts puts the overlay (#lh-guide-shell) first inside #boot-loader. React's first commit removes #boot-loader
 * with everything in it, and the guide's own list draws a moment later (its picks chunk), so before createRoot
 * main.tsx calls adoptGuideShell(), which moves the overlay to <body>, where React never touches it. GiftGuides drops
 * it (dropGuideShell, src/boot/guideShellDrop.ts: a separate module so this one stays in main's chunk) once its list, its error or any other page is on screen. Removing a fixed overlay is not a
 * layout shift.
 *
 * Kept only for a signed-out visit to a guide's own address or the hub's (audit 12-1 #27) with no #section or ?query (those open somewhere the
 * shell's top does not show), and never longer than SHELL_MAX_MS.
 *
 * Guard: src/test/guideShell1130.test.ts.
 */
export const GUIDE_SHELL_ELEMENT_ID = "lh-guide-shell";
/** Upper bound on how long the overlay may cover the booting app. */
export const SHELL_MAX_MS = 10_000;

/** The app's saved language key (src/lib/i18n/language.ts LANG_KEY; guideShellLive1201.test.ts pins the two equal). */
const LANG_KEY = "helpr_lang";
/** Set on #root while the shell covers it (so the drop clears only what the hand-off set). */
export const SHELL_COVERED_ATTR = "data-lh-shell-covers";
/** Audit 12-1: the shell's gift opens, logged by GiftGuides once the app is up (flushShellGiftOuts, guideShellDrop.ts). */
export const SHELL_OUTS_KEY = "__lhShellOut";

/** The app starts in Spanish (saved choice, else the browser's language): the same rule as language.ts initialLang. */
function startsSpanish(doc: Document): boolean {
  const win = doc.defaultView;
  let saved: string | null = null;
  try {
    saved = win?.localStorage.getItem(LANG_KEY) ?? null;
  } catch {
    // Storage blocked (Safari private mode): no saved choice, the browser's language decides, as in safeStorage.
  }
  if (saved === "en" || saved === "es") return saved === "es";
  return (win?.navigator.language ?? "").toLowerCase().startsWith("es");
}

export function adoptGuideShell(pathname: string, signedIn: boolean, doc: Document = document, search: string = "", hash: string = ""): void {
  const el = doc.getElementById(GUIDE_SHELL_ELEMENT_ID);
  if (!el) return;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const plain = (search === "" || search === "?") && (hash === "" || hash === "#");
  // Audit 12-1: the shell is drawn in English at build time, so a visitor whose app starts in Spanish never gets it.
  if (!/^\/gift-guides(\/[^/]+)?$/.test(path) || signedIn || !plain || startsSpanish(doc)) {
    el.remove();
    return;
  }
  doc.body.appendChild(el);
  // Audit 12-1: the shell is live (links, scroll), so the page under it is hidden from screen readers and Tab until the
  // drop (guideShellDrop.ts) or the time limit below; the shell itself keeps no aria-hidden (it holds focusable links).
  const root = doc.getElementById("root");
  if (root) {
    root.setAttribute("inert", "");
    root.setAttribute("aria-hidden", "true");
    root.setAttribute(SHELL_COVERED_ATTR, "");
  }
  // Audit 12-1: a gift opened from the shell is logged once the app is up (GiftOut's track has not loaded yet).
  const win = doc.defaultView as (Window & { __lhShellOut?: string[] }) | null;
  const outs: string[] = win ? (win.__lhShellOut ??= []) : [];
  const note = (e: Event) => {
    if (e.type === "auxclick" && (e as MouseEvent).button !== 1) return;
    const a = (e.target as Element | null)?.closest?.("a[data-gift-out]");
    const href = a?.getAttribute("href");
    if (href) outs.push(href);
  };
  el.addEventListener("click", note, true);
  el.addEventListener("auxclick", note, true);
  setTimeout(() => {
    // Audit 12-1: a visitor who scrolled the shell keeps their place, as the drop does.
    const y = el.isConnected ? el.scrollTop : 0;
    el.remove();
    uncoverRoot(doc);
    if (y > 0) doc.defaultView?.scrollTo(0, y);
  }, SHELL_MAX_MS);
}

/** Clears what adoptGuideShell set on #root (only when it set it). Mirrored in guideShellDrop.ts (kept out of main's chunk). */
function uncoverRoot(doc: Document): void {
  const root = doc.getElementById("root");
  if (!root?.hasAttribute(SHELL_COVERED_ATTR)) return;
  root.removeAttribute("inert");
  root.removeAttribute("aria-hidden");
  root.removeAttribute(SHELL_COVERED_ATTR);
}
