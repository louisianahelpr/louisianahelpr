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
 * @mutate src/content/giftWishList.ts | export const WISH: typeof WISH_EN = inGuideLang(WISH_EN, "wishFull"); | export const WISH: typeof WISH_EN = WISH_EN;
 * @mutate src/content/giftListsManage.ts | export const LISTS: typeof LISTS_EN = inGuideLang(LISTS_EN, "lists"); | export const LISTS: typeof LISTS_EN = LISTS_EN;
 * @mutate src/content/giftGuideFun1120.ts | export const FUN_WORDS: typeof FUN_WORDS_EN = inGuideLang(FUN_WORDS_EN, "fun"); | export const FUN_WORDS: typeof FUN_WORDS_EN = FUN_WORDS_EN;
 * @mutate src/content/printablesMaker.ts | export const PRINTABLES_WORDS: typeof PRINTABLES_WORDS_EN = inGuideLang(PRINTABLES_WORDS_EN, "printables"); | export const PRINTABLES_WORDS: typeof PRINTABLES_WORDS_EN = PRINTABLES_WORDS_EN;
 * @mutate src/content/giftQuiz.ts | export const QUIZ_TEXT: typeof QUIZ_TEXT_EN = inGuideLang(QUIZ_TEXT_EN, "quizText"); | export const QUIZ_TEXT: typeof QUIZ_TEXT_EN = QUIZ_TEXT_EN;
 * @mutate src/content/giftGuideDealsWords.ts | export const DEALS_WORDS: typeof DEALS_WORDS_EN = inGuideLang(DEALS_WORDS_EN, "deals"); | export const DEALS_WORDS: typeof DEALS_WORDS_EN = DEALS_WORDS_EN;
 * @mutate src/content/sbsFeaturedLocal.ts | export const SBS_SAYS: SbsSays = inGuideLang(SBS_SAYS_EN, "sbsSays"); | export const SBS_SAYS: SbsSays = SBS_SAYS_EN;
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
import { WISH } from "@/content/giftWishList";
import { LISTS } from "@/content/giftListsManage";
import { DUPE } from "@/content/giftGuideDupes";
import { EXTRAS_WORDS } from "@/content/giftGuideExtras1120";
import { FUN_WORDS } from "@/content/giftGuideFun1120";
import { QUIZ_TEXT, quizForWords } from "@/content/giftQuiz";
import { CARD_WORDS, DEALS_WORDS, DEAL_NAMES, GUIDE_BITS, SMALL_BIZ_WORDS } from "@/content/giftGuideDealsWords";
import { DEAL_EVENTS, STEAL_CATEGORIES } from "@/content/giftGuideDeals.mjs";
import { SMALL_BIZ_CATEGORIES } from "@/content/giftGuideSmallBiz.mjs";
import { SAMS_BF_WORDS } from "@/content/samsClubBlackFriday1125";
import { SBS_SAYS, SBS_WORDS, sbsFieldError } from "@/content/sbsFeaturedLocal";
import { PRINTABLES, PRINTABLE_TEXT } from "@/content/printables";
import { NAME_FONTS, PRINTABLES_WORDS } from "@/content/printablesMaker";
import { ALERT_WORDS } from "@/lib/giftPriceAlertsApi";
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

  // FTU-1507 / FTU-1026: each table a guide page reads beside giftGuides, under the key it is wrapped with.
  const TABLES: Record<string, object> = {
    wishFull: WISH, lists: LISTS, dupe: DUPE, finder: EXTRAS_WORDS, fun: FUN_WORDS, alerts: ALERT_WORDS, printables: PRINTABLES_WORDS,
    deals: DEALS_WORDS, dealCards: CARD_WORDS, bits: GUIDE_BITS, smallBiz: SMALL_BIZ_WORDS, sams: SAMS_BF_WORDS, sbs: SBS_WORDS, sbsSays: SBS_SAYS,
  };

  it("every word table beside giftGuides has a Spanish twin for each word (FTU-1507 / FTU-1026)", () => {
    const missing = Object.entries(TABLES).flatMap(([root, table]) => {
      const words = leaves(table);
      expect(words.length, root).toBeGreaterThan(2);
      return words.map((p) => `${root}.${p}`).filter((p) => !esHas(p));
    });
    expect(missing).toEqual([]);
  });

  it("the wish list, My lists, the fun tools and the printables read Spanish", () => {
    spanish();
    expect(FUN_WORDS.swipeRemove).toBe("Quitar");
    expect(PRINTABLES_WORDS.savePdf).toBe("Guardar como PDF");
    expect(PRINTABLES_WORDS.addRow("tag")).toBe("Agregar otra etiqueta");
    for (const [root, table] of Object.entries(TABLES)) {
      const es = giftGuidesEs[root as keyof typeof giftGuidesEs] as Record<string, unknown>;
      const key = Object.keys(es).find((k) => typeof es[k] === "string");
      if (!key) continue; // only nested words (sbsSays): asserted by name below
      expect((table as Record<string, unknown>)[key], root).toBe(es[key]);
    }
  });

  it("the deals days, their cards and the small businesses read Spanish", () => {
    spanish();
    expect(DEALS_WORDS.whenShown("2026-11-20", "2026-11-30", "2026-11-22")).toBe("Del 20 nov al 30 nov");
    expect(DEALS_WORDS.whenShown(undefined, "2026-11-30", "2026-11-30")).toBe("Termina hoy");
    expect(DEALS_WORDS.whenShown("2026-11-20", undefined, "2026-11-22")).toBe("Sin fecha de fin indicada");
    expect(sbsFieldError("category", "required")).toBe("Elija una categoría.");
    expect(sbsFieldError("link", "no such code")).toBe("Revise este campo.");
    const names = [...DEAL_EVENTS.flatMap((e) => [e.pageTitle, e.lead]), ...STEAL_CATEGORIES.map((c) => c.title), ...SMALL_BIZ_CATEGORIES];
    expect(names.length).toBeGreaterThan(15);
    // Small Business Saturday is the day's own name, as Black Friday is.
    expect(names.filter((n) => DEAL_NAMES.name(n) === n)).toEqual(["Small Business Saturday"]);
  });

  it("the quiz's answers read Spanish, every one of them", () => {
    spanish();
    const labels = [...readFileSync("src/content/giftQuiz.ts", "utf8").matchAll(/\blabel: "([^"]+)"/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(20);
    // A price band is the same in both languages.
    const same = [...new Set(labels.filter((l) => QUIZ_TEXT.label(l) === l))].sort();
    expect(same).toEqual(["$100+", "$25–$50", "$50–$75", "$75–$100"]);
    expect(quizForWords({ who: "kids", age: "6-8" })).toBe("niños de 6 a 8 años");
  });

  it("every printable's title, blurb, design and box label has Spanish words", () => {
    spanish();
    const shown = new Set<string>(NAME_FONTS.map((f) => f.label));
    const walk = (o: unknown) => {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v !== "string") walk(v);
        else if (["title", "blurb", "label", "name", "placeholder"].includes(k)) shown.add(v);
      }
    };
    walk(PRINTABLES);
    expect(shown.size).toBeGreaterThan(50);
    // "Mia" is a name, typed into the letter's box as an example.
    expect([...shown].filter((w) => PRINTABLE_TEXT.text(w) === w)).toEqual(["Mia"]);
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
