import { Fragment, type ReactNode } from "react";
import { giftGuides as G } from "@/content/giftGuides";
import { lastMinuteOver } from "@/content/lastMinuteSeason.mjs";
import type { CatalogPick } from "@/content/giftGuideCatalog";

/** A last-minute group's words (giftGuides.ts lastMinute.groups), by its id. */
export const groupWords = (id: string) => {
  const words = (G.lastMinute.groups as Record<string, { title: string; line: string } | undefined>)[id];
  const after = lastMinuteOver() ? (G.lastMinute.linesAfter as Record<string, string | undefined>)[id] : undefined;
  return words && after ? { ...words, line: after } : words;
};
/**
 * The last-minute page's groups in their order (owner 12-15): each group's picks drawn as their own section, and a group
 * holding none (gift cards, while no guide lists one) still drawn as its heading and line, so its tip is not lost.
 */
export function GroupsInOrder({ picks, draw }: { picks: CatalogPick[]; draw: (from: number, to: number) => ReactNode }) {
  return (
    <>
      {Object.keys(G.lastMinute.groups).map((id) => {
        const from = picks.findIndex((p) => p.sectionId === id);
        if (from >= 0) return <Fragment key={id}>{draw(from, from + picks.filter((p) => p.sectionId === id).length)}</Fragment>;
        return (
          <section key={id} id={`gg-sec-${id}`} className="gg-sec" data-gift-section={groupWords(id)?.title} data-gift-group-empty={id} aria-labelledby={`gg-sec-${id}-title`}>
            <h2 className="gg-sec-title" id={`gg-sec-${id}-title`}>{groupWords(id)?.title}</h2>
            <p className="gg-price-note" data-gift-group-line={id}>{groupWords(id)?.line}</p>
          </section>
        );
      })}
    </>
  );
}
