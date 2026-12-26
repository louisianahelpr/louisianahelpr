/**
 * GUARD (round 4 design audit D-002, owner's final DECISIONS.md 2026-12-22, picture new-look-jobs.png: the signed-out
 * phone header is the logo on the left and "Join / Log in" on the right, no icon row). It replaces the 11-22 bar of
 * Jobs, Declutter and gift icons.
 *
 * On the shared public bar (Navbar), signed out:
 *  - below 480 the row is the logo and the plain "Join / Log in" words, the same on every public page;
 *  - from 480 to md the section words come back (Jobs, Declutter, gift icon + Guides) with the solid button;
 *  - the landing's bar is the SAME bar as every other page's, and from md up nothing changed.
 *
 * @mutate src/lib/i18n/enFrontDoor.ts | "fd.nav.helprHome": "Louisiana Helpr home", | "fd.nav.helprHome": "Helpr home",
 * @mutate src/components/Navbar.tsx | const NAV_LINK_FROM_480 = "max-[479px]:hidden"; | const NAV_LINK_FROM_480 = "";
 * @mutate src/components/Navbar.tsx | className="max-[479px]:hidden rounded-full px-4 sm:px-5 btn-press | className="rounded-full px-4 sm:px-5 btn-press
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

import Navbar from "@/components/Navbar";
import { giveawayLinkShows } from "@/components/giftGuidesPromoGate";

afterEach(cleanup);

const cls = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
const BREAKPOINT: Record<string, number> = { sm: 640, md: 768, lg: 1024 };
/** The value of the last class matching `pick` that applies at width `w` (base, then max-[n], then min-[n]/sm/md/lg). */
function at(el: Element, w: number, pick: (util: string) => string | null): string | null {
  let best: { order: number; v: string } | null = null;
  for (const token of cls(el)) {
    const cut = token.lastIndexOf(":");
    const prefix = cut < 0 ? "" : token.slice(0, cut);
    const util = cut < 0 ? token : token.slice(cut + 1);
    const v = pick(util);
    if (v === null) continue;
    let order: number;
    if (prefix === "") order = 0;
    else if (/^max-\[\d+px\]$/.test(prefix)) { if (w > Number(prefix.slice(5, -3))) continue; order = 1; }
    else if (/^min-\[\d+px\]$/.test(prefix)) { const n = Number(prefix.slice(5, -3)); if (w < n) continue; order = 2 + n / 1e5; }
    else if (prefix in BREAKPOINT) { if (w < BREAKPOINT[prefix]) continue; order = 2 + BREAKPOINT[prefix] / 1e5; }
    else continue;
    if (!best || order >= best.order) best = { order, v };
  }
  return best?.v ?? null;
}
const shown = (el: Element, w: number) => at(el, w, (u) => (["hidden", "block", "inline", "flex", "inline-flex"].includes(u) ? u : null)) !== "hidden";
const srOnly = (el: Element, w: number) => at(el, w, (u) => (u === "sr-only" || u === "not-sr-only" ? u : null)) === "sr-only";

const PAGES: { path: string; landing: boolean }[] = [
  { path: "/", landing: true },
  { path: "/gift-guides/her", landing: false },
  { path: "/gift-guides", landing: false },
  { path: "/browse", landing: false },
  { path: "/declutter", landing: false },
];
const PHONE_WIDTHS = [320, 360, 375, 390, 414, 430, 479];

function bar(path: string, landing: boolean) {
  const r = render(<MemoryRouter initialEntries={[path]}><Navbar landing={landing} /></MemoryRouter>);
  const nav = r.container.querySelector('nav[aria-label="Primary"]')!;
  return { r, nav };
}
/** What a phone below 480 sees in the bar, in order: each shown link's icon, or its visible words. */
function phoneRow(nav: Element, w: number): string[] {
  return [...nav.querySelectorAll("a")].filter((a) => shown(a, w)).map((a) => {
    const svg = a.querySelector("svg");
    // A word counts only when it and every box between it and the link are shown (the logo's words hide as a group).
    const shownIn = (el: Element): boolean => el === a || (shown(el, w) && !!el.parentElement && shownIn(el.parentElement));
    const words = [...a.querySelectorAll("span")].filter((s) => s.children.length === 0 && s.textContent && shownIn(s) && !srOnly(s, w)).map((s) => s.textContent!.trim());
    const icon = svg && shown(svg, w) ? [...svg.classList].find((c) => c.startsWith("lucide-") && c !== "lucide") ?? "svg" : null;
    return [icon, ...words].filter(Boolean).join(" ") || (a.querySelector("[data-helpr-lockup]") ? "logo" : a.textContent!.trim());
  });
}

describe("D-002: the signed-out phone bar is the logo and Join / Log in, the same on the landing as everywhere", () => {
  it.each(PAGES)("$path: below 480 it reads logo · Join / Log in; from 480 the section words come back", ({ path, landing }) => {
    const { nav } = bar(path, landing);
    for (const w of PHONE_WIDTHS) {
      // Owner 2026-12-15: the H + LOUISIANA / Helpr lockup; below 360 its words step aside so "Join / Log in" fits (measured).
      expect(phoneRow(nav, w), `${path} ${w}`).toEqual([w < 360 ? "logo" : "Louisiana Helpr", "Join / Log in"]);
    }
    // Every link a phone sees is 44px tall.
    for (const a of [...nav.querySelectorAll("a")].filter((x) => shown(x, 375) && !x.querySelector("[data-helpr-lockup]"))) expect(cls(a)).toContain("h-11");
    // From 480 to md the words come back, the gift icon beside "Guides".
    expect(phoneRow(nav, 520)).toEqual(["Louisiana Helpr", "Jobs", "Declutter", "lucide-gift Guides", "Join / Log in"]);
  });

  // CI smoke 12-15 (axe label-content-name-mismatch, WCAG 2.5.3 Label in Name): the logo link shows "Louisiana Helpr",
  // so its accessible name must contain those words.
  it("the logo link's name contains the words the lockup shows", () => {
    const { nav } = bar("/", true);
    const logo = nav.querySelector("a[aria-label] [data-helpr-lockup]")!.closest("a")!;
    const shownWords = logo.querySelector("[data-helpr-lockup]")!.textContent!.replace(/\s+/g, " ").trim();
    expect(shownWords).toBe("Louisiana Helpr");
    expect(logo.getAttribute("aria-label")!.toLowerCase()).toContain(shownWords.toLowerCase());
  });

  it("the landing's bar is the same bar as the guide pages' (same links, classes, order and spacing)", () => {
    const shape = (path: string, landing: boolean) => {
      const { r, nav } = bar(path, landing);
      const row = nav.firstElementChild!;
      const out = JSON.stringify({
        row: cls(row),
        group: cls(row.children[1]),
        items: [...row.children[1].children].map((c) => [c.tagName, c.getAttribute("href"), cls(c).filter((k) => k !== "aria-current"), [...c.querySelectorAll("*")].map((d) => cls(d).join(" "))]),
      });
      r.unmount();
      return out;
    };
    const landing = shape("/", true);
    expect(landing.length).toBeGreaterThan(500);
    expect(landing).toBe(shape("/gift-guides/her", false));
    // /browse adds Home from md up (V-098, audit 12-25); every other item is the same.
    const browse = JSON.parse(shape("/browse", false)) as { items: unknown[][] };
    expect(browse.items[0][1]).toBe("/");
    expect(landing).toBe(JSON.stringify({ ...browse, items: browse.items.slice(1) }));
  });

  it("from md up nothing changed: the words, the full Holiday gift guides link, Log in and Join free", () => {
    const { nav } = bar("/gift-guides/her", false);
    const rows = [768, 1024, 1440].map((w) => [...nav.querySelectorAll("a")].filter((a) => shown(a, w)).map((a) =>
      [...a.querySelectorAll("span")].filter((s) => s.children.length === 0 && s.textContent && shown(s, w) && !srOnly(s, w)).map((s) => s.textContent!.trim()).join(" ") || a.textContent!.trim()));
    // V-052 (fix queue 12-3 Q3-04): Dec 1 to 25 the website adds a "25 Days" link beside the gift guides, from 1180 up only (NEW-11).
    const giveaway = giveawayLinkShows(false);
    [768, 1024, 1440].forEach((w, i) =>
      expect(rows[i], `${w}px`).toEqual(["Louisiana Helpr", "Jobs", "Declutter", "Holiday gift guides", ...(giveaway && w >= 1180 ? ["25 Days"] : []), "Log in", "Join free"]));
  });

  // @mutate src/pages/helprs/FindHelprs.tsx | topLevelForGuests | data-top
  it("the pages these links open (Helprs near you, Post a job) are top level for a guest: logo row, no back arrow", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    expect(read("src/pages/helprs/FindHelprs.tsx")).toContain("topLevelForGuests");
    expect(read("src/pages/post-job/PostJob.tsx")).toContain('topLevelForGuests={form.step === "entry" && !form.entryPanel}');
    expect(read("src/components/AppPage.tsx")).toContain("hideBack={guestFrame && topLevelForGuests}");
  });
});
