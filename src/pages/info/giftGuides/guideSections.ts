import type { CatalogPick } from "@/content/giftGuideCatalog";
import { giftGuides as G } from "@/content/giftGuides";
import { PRICE_SECTIONS, STOCKING_SECTION_ID, priceSectionId, shownDollars } from "@/lib/pickPriceShown.mjs";

/** The section helpers of a guide's list (moved out of GiftGuideView.tsx to keep it under the component size limit). */

/**
 * A list split at each change of its picks' section (store-amazon's "Louisiana Helpr Picks", "By person"...; design
 * audit 11-18 #3). A list with no sections is one untitled run; a pick with none joins the run before it.
 */
export const sectionsOf = (picks: CatalogPick[]) => {
  const runs: { title?: string; id?: string; picks: { start: number; rows: CatalogPick[] } }[] = [];
  picks.forEach((p, i) => {
    const last = runs[runs.length - 1];
    if (last && (!p.section || p.section === last.title)) last.picks.rows.push(p);
    else runs.push({ title: p.section, id: p.sectionId, picks: { start: i + 1, rows: [p] } });
  });
  return runs;
};

/** A merged guide's sections (1120), in order: [id, title, the pick count up to and including it]. */
export const sectionNav = (picks: CatalogPick[]) => {
  const out: { id: string; title: string; end: number }[] = [];
  picks.forEach((p, i) => {
    if (!p.sectionId || !p.section) return;
    const last = out[out.length - 1];
    if (last && last.id === p.sectionId) last.end = i + 1;
    else out.push({ id: p.sectionId, title: p.section, end: i + 1 });
  });
  return out;
};

/**
 * V-513 (fix queue 1203 Q3-13): one price section's rows by the dollars each card shows, cheapest first ("low") or dearest
 * first ("high"). Stable, so same-price rows (a brand's two designs, owner 11-22) keep their order. Never mutates.
 */
export const byShownPrice = <T extends { price?: number }>(rows: readonly T[], dir: "low" | "high"): T[] => {
  const sign = dir === "high" ? -1 : 1;
  return rows.map((p, i) => ({ p, i })).sort((a, b) => sign * (shownDollars(a.p.price) - shownDollars(b.p.price)) || a.i - b.i).map((x) => x.p);
};

/** V-507: a search page over $25 ("Kids gifts under $50", "Gifts for her under $100") opens on its top price band. */
export const topBandFirst = (under: number | undefined): boolean => under !== undefined && under > 25;

/** V-507: price-section runs (each already in its own order) with the dearest band first. Stable within a band. */
export const byBandDown = <T extends { price?: number }>(rows: readonly T[]): T[] => {
  const rank = (p: T) => PRICE_SECTIONS.findIndex((s) => s.id === priceSectionId(p.price));
  return rows.map((p, i) => ({ p, i })).sort((a, b) => rank(b.p) - rank(a.p) || a.i - b.i).map((x) => x.p);
};

/**
 * V-520 / V-497 (fix queue 1203 Q3-13): a search page's price section names. The first is the plain band "Under $10"
 * (not "Stocking stuffers", which read as the wrong page on Secret Santa), and the band holding the page's ceiling ends
 * there ("$10–$15" on the coworkers page under $15, never "$10–$25").
 */
export const searchSectionName = (id: string, under: number): string => {
  if (id === STOCKING_SECTION_ID) return G.searchStockingSection;
  const at = PRICE_SECTIONS.findIndex((s) => s.id === id);
  const band = PRICE_SECTIONS[at];
  if (band && at > 0 && under < band.max) return G.priceSectionTo(PRICE_SECTIONS[at - 1].max, under);
  return G.priceSection[id as keyof typeof G.priceSection] ?? id;
};

/** V-013: the pajama types the Kids guide holds back ("pajamas", and "kids-pajamas" on older rows). */
const PAJAMA_TYPES = new Set(["pajamas", "kids-pajamas"]);
/** V-013: how many pajama sets a Kids guide section shows before its other gifts. */
export const KIDS_GUIDE_PAJAMAS_FIRST = 3;

/**
 * V-013 (fix queue 1203 Q3-13 review): the Kids guide's "Under $10" opened on a wall of pajama sets (24 of its first 51
 * rows). Every pick stays (the owner decides guide items); in each section the first 3 pajama sets keep their place and
 * the rest move to the end of that section, in the order they had, so toys come first. Works on rows grouped by sectionId.
 */
export const pajamasLater = <T extends { sectionId?: string; type?: string }>(picks: readonly T[]): T[] => {
  const out: T[] = [];
  let i = 0;
  while (i < picks.length) {
    let j = i;
    while (j < picks.length && picks[j].sectionId === picks[i].sectionId) j += 1;
    let seen = 0;
    const later: T[] = [];
    for (const p of picks.slice(i, j)) {
      if (p.type && PAJAMA_TYPES.has(p.type) && ++seen > KIDS_GUIDE_PAJAMAS_FIRST) later.push(p);
      else out.push(p);
    }
    out.push(...later);
    i = j;
  }
  return out;
};
