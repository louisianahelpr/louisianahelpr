/**
 * ONE FOCUS RULE for screen changes (SPQ-04, SPQ-07, SPQ-20; audit 2026-12-28).
 *
 * The browser drops focus on <body> whenever the focused element leaves the page, and says nothing. So a member using
 * a keyboard or a screen reader was sent back to the very top, with nothing read out, on every new page, on Back, on
 * the next step of a form, on an arrow key over the main tabs, and when a sheet closed after its button was redrawn.
 *
 * This runs beside every page (ScrollToTop mounts it) and acts ONLY while focus is lost on <body>:
 *  - a new page: focus goes to its heading, which reads the page's name out;
 *  - Back or Forward: to the row or button that opened the page they return from, else the heading;
 *  - an arrow key on a row of tabs that swaps the screen: to the chosen tab;
 *  - a closed pop-up: to the control that opened it, found again if it was redrawn;
 *  - a form's next step: to the first heading that was not there before.
 * A page that focuses something itself always wins, and any press or tap by the member stops the search.
 */

const TICK_MS = 100;
/** How long a page, or a form's next step, has to draw what focus should land on: a slow phone takes most of it. */
const PAGE_WAIT_MS = 10_000;
/** A page still loading (aria-busy) gets this long before its heading is read as it is. */
const BUSY_WAIT_MS = 2_500;
const SAME_PAGE_WAIT_MS = 2_000;

const CONTROL = 'a[href], button, [role="button"], [role="menuitem"], [role="tab"], [role="link"]';
const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"]';

/** Enough to find a control again after its list was redrawn. */
interface Mark { selector: string; href: string | null; name: number; nth: number }

const nameOf = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
/** A row's words as a number: enough to know it again, and no name or message is kept past the page that showed it. */
const nameKey = (el: Element) => [...nameOf(el)].reduce((n, c) => (Math.imul(n, 31) + (c.codePointAt(0) ?? 0)) | 0, 7);
const drawn = (el: Element) => !el.closest('[aria-hidden="true"], [inert]') && (typeof el.checkVisibility !== "function" || el.checkVisibility());
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const focusLost = () => !document.activeElement || document.activeElement === document.body;

const twins = (m: Omit<Mark, "nth">) => all(m.selector).filter((x) => x.getAttribute("href") === m.href && nameKey(x) === m.name);
function markOf(el: HTMLElement): Mark {
  const m = { selector: el.tagName.toLowerCase(), href: el.getAttribute("href"), name: nameKey(el) };
  return { ...m, nth: Math.max(0, twins(m).indexOf(el)) };
}
function findMark(m: Mark | undefined): HTMLElement | null {
  if (!m) return null;
  const same = twins(m).filter(drawn);
  // A row's words can change while it is away ("2 min ago"); its link does not.
  const linked = m.href ? all(m.selector).filter((x) => x.getAttribute("href") === m.href && drawn(x)) : [];
  return same[m.nth] ?? same[0] ?? linked[0] ?? null;
}

const pageHeading = () => all("h1").find(drawn) ?? null;
const headingNames = () => new Set(all("h1, h2, h3").filter(drawn).map(nameOf));
const newHeading = (before: Set<string>) => all("h1, h2, h3").find((h) => nameOf(h) !== "" && !before.has(nameOf(h)) && drawn(h)) ?? null;

function land(el: HTMLElement) {
  if (/^H[1-6]$/.test(el.tagName)) {
    el.tabIndex = -1;
    el.setAttribute("data-focus-landed", ""); // index.css: a heading that was focused for you draws no ring
  }
  el.focus({ preventScroll: true });
}

let search: { stop: () => void; tabs: boolean } | null = null;

/**
 * Put focus on what `find` answers, for as long as focus is lost; a page that redraws is followed until the time is up.
 * `patient`: focus may still sit on the pressed control, which is about to go; otherwise anything focused ends it.
 */
function seek(find: (waited: number) => HTMLElement | null, { forMs, patient, tabs = false }: { forMs: number; patient: boolean; tabs?: boolean }) {
  search?.stop();
  const start = Date.now();
  let landed: HTMLElement | null = null;
  const timer = window.setInterval(() => {
    const waited = Date.now() - start;
    if (waited > forMs) return me.stop();
    if (!focusLost()) {
      const ours = document.activeElement === landed;
      if (!ours && (landed || !patient)) me.stop();
      return;
    }
    const el = find(waited);
    if (el) { landed = el; land(el); }
  }, TICK_MS);
  const me = { tabs, stop: () => { window.clearInterval(timer); if (search === me) search = null; } };
  search = me;
}

/** The control pressed last on each history entry, for Back. */
const openedFrom = new Map<string, Mark>();

/** A page change. `back`: Back or Forward, so the entry's own row is looked for first. */
export function focusNewPage(entryKey: string, back: boolean): void {
  if (search?.tabs) return; // an arrow key on the tabs brought this page: focus stays with the tabs
  const row = back ? openedFrom.get(entryKey) : undefined;
  seek((waited) => {
    const found = findMark(row);
    if (found) return found;
    if (waited < BUSY_WAIT_MS && (row || all('[aria-busy="true"]').some(drawn))) return null;
    return pageHeading();
  }, { forMs: PAGE_WAIT_MS, patient: false });
}

/** Watches the page for the changes that keep the address. `entryKey` answers the history entry on screen. */
export function watchFocus(entryKey: () => string): () => void {
  let opener: Mark | undefined;

  const afterPopup = () => {
    const back = opener;
    const path = location.pathname;
    seek(() => (location.pathname !== path || all(POPUP).some(drawn) ? null : findMark(back)), { forMs: SAME_PAGE_WAIT_MS, patient: true });
  };

  const onKey = (e: KeyboardEvent) => {
    search?.stop();
    const at = e.target instanceof HTMLElement ? e.target : null;
    const list = at?.closest<HTMLElement>('[role="tablist"]');
    if (list && /^(Arrow|Home$|End$)/.test(e.key)) {
      const label = list.getAttribute("aria-label");
      seek(() => {
        const lists = all('[role="tablist"]').filter((l) => l.getAttribute("aria-label") === label && drawn(l));
        return lists.map((l) => l.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')).find((t) => !!t) ?? null;
      }, { forMs: PAGE_WAIT_MS, patient: true, tabs: true });
    } else if (e.key === "Escape" && all(POPUP).some(drawn)) afterPopup();
  };

  const onClick = (e: MouseEvent) => {
    search?.stop();
    const at = e.target instanceof Element ? e.target.closest<HTMLElement>(CONTROL) : null;
    if (!at) return;
    if (at.closest(POPUP)) return afterPopup();
    opener = markOf(at);
    openedFrom.set(entryKey(), opener);
    const path = location.pathname;
    const before = headingNames();
    // Only once the pressed control itself is gone: a next step drew over it.
    seek(() => (at.isConnected || location.pathname !== path ? null : newHeading(before)), { forMs: PAGE_WAIT_MS, patient: true });
  };

  // Capture: before the press can remove what was pressed.
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("click", onClick, true);
  return () => {
    search?.stop();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", onClick, true);
  };
}
