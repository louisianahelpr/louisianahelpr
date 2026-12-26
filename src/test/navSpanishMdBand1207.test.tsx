/**
 * GUARD (exec review 12-07 E3, part 2): the Spanish public bar overflowed from md to about 830px. "Guías de regalos
 * navideños" (207px) and "Iniciar sesión" both show from md, so at 768 the logo touched "Trabajos" and "Únase gratis"
 * ended 11px from the edge (the gutter is 32px), and at 1024 the logo and first link were 1px apart (measured on live
 * www, ~/.lh-shots/exec-review-1207/shots/E3-nav-es-768.png). The full wording came back at xl and cut off "Únase" at
 * 1280 (Dec 22), so in Spanish the short gift-icon "Guías" link shows at every width; never both, never neither. English keeps the
 * full words from md up (owner 11-18), where it fits.
 *
 * @mutate src/components/Navbar.tsx |   const fullGuidesFrom = lang === "es" ? "hidden" : "hidden md:inline-flex"; |   const fullGuidesFrom = "hidden md:inline-flex";
 * @mutate src/components/Navbar.tsx | lang === "es" ? "hidden xl:inline-flex" : "hidden min-[1180px]:inline-flex" | "hidden lg:inline-flex"
 * @mutate src/components/Navbar.tsx |   const shortGuidesUntil = lang === "es" ? "" : "md:hidden"; |   const shortGuidesUntil = "md:hidden";
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true, ready: true }) }));

import Navbar from "@/components/Navbar";

afterEach(() => {
  cleanup();
  setLang("en");
});

const BP: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280 };
/** Whether a "hidden"/"inline-flex"/"flex" display class set leaves the element shown at width w (base, then breakpoints ascending). */
function shownAt(el: Element, w: number): boolean {
  let shown = true;
  let best = -1;
  for (const token of (el.getAttribute("class") ?? "").split(/\s+/)) {
    const [bp, util] = token.includes(":") ? token.split(":") : ["", token];
    if (!["hidden", "inline-flex", "flex", "block"].includes(util)) continue;
    const from = bp === "" ? 0 : BP[bp];
    if (from === undefined || w < from || from < best) continue;
    best = from;
    shown = util !== "hidden";
  }
  return shown;
}
const WIDTHS = [375, 640, 768, 800, 830, 1024, 1279, 1280, 1440];

describe("the public bar's gift guides link by language and width", () => {
  it("Spanish: the short Guías link at every width, never the full wording", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<MemoryRouter initialEntries={["/browse"]}><Navbar /></MemoryRouter>);
    const wide = screen.getByTestId("nav-gift-guides");
    const short = screen.getByTestId("nav-gift-guides-phone");
    expect(wide.textContent).toContain("Guías de regalos");
    expect(short.textContent).toContain("Guías");
    let checked = 0;
    for (const w of WIDTHS) {
      expect(shownAt(wide, w), `es ${w}: full`).toBe(false);
      expect(shownAt(short, w), `es ${w}: short`).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(8);
  });

  it("English: unchanged, the full Holiday gift guides from md (768) up, the short Guides below", () => {
    render(<MemoryRouter initialEntries={["/browse"]}><Navbar /></MemoryRouter>);
    const wide = screen.getByTestId("nav-gift-guides");
    const short = screen.getByTestId("nav-gift-guides-phone");
    expect(wide.textContent).toBe("Holiday gift guides");
    for (const w of WIDTHS) {
      expect(shownAt(wide, w), `en ${w}: full`).toBe(w >= 768);
      expect(shownAt(short, w), `en ${w}: short`).toBe(w < 768);
    }
  });
});
