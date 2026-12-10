/**
 * Audit 12-1 #26: a gift guide's server-drawn first screen (src/lib/guideShell.mjs, audit 11-30 #9) was inert and
 * overflow:hidden, so on Slow 4G a shopper saw a frozen page for 4-5 s: nothing scrolled and a tap on a gift did
 * nothing. Now the overlay scrolls, its gift links are plain links, its buttons are disabled (and drawn dimmed) until the
 * page's own replace them, and the drop carries the overlay's scroll over to the page.
 *
 * @mutate src/lib/guideShell.mjs | overflow-x:hidden;overflow-y:auto; | overflow:hidden;
 * @mutate src/lib/guideShell.mjs |     `<div id="${GUIDE_SHELL_ID}" style= |     `<div id="${GUIDE_SHELL_ID}" inert aria-hidden="true" style=
 * @mutate src/lib/guideShell.mjs |     b.setAttribute("disabled", ""); |     void b;
 * @mutate src/boot/guideShellDrop.ts |   if (y > 0) doc.defaultView?.scrollTo(0, y); |   void y;
 *
 * Round 2 (review of #26/#27): a Spanish visitor gets no English shell; the page under the live shell is hidden from
 * screen readers and Tab until the drop or the time limit; the time limit keeps the visitor's place; gifts opened from
 * the shell are logged once the app is up; the three trims share their steps.
 * @mutate src/boot/guideShellHandoff.ts | signedIn \|\| !plain \|\| startsSpanish(doc)) { | signedIn \|\| !plain) {
 * @mutate src/boot/guideShellHandoff.ts |     root.setAttribute("inert", ""); |     void root;
 * @mutate src/boot/guideShellDrop.ts |     root.removeAttribute("inert"); |     void root;
 * @mutate src/boot/guideShellHandoff.ts |     if (y > 0) doc.defaultView?.scrollTo(0, y); |     void y;
 * @mutate src/boot/guideShellHandoff.ts |     if (href) outs.push(href); |     void href;
 * @mutate src/pages/info/GiftGuides.tsx |     flushShellGiftOuts((href) => track("gift_out_click", { href })); |     void flushShellGiftOuts;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { GUIDE_SHELL_ID, guideShellOverlay, trimGuideMarkup } from "@/lib/guideShell.mjs";
import { dropGuideShell, flushShellGiftOuts } from "@/boot/guideShellDrop";
import { SHELL_MAX_MS, adoptGuideShell } from "@/boot/guideShellHandoff";
import { LANG_KEY } from "@/lib/i18n/language";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

const rendered = () =>
  parse(
    `<!doctype html><html><body><div class="gg" data-gift-guides=""><header class="gg-words"><h1>Her</h1>` +
      `<button type="button" aria-label="Search">s</button><button type="button" aria-label="Share">sh</button></header>` +
      `<div class="gg-layout"><div class="gg-main"><section><ol class="gg-list">` +
      Array.from({ length: 6 }, (_, i) => `<li data-gift-pick=""><a class="gg-item" href="https://amzn.to/x${i}" target="_blank" rel="noopener sponsored">Gift ${i}</a><button type="button" aria-label="Save">h</button></li>`).join("") +
      `</ol></section></div></div></div></body></html>`,
  );

describe("the guide shell is live while the app loads (audit 12-1 #26)", () => {
  it("the overlay scrolls and is neither inert nor hidden from the reader", () => {
    const html = guideShellOverlay("<p>rows</p>", ".gg{}");
    const el = parse(`<!doctype html><html><body>${html}</body></html>`).getElementById(GUIDE_SHELL_ID)!;
    expect(el).not.toBeNull();
    expect(el.hasAttribute("inert")).toBe(false);
    expect(el.getAttribute("aria-hidden")).toBeNull();
    const style = el.getAttribute("style") ?? "";
    expect(style).toContain("overflow-y:auto");
    expect(style).not.toMatch(/(^|;)overflow:hidden/);
    expect(html).toContain(`#${GUIDE_SHELL_ID} button[disabled]{opacity:.55;cursor:progress}`);
  });

  it("keeps the gift links as real links and disables every button until the page's own", () => {
    const out = trimGuideMarkup(rendered());
    expect(out).not.toBeNull();
    const kept = parse(`<!doctype html><html><body>${out!.html}</body></html>`);
    const links = [...kept.querySelectorAll("[data-gift-pick] a[href]")];
    expect(links.length).toBeGreaterThan(3);
    expect(links[0].getAttribute("href")).toBe("https://amzn.to/x0");
    const buttons = [...kept.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(3);
    for (const b of buttons) {
      expect(b.hasAttribute("disabled")).toBe(true);
      expect(b.getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("the drop carries the overlay's scroll over to the page", () => {
    document.body.innerHTML = `<div id="${GUIDE_SHELL_ID}">x</div>`;
    const el = document.getElementById(GUIDE_SHELL_ID)!;
    Object.defineProperty(el, "scrollTop", { value: 420, configurable: true });
    const spy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    dropGuideShell();
    expect(document.getElementById(GUIDE_SHELL_ID)).toBeNull();
    expect(spy).toHaveBeenCalledWith(0, 420);
    spy.mockClear();
    document.body.innerHTML = `<div id="${GUIDE_SHELL_ID}">x</div>`;
    dropGuideShell();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

const boot = () => {
  document.body.innerHTML =
    `<div id="root"><div id="boot-loader"><div id="${GUIDE_SHELL_ID}"><a data-gift-out="" href="https://amzn.to/a">a</a><a href="/x">x</a></div></div></div>`;
};
const shell = () => document.getElementById(GUIDE_SHELL_ID);
const root = () => document.getElementById("root")!;

describe("the live shell, round 2 (review of audit 12-1 #26/#27)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.removeItem(LANG_KEY);
  });

  it("a visitor whose app starts in Spanish gets no English shell (only a saved es; owner 12-09: a Spanish phone still opens in English)", () => {
    expect(readFileSync("src/boot/startsSpanish.ts", "utf8")).toContain(`const LANG_KEY = "${LANG_KEY}";`); // shared since review 12-03
    const cases: [string | null, string, boolean][] = [[null, "en-US", true], [null, "es-US", true], ["es", "en-US", false], ["en", "es-MX", true]];
    for (const [saved, browser, kept] of cases) {
      boot();
      if (saved) localStorage.setItem(LANG_KEY, saved); else localStorage.removeItem(LANG_KEY);
      vi.spyOn(navigator, "language", "get").mockReturnValue(browser);
      adoptGuideShell("/gift-guides/her", false);
      expect(shell() !== null, `${saved} ${browser}`).toBe(kept);
      vi.restoreAllMocks();
    }
    expect(cases.length).toBeGreaterThan(3);
  });

  it("hides the page under the shell from screen readers and Tab until the drop, and leaves others' aria-hidden alone", () => {
    boot();
    adoptGuideShell("/gift-guides", false);
    expect(root().hasAttribute("inert")).toBe(true);
    expect(root().getAttribute("aria-hidden")).toBe("true");
    expect(shell()!.hasAttribute("aria-hidden")).toBe(false);
    dropGuideShell();
    expect(root().hasAttribute("inert")).toBe(false);
    expect(root().hasAttribute("aria-hidden")).toBe(false);
    // Not adopted (signed in): #root is never touched, and a drop does not clear what someone else set.
    boot();
    root().setAttribute("aria-hidden", "true");
    adoptGuideShell("/gift-guides", true);
    dropGuideShell();
    expect(root().getAttribute("aria-hidden")).toBe("true");
    expect(root().hasAttribute("inert")).toBe(false);
  });

  it("the time limit uncovers the page and keeps a scrolled visitor's place", () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    boot();
    adoptGuideShell("/gift-guides/her", false);
    Object.defineProperty(shell()!, "scrollTop", { value: 640, configurable: true });
    vi.advanceTimersByTime(SHELL_MAX_MS);
    expect(shell()).toBeNull();
    expect(root().hasAttribute("inert")).toBe(false);
    expect(root().hasAttribute("aria-hidden")).toBe(false);
    expect(spy).toHaveBeenCalledWith(0, 640);
  });

  it("gifts opened from the shell are logged once when the app is up; other links are not", () => {
    boot();
    adoptGuideShell("/gift-guides/her", false);
    const [gift, other] = [...shell()!.querySelectorAll("a")];
    for (const a of [gift, other]) a.addEventListener("click", (e) => e.preventDefault());
    gift.click();
    other.click();
    gift.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    gift.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 2 }));
    const sent: string[] = [];
    flushShellGiftOuts((href) => sent.push(href));
    flushShellGiftOuts((href) => sent.push(href));
    expect(sent).toEqual(["https://amzn.to/a", "https://amzn.to/a"]);
    const page = blankComments(readFileSync("src/pages/info/GiftGuides.tsx", "utf8"));
    expect(page).toContain('flushShellGiftOuts((href) => track("gift_out_click", { href }));');
    delete (window as Window & { __lhShellOut?: string[] }).__lhShellOut;
  });
});
