// A store page's deal list, split out of GiftGuideView.tsx for the component size ratchet (land #5149).
import { useState } from "react";
import { giftGuides as G } from "@/content/giftGuides";
import type { CatalogGuide } from "@/content/giftGuideCatalog";
import { Button } from "@/components/ui/button";
import { GiftOut } from "./GiftOut";
import { START_OPEN } from "./startOpen";

/** Today in Louisiana, as YYYY-MM-DD (a deal shows through its end date). */
const todayInLouisiana = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());

/**
 * A store page's deals after ALL its picks (owner 2026-11-18: "add subsections for any store that has deals right now";
 * live audit r3 #1 High: Walmart's deals were ~3,500 px of photo-less rows and bare bold links BEFORE most picks). One
 * compact list in the Sales row style (the offer opening the deal, its end date on the same line): each deal page, then
 * the items a deal names that the picks above don't already hold (by link or name). The first few show, then
 * "See all deals (n)". A deal past its end date is hidden.
 */
const liveDeals = (guide: CatalogGuide) => {
  const today = todayInLouisiana();
  return (guide.deals ?? []).filter((d) => !d.ends || d.ends >= today);
};

/** The deal rows a store page lists, each link once and none already a pick on the page. */
const storeDealRows = (guide: CatalogGuide) => {
  const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");
  const seen = new Set<string>(guide.picks.flatMap((p) => [p.href, norm(p.name)]));
  const rows: { title: string; href: string; ends?: string }[] = [];
  const add = (title: string, href: string, ends?: string) => {
    if (seen.has(href) || seen.has(norm(title))) return;
    seen.add(href);
    seen.add(norm(title));
    rows.push({ title, href, ...(ends ? { ends } : {}) });
  };
  for (const d of liveDeals(guide)) {
    add(d.title, d.href, d.ends);
    for (const i of d.items ?? []) add(i.name, i.href, d.ends);
  }
  return rows;
};

/** Deal rows a store page shows before "See all deals". */
const STORE_DEALS_FIRST = 6;

export function StoreDeals({ guide }: { guide: CatalogGuide }) {
  // Owner 2026-11-22 ("make everything open expanded"): every deal row shows on arrival (START_OPEN).
  const [all, setAll] = useState(START_OPEN);
  const rows = storeDealRows(guide);
  if (rows.length === 0) return null;
  return (
    <section aria-label={G.dealsTitle} className="gg-store-deals" data-gift-deals="">
      <div className="gg-rowhead"><h2>{G.dealsTitle}</h2></div>
      <ul>
        {(all ? rows : rows.slice(0, STORE_DEALS_FIRST)).map((d) => (
          <li key={d.href} data-gift-deal="">
            <GiftOut href={d.href} className="gg-link">{d.title}</GiftOut>
            {d.ends && <span className="gg-code-offer">{G.dealEnds(d.ends)}</span>}
          </li>
        ))}
      </ul>
      {!all && rows.length > STORE_DEALS_FIRST && (
        <Button type="button" variant="link" size="inline" className="gg-link" onClick={() => setAll(true)} data-gift-all-deals="">{G.allDealsLabel(rows.length)}</Button>
      )}
    </section>
  );
}
