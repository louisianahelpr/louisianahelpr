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
 */
import { describe, expect, it, vi } from "vitest";
import { GUIDE_SHELL_ID, guideShellOverlay, trimGuideMarkup } from "@/lib/guideShell.mjs";
import { dropGuideShell } from "@/boot/guideShellDrop";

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
