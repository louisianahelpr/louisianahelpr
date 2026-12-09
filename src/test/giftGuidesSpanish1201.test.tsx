/**
 * Audit 11-30 #55 (round 2): in Español the gift guides, their menu, the Kids filters, the wish list hearts and the
 * Holiday Hub banner stayed English (the guides were shared in Spanish Facebook groups).
 *
 * Held here: with the reader in Spanish and the guides' Spanish chunk in, giftGuides / WISH_CORE / HINTS read Spanish
 * (also through a reference taken at module scope, as GiftGuideMenuHint keeps `const W = G.menuHint`); English readers
 * and a Spanish reader whose chunk has not arrived read the English, never a blank; the head row reads "Guías de
 * regalos" with the phone-hidden word last; the Spanish is its own chunk (no static import). Inventory: every English
 * word leaf in giftGuides has a Spanish twin, except the EXACT list below of words that stay English on purpose (Amazon's
 * statement, prices, the owner's ShopMy sections, a link); the list fails both ways.
 *
 * @mutate src/content/giftGuidesLang.ts |       return twin === undefined ? v : twin; |       return v;
 * @mutate src/content/giftGuidesLang.ts |           const twin = getLang() === "es" ? esAt(here) : undefined; |           const twin = undefined;
 * @mutate src/content/giftGuidesLang.ts |       if (isPlain(v)) return wrap(v, here); |       if (isPlain(v)) return v;
 * @mutate src/content/giftGuidesEs.ts |   sortHighLow: "Precio: de mayor a menor", |   sortHighLow: "Price: high to low",
 * @mutate src/content/giftWishListCore.ts | export const WISH_CORE: typeof WISH_CORE_EN = inGuideLang(WISH_CORE_EN, "wish"); | export const WISH_CORE: typeof WISH_CORE_EN = WISH_CORE_EN;
 * @mutate src/pages/info/giftGuides/GuidesHeadRow.tsx |   const name = headName(G.headerTitle); |   const name = G.headerTitle;
 * @mutate src/pages/info/GiftGuides.tsx | label: G.kidLabel(a.id, a.label) | label: a.label
 */
import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { HINTS, WISH_CORE } from "@/content/giftWishListCore";
import { __setGuideSpanishForTests } from "@/content/giftGuidesLang";
import { setCurrentLang } from "@/lib/i18n/currentLang";
import { GuidesHeadRow } from "@/pages/info/giftGuides/GuidesHeadRow";
import { blankComments } from "./helpers/blankNonCode";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", p), "utf8"));

function spanish(loaded = true) {
  setCurrentLang("es");
  __setGuideSpanishForTests(loaded ? giftGuidesEs : null);
}

afterEach(() => {
  setCurrentLang("en");
  __setGuideSpanishForTests(null);
});

/** Paths (dot-joined) of giftGuides' word leaves that stay English in Spanish, on purpose. EXACT. */
const STAYS_ENGLISH = [
  "amazonStatement", // Amazon Associates Operating Agreement: the exact statement, word for word
  "disclosure", // the full English line; the footer draws disclosureLead (Spanish) + amazonStatement
  "primeTrial.href",
  "priceApprox", // "~$24"
  "priceSectionCount", // " (12)"
  "priceSection.25-to-50",
  "priceSection.50-to-75",
  "priceSection.75-to-100",
  "priceSection.100-and-up",
  "sponsorRow.allHref",
  "pageBanners.*.tint",
].sort();

function leaves(o: unknown, path: string[] = []): string[] {
  if (Array.isArray(o)) return [path.join(".")];
  if (o && typeof o === "object") return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => leaves(v, [...path, k]));
  return typeof o === "string" || typeof o === "function" ? [path.join(".")] : [];
}

function esHas(path: string): boolean {
  let n: unknown = giftGuidesEs;
  for (const k of path.split(".")) {
    if (!n || typeof n !== "object" || Array.isArray(n)) return false;
    n = (n as Record<string, unknown>)[k];
  }
  return n !== undefined;
}

describe("gift guides in Spanish (audit 11-30 #55)", () => {
  it("English readers read the English words", () => {
    expect(G.sortHighLow).toBe("Price: high to low");
    expect(G.filterShown(134, 278)).toBe("134 of 278 gifts");
    expect(G.menuHint.after).toBe("for deals, free printables & more");
    expect(WISH_CORE.title).toBe("My Wish List");
    expect(G.kidLabel("teens", "Teens")).toBe("Teens");
  });

  it("a Spanish reader reads Spanish, through module-scope references too", () => {
    const W = G.menuHint; // taken while English, as GiftGuideMenuHint.tsx does at module scope
    const shown = G.filterShown;
    spanish();
    expect(G.sortHighLow).toBe("Precio: de mayor a menor");
    expect(G.sortTop).toBe("Recomendados");
    expect(W.after).toBe("para ofertas, imprimibles gratis y más");
    expect(shown(134, 278)).toBe("134 de 278 regalos");
    expect(G.priceSection["stocking-stuffers"]).toBe("Regalitos para la media de menos de $10");
    expect(G.priceSection["25-to-50"]).toBe("$25–$50");
    expect(G.kidLabel("teens", "Teens")).toBe("Adolescentes");
    expect(G.guideLead("gifts for")).toBe("regalos para");
    expect(G.guideTitle("Kids")).toBe("Niños");
    expect(G.guideTitle("Monster Jam")).toBe("Monster Jam");
    expect(G.menuTool("/gift-guides/planner", "Gift planner")).toBe("Planificador de regalos");
    expect(G.pageBanners["/holidays"].title).toBe("Luces de Navidad y eventos navideños");
    expect(G.pageBanners["/holidays"].tint).toBe("green");
    expect(G.amazonStatement).toBe("As an Amazon Associate, Louisiana Helpr earns from qualifying purchases.");
    expect(WISH_CORE.title).toBe("Mi lista de deseos");
    expect(WISH_CORE.saveLabel("Yeti")).toBe("Guardar Yeti en Mi lista de deseos");
    expect(HINTS.seeList).toBe("Ver lista");
  });

  it("before the Spanish chunk arrives, a Spanish reader sees English, never a blank", () => {
    spanish(false);
    expect(G.sortHighLow).toBe("Price: high to low");
    expect(G.filterShown(1, 1)).toBe("1 of 1 gift");
  });

  it("the head row reads \"Guías de regalos\", the phone-hidden word last", () => {
    spanish();
    const { container } = render(<MemoryRouter><GuidesHeadRow backTo="/gift-guides" titleIsH1 /></MemoryRouter>);
    const name = container.querySelector("[data-gift-head-name]")!;
    expect(name.textContent).toBe("Guías de regalos navideños");
    expect(name.querySelector(".gg-head-holiday")?.textContent).toBe(" navideños");
  });

  it("every English word has a Spanish twin, except the exact stays-English list", () => {
    const en = leaves(JSON.parse(JSON.stringify(G, (_k, v) => (typeof v === "function" ? "fn" : v))) as unknown);
    const words = en.filter((p) => p !== "sections" && !p.startsWith("sections."));
    expect(words.length).toBeGreaterThan(150);
    const missing = words.filter((p) => !esHas(p)).map((p) => p.replace(/^pageBanners\.[^.]+\.tint$/, "pageBanners.*.tint"));
    expect([...new Set(missing)].sort()).toEqual(STAYS_ENGLISH);
  });

  it("the Spanish is its own chunk: nothing imports giftGuidesEs statically", () => {
    expect(read("src/content/giftGuidesLang.ts")).toContain('import("./giftGuidesEs")');
    for (const f of ["src/content/giftGuides.ts", "src/content/giftGuidesLang.ts", "src/content/giftWishListCore.ts", "src/pages/info/GiftGuides.tsx"]) {
      expect(read(f)).not.toMatch(/^import [^;]*giftGuidesEs/m);
    }
  });

  it("the guides page roots follow the language", () => {
    expect(read("src/pages/info/GiftGuides.tsx")).toMatch(/\n {2}useGuideWords\(\);/);
    expect(read("src/pages/info/holidays/HolidayHub.tsx")).toMatch(/\n {2}useGuideWords\(\);/);
    expect(read("src/pages/info/giftGuides/fun/FunPage.tsx")).toMatch(/\n {2}useGuideWords\(\);/);
    const page = read("src/pages/info/GiftGuides.tsx");
    expect(page).toContain("label: G.kidLabel(a.id, a.label)");
    expect(page).toContain("title: G.guideTitle(guide.title)");
  });
});
