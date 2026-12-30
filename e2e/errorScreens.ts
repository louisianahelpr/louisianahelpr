/**
 * EVERY way a screen can be an error instead of the screen (owner, 2026-09-12:
 * "make sure no screens hit an error page, no update ready pages, anything like
 * that — this needs to be perfect"). One list, used by every harness: the
 * visual sweep, press-every-control, the stale-deploy spec and the journeys.
 * A new error surface added to the app gets a line here, or no check sees it.
 *
 * Erasable TypeScript only, so the Node harnesses can import it directly.
 */
export const ERROR_SCREEN_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "route crash (RouteErrorBoundary)", re: /We couldn[’']t load this page|This page hit a problem/i },
  // FTU-1121 (12-05): the crash title was "Something went wrong." (Spanish "Algo salió mal."), alone on its line as the
  // heading. FTU-1609 (12-07): it now reads "We couldn’t load this page." like the route card (caught above), Spanish
  // "No pudimos cargar esta página.". The older words stay for a stale build still serving them.
  { name: "app crash (ErrorBoundary)", re: /[Ss]omething went sideways|(?:^|\n)\s*Something went wrong\.\s*(?:\n|$)|Algo salió mal\.|No pudimos cargar esta página\./ },
  /*
   * ANCHORED, and case-sensitive on the capital S. `/Something went wrong/i`
   * matched any prose containing the phrase, and on 2026-09-21 that made
   * 02-marketplace's apply step report an "error screen" on /home whose
   * actual excerpt was "…message your Helpr, or report a problem if something
   * went wrong." — the notification surface's own legitimate copy. J3 through
   * J5 of that journey were dead behind it.
   *
   * Left in rather than deleted, because the owner's instruction behind this
   * list is that every error surface gets a line. But note what the app really
   * renders: ErrorState's title is "We couldn't load this.", already covered by
   * "section/data load failure" below, and "Something went wrong" appears
   * nowhere in src/ except comments. So this line exists for a surface we do
   * not currently paint — a third party or an edge-function body — and it only
   * needs to fire when the phrase IS the message, not when it is the tail of
   * someone's sentence.
   *
   * And never when it is a QUESTION (Q1816, a11y-webkit-prod run 43470000763):
   * the help center's Trust & Safety card reads "Something went wrong with a
   * job? Disputes, reporting, and ID checks." on its own line, and /help was
   * reported as an error screen in every sweep variant. An error message
   * states the failure; a "?" before the sentence ends means a help heading.
   */
  { name: "generic failure copy", re: /(?:^|[.!?]\s+|\n\s*)Something went wrong(?![^.!\n]{0,80}\?)/ },
  { name: "retired 'Update ready' screen", re: /Update ready|A newer version of the app/i },
  // FTU-1609: index.html now says "Helpr didn’t load."; the old words stay for a stale build.
  { name: "boot watchdog failure", re: /Helpr couldn[’']t load|Helpr didn[’']t load/i },
  { name: "account load failure (ProtectedRoute)", re: /We couldn[’']t load your account/i },
  { name: "section/data load failure", re: /\bCouldn[’']t load\b|\bWe couldn[’']t load\b/i },
  { name: "404 on a real route", re: /Page Not Found/i },
  { name: "admin access gate (AdminRoute unknown)", re: /We couldn't verify your access|We couldn[’']t open this page/i },
];

export interface ErrorScreenFinding {
  name: string;
  excerpt: string;
}

/**
 * QUOTED LOG TEXT IS NOT THE SCREEN (Q101). An element carrying
 * `data-quoted-log` renders STORED error text as data — an ops_alert_ledger
 * title, an error_logs row — so /admin?view=health listing the alert
 * "Error screen shown: We couldn't load your account." is a report about some
 * other screen, not this one failing. Every harness reads the page with
 * `readScreenText` and hands the result to `findErrorScreen`, which drops the
 * quoted spans before matching. The same copy OUTSIDE a marker still fires.
 * src/test/quotedLogRenderersMarked.test.ts fails if a renderer of stored
 * error text lacks the marker.
 */
export const QUOTED_LOG_ATTR = "data-quoted-log";

export interface ScreenText {
  /** document.body.innerText */
  text: string;
  /** innerText of each OUTERMOST [data-quoted-log] element, in document order */
  quoted: string[];
}

/**
 * Run in the page (`page.evaluate(readScreenText)`): self-contained, no
 * module references. Falls back to textContent where innerText is not
 * implemented (jsdom), so the unit test drives this same function.
 */
export function readScreenText(): ScreenText {
  const read = (el: Element): string => {
    const t = (el as HTMLElement).innerText;
    return typeof t === "string" ? t : (el.textContent ?? "");
  };
  const body = document.body;
  if (!body) return { text: "", quoted: [] };
  const quoted = [...body.querySelectorAll("[data-quoted-log]")]
    .filter((el) => !el.parentElement?.closest("[data-quoted-log]"))
    .map(read)
    .filter((t) => t.trim().length > 0);
  return { text: read(body), quoted };
}

/**
 * `text` with each quoted span removed once. Whole-span first; if innerText
 * joined the span differently from the body's rendering, line by line. Only
 * one occurrence per quoted span is removed, so an error screen that repeats
 * the same copy outside the marker is still there to be matched.
 */
export function textOutsideQuotedLogs(text: string, quoted: string[]): string {
  let out = text;
  const cut = (s: string): boolean => {
    const i = out.indexOf(s);
    if (i < 0) return false;
    out = out.slice(0, i) + "\n" + out.slice(i + s.length);
    return true;
  };
  for (const q of quoted) {
    const whole = q.trim();
    if (!whole || cut(whole)) continue;
    for (const line of whole.split("\n").map((l) => l.trim()).filter(Boolean)) cut(line);
  }
  return out;
}

/**
 * Match screen text against every pattern. Pass a `ScreenText` (from
 * `readScreenText`) so quoted log text is excluded; a bare string is matched
 * as-is. `allow` names patterns expected on this screen (e.g. the 404 route).
 */
export function findErrorScreen(screen: string | ScreenText, allow: string[] = []): ErrorScreenFinding | null {
  const text = typeof screen === "string" ? screen : textOutsideQuotedLogs(screen.text, screen.quoted);
  for (const p of ERROR_SCREEN_PATTERNS) {
    if (allow.includes(p.name)) continue;
    const m = p.re.exec(text);
    if (m) {
      const i = Math.max(0, m.index - 40);
      return { name: p.name, excerpt: text.slice(i, i + 140).replace(/\s+/g, " ") };
    }
  }
  return null;
}

/**
 * The error check with one harness-caused copy taken out first (sweepCore's
 * setHarnessErrorExcuse): every OTHER error copy on the screen still matches.
 */
export function errorScreenAfterExcuse(screen: ScreenText, allow: string[], excusedCopy: string | null): ErrorScreenFinding | null {
  if (!excusedCopy || !screen.text.includes(excusedCopy)) return findErrorScreen(screen, allow);
  return findErrorScreen({ ...screen, text: screen.text.split(excusedCopy).join(" ") }, allow);
}

/**
 * A screen that never finished loading is an error too: blank body, or
 * loading placeholders still present. Run in the page.
 */
export function detectStuckOrBlank(): string | null {
  const text = (document.body?.innerText ?? "").trim();
  if (text.length < 20) return `blank page (${text.length} chars of text)`;
  if (document.getElementById("boot-loader")) return "boot loader still showing";
  const busy = document.querySelectorAll('[aria-busy="true"]').length;
  const pulses = [...document.querySelectorAll('[class*="animate-pulse"]')].filter((e) => !e.closest("[aria-hidden='true']")).length;
  // Q1002: the shared <Skeleton> bone (data-skeleton) shimmers instead of
  // pulsing and usually sits in an aria-hidden wrapper, so a page frozen on
  // it passed. Counted when rendered at all (no hidden/display:none ancestor);
  // aria-hidden does not exempt it: a skeleton is always decorative.
  const shown = (e: Element) => {
    for (let n: Element | null = e; n; n = n.parentElement) {
      if (n.hasAttribute("hidden") || getComputedStyle(n).display === "none") return false;
    }
    return true;
  };
  const bones = [...document.querySelectorAll("[data-skeleton]")].filter(shown).length;
  if (busy || pulses || bones) return `still loading (${busy} aria-busy, ${pulses} skeleton pulses, ${bones} skeleton bones)`;
  return null;
}
