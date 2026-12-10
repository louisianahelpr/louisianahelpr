/**
 * PERF-SHELL (Q652): the server-drawn /browse cards survive React's first commit (moved out of #boot-loader before
 * createRoot), only for a signed-out /browse visit, never longer than SHELL_MAX_MS, and DashboardGuest removes them
 * once its own feed has settled. One id across the renderer, the hand-off and the page.
 *
 * @mutate src/boot/browseShellHandoff.ts |   if (path !== "/browse" \|\| signedIn \|\| filteredEmpty \|\| startsSpanish(doc)) { |   if (path !== "/browse" \|\| filteredEmpty \|\| startsSpanish(doc)) {
 * @mutate src/boot/browseShellHandoff.ts | \|\| filteredEmpty \|\| startsSpanish(doc)) { | \|\| filteredEmpty) {
 * @mutate src/boot/browseShellHandoff.ts |   const filteredEmpty = el.hasAttribute("data-shell-empty") && search !== "" && search !== "?"; |   const filteredEmpty = false;
 * @mutate src/boot/browseShellHandoff.ts |   doc.body.appendChild(el); |   void doc.body;
 * @mutate src/boot/browseShellHandoff.ts |   setTimeout(() => el.remove(), SHELL_MAX_MS); |   void SHELL_MAX_MS;
 * @mutate src/pages/home/useBrowseShellHandoff.ts |     if (settled) document.getElementById("lh-browse-shell")?.remove(); |     if (settled) void 0;
 * @mutate src/pages/home/DashboardGuest.tsx |   useBrowseShellHandoff(sessionChecked && (feedReady \|\| phase === "offline-empty")); // PERF-SHELL | useBrowseShellHandoff(sessionChecked); // PERF-SHELL
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { adoptBrowseShell, BROWSE_SHELL_ELEMENT_ID, SHELL_MAX_MS } from "@/boot/browseShellHandoff";
import { BROWSE_SHELL_ID } from "@/lib/browseShellCards.mjs";

const page = () => {
  document.body.innerHTML = `<div id="root"><div id="boot-loader"><div id="${BROWSE_SHELL_ID}">cards</div></div></div>`;
};
const shell = () => document.getElementById(BROWSE_SHELL_ID);

describe("adoptBrowseShell", () => {
  afterEach(() => vi.useRealTimers());
  it("one id everywhere", () => {
    expect(BROWSE_SHELL_ELEMENT_ID).toBe(BROWSE_SHELL_ID);
    const guest = blankComments(readFileSync("src/pages/home/useBrowseShellHandoff.ts", "utf8"));
    expect(guest.match(/document\.getElementById\("([^"]+)"\)\?\.remove\(\)/g)?.length).toBe(2);
    for (const m of guest.matchAll(/document\.getElementById\("([^"]+)"\)\?\.remove\(\)/g)) expect(m[1]).toBe(BROWSE_SHELL_ID);
  });
  it("signed-out /browse: moved to <body>, out of #root, then gone after SHELL_MAX_MS", () => {
    vi.useFakeTimers();
    for (const path of ["/browse", "/browse/"]) {
      page();
      adoptBrowseShell(path, false);
      expect(shell()?.parentElement, path).toBe(document.body);
      document.getElementById("root")!.innerHTML = ""; // what createRoot's first commit does
      expect(shell(), path).not.toBeNull();
      vi.advanceTimersByTime(SHELL_MAX_MS);
      expect(shell(), path).toBeNull();
    }
    expect(SHELL_MAX_MS).toBeLessThanOrEqual(10_000);
  });
  it("signed in, or any other page: removed at once", () => {
    for (const [path, signedIn] of [["/browse", true], ["/", false], ["/jobs", false]] as const) {
      page();
      adoptBrowseShell(path, signedIn);
      expect(shell(), `${path} ${signedIn}`).toBeNull();
    }
  });
  it("the empty-state overlay (no job open) is dropped on a filtered URL, kept on the bare one", () => {
    for (const [search, kept] of [["", true], ["?", true], ["?cat=moving", false], ["?q=yard", false]] as const) {
      document.body.innerHTML = `<div id="root"><div id="boot-loader"><div id="${BROWSE_SHELL_ID}" data-shell-empty="">empty</div></div></div>`;
      adoptBrowseShell("/browse", false, document, search);
      expect(shell()?.parentElement ?? null, search).toBe(kept ? document.body : null);
    }
    // Cards are kept on a filtered URL as before (the app replaces them once its list draws).
    page();
    adoptBrowseShell("/browse", false, document, "?cat=moving");
    expect(shell()?.parentElement).toBe(document.body);
  });
  it("review 12-03: an app that starts in Spanish gets no English overlay (only a saved es; owner 12-09: a Spanish phone still opens in English)", () => {
    const lang = vi.spyOn(window.navigator, "language", "get");
    const cases: [string | null, string, boolean][] = [[null, "en-US", true], [null, "es-US", true], ["es", "en-US", false], ["en", "es-MX", true]];
    try {
      for (const [saved, browser, kept] of cases) {
        if (saved) localStorage.setItem("helpr_lang", saved); else localStorage.removeItem("helpr_lang");
        lang.mockReturnValue(browser);
        page();
        adoptBrowseShell("/browse", false);
        expect(shell()?.parentElement ?? null, `${saved} ${browser}`).toBe(kept ? document.body : null);
      }
    } finally {
      localStorage.removeItem("helpr_lang");
      lang.mockRestore();
    }
    expect(cases.length).toBeGreaterThan(3);
  });
  it("main.tsx adopts before the first createRoot, with the boot token probe", () => {
    const main = blankComments(readFileSync("src/main.tsx", "utf8"));
    const at = main.indexOf("adoptBrowseShell(window.location.pathname, tokenProbeAtBoot(), document, window.location.search);");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(main.indexOf("createRoot(document.getElementById"));
  });
  it("DashboardGuest removes it once the session check is done and the feed has settled, in a layout effect", () => {
    const guest = blankComments(readFileSync("src/pages/home/DashboardGuest.tsx", "utf8")).replace(/\s+/g, " ");
    expect(guest).toContain('useBrowseShellHandoff(sessionChecked && (feedReady || phase === "offline-empty"));');
    // The page's own settled flag is the same condition (the footer waits on it).
    expect(guest).toContain('const feedSettled = feedReady || phase === "offline-empty";');
    const hook = blankComments(readFileSync("src/pages/home/useBrowseShellHandoff.ts", "utf8")).replace(/\s+/g, " ");
    expect(hook).toContain('useLayoutEffect(() => { if (settled) document.getElementById("lh-browse-shell")?.remove(); }, [settled]);');
  });
});
