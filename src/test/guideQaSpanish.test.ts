/**
 * FTU-1507: a gift guide's "Common questions" reads Spanish for a Spanish reader. guideQa.mjs writes the English
 * sentences from the page's rows; giftGuidesEsQa.ts has a pattern per sentence. This runs the real questions of every page
 * (each catalog, themed and sponsors guide, the deals days, Small Business Saturday, the Holiday Hub) on several days
 * through it, so a sentence changed or added in English with no Spanish pattern fails here.
 *
 * @mutate src/content/giftGuidesEsQa.ts | "¿Qué tan recientes son los precios?" | "How current are the prices?"
 * @mutate src/content/giftGuidesEsQa.ts | "Sí, todos los patrocinadores hacen envíos." | "Yes, every sponsor ships."
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSeoData } from "@/prerender/seoData";
import { QA_WORDS } from "@/content/giftGuideQaWords";
import { __setGuideSpanishForTests } from "@/content/giftGuidesLang";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { setCurrentLang } from "@/lib/i18n/currentLang";
import { catalogGuideQa, dealsDayQa, holidayHubQa, smallBizQa, updatedLine, type QaItem } from "@/lib/guideQa.mjs";
import { GUIDE_SEARCH } from "@/content/guideSearch.mjs";
import { themeGuideSearch } from "@/content/themeGuideSearch.mjs";
import { THEME_GUIDE_NAMES_1124, isDealTheme } from "@/content/giftGuideLive.mjs";
import { themeSearchPicks, type SeoData } from "@/lib/seoBodies.mjs";
import { STORE_CODES } from "@/content/giftGuideDealCounts";
import DEALS from "@/content/giftGuideDeals.json";
import type { Deal } from "@/content/giftGuideDeals.mjs";
import smallBiz from "@/content/giftGuideSmallBiz.json";
import { SMALL_BIZ_CATEGORIES } from "@/content/giftGuideSmallBiz.mjs";
import { HOLIDAY_LIGHTS } from "@/content/holidayHub/lights.mjs";
import { HOLIDAY_EVENTS } from "@/content/holidayHub/events.mjs";

const DAYS = ["2026-11-22", "2026-11-27", "2026-12-01", "2026-12-21", "2026-12-26", "2027-01-10"]; // the last two: after the giveaway ("ran from")
const data = (await buildSeoData()) as SeoData;
type Guide = { qa?: never[]; count: number };
const guides = data.guides as unknown as Record<string, Guide>;

const all: { from: string; x: QaItem }[] = [];
const add = (from: string, xs: QaItem[]) => xs.forEach((x) => all.push({ from, x }));
for (const day of DAYS) {
  for (const [slug, g] of Object.entries(guides)) if (g.qa?.length) add(`${slug} ${day}`, catalogGuideQa(slug, g.qa, day));
  for (const slug of ["black-friday", "cyber-monday"]) {
    for (const listed of [{ codes: 3, sales: 9 }, { codes: 1, sales: 0 }]) add(`${slug} ${day}`, dealsDayQa(slug, DEALS as Deal[], day, { ...listed, storeCodes: STORE_CODES }));
    add(`${slug} none ${day}`, dealsDayQa(slug, [], day, { codes: 0, sales: 0, storeCodes: [] }));
    add(`${slug} one ${day}`, dealsDayQa(slug, [], day, { codes: 1, sales: 0, storeCodes: [] }));
  }
  add(`holidays ${day}`, holidayHubQa(HOLIDAY_LIGHTS, HOLIDAY_EVENTS, day));
}
const shops = smallBiz as { name: string; town?: string; category?: string; ships?: string }[];
add("small-biz", smallBizQa(shops, SMALL_BIZ_CATEGORIES));
add("small-biz ships", smallBizQa(shops.filter((s) => s.ships === "ships"), SMALL_BIZ_CATEGORIES));
add("small-biz local", smallBizQa(shops.filter((s) => s.ships !== "ships"), SMALL_BIZ_CATEGORIES));

/** English words the sentences are made of: none is part of a gift, store or place list's Spanish frame. */
const FRAME = /\b(This guide|this page|has \d|gifts? (?:from|under|at)|A few:|The priciest|Each gift|more stores?|right now|store sales?|stays listed|sponsors? (?:ship|sell|are|include)|light displays?|of them are free|coming up|Prices)\b|\(from \$|\band \d+ more\b/;

/** A store's own words for its sale stay as the store wrote them, in brackets after its name. */
const ours = (s: string) => s.replace(/\([^()]*\boff\b[^()]*(?:\([^()]*\)[^()]*)*\)/g, "");

beforeAll(() => {
  __setGuideSpanishForTests(giftGuidesEs);
  setCurrentLang("es");
});
afterAll(() => {
  setCurrentLang("en");
  __setGuideSpanishForTests(null);
});

describe("FTU-1507: the guides' Common questions in Spanish", () => {
  it("covers every kind of page", () => {
    for (const kind of ["her", "him", "kids", "25-days-sponsors", "lego", "black-friday", "cyber-monday", "small-biz", "holidays"]) {
      expect(all.filter((q) => q.from.startsWith(kind)).length, kind).toBeGreaterThan(0);
    }
  });

  it("every question and answer has its Spanish, with every number it had", () => {
    const seen = new Set<string>();
    const bad: string[] = [];
    for (const { from, x } of all) {
      const es = QA_WORDS.item(x);
      if (!es.q.startsWith("¿") || es.a === x.a || FRAME.test(ours(es.a))) bad.push(`${from}: ${x.q} | ${es.q} | ${es.a}`);
      const dollars = (s: string) => (s.match(/\$\d+/g) ?? []).sort().join();
      const counts = (s: string) => (s.match(/\((\d+)\)/g) ?? []).sort().join();
      if (counts(es.a) !== counts(x.a)) bad.push(`${from}: counts moved in ${es.a}`);
      if (x.a.startsWith("This guide") && dollars(es.a) !== dollars(x.a)) bad.push(`${from}: prices moved in ${es.a}`);
      if (process.env.SHOW_QA && !seen.has(x.q)) console.log(`${x.a}\n   ${es.q}\n   ${es.a}`);
      seen.add(x.q);
    }
    expect(bad).toEqual([]);
  });

  it("the intro, the Updated day and the headings", () => {
    const intros = Object.values(GUIDE_SEARCH).map((g) => g.intro);
    for (const [slug, name] of Object.entries(THEME_GUIDE_NAMES_1124)) {
      const g = guides[slug];
      const t = g && themeGuideSearch(name, themeSearchPicks(g as never), g.count, "2026-12-01", { deals: isDealTheme(slug) });
      if (t) intros.push(t.intro);
    }
    expect(intros.length).toBeGreaterThan(8);
    for (const line of intros) {
      const es = QA_WORDS.intro(line);
      if (process.env.SHOW_QA) console.log(es);
      expect(es, line).toMatch(/^(Ideas de regalos|Regalos|Ofertas) /);
      expect(es, line).not.toMatch(/\b(gift|every|each|from|and|with|stuffers|clothes)\b/i);
    }
    expect(QA_WORDS.updated(updatedLine("2026-11-22"))).toBe("Actualizado el 22 de noviembre de 2026");
    expect(QA_WORDS.title).toBe("Preguntas frecuentes");
    expect(QA_WORDS.about).toBe("Sobre esta guía");
  });
});
