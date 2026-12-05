import type { CatalogPick } from "@/content/giftGuideCatalog";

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
