import { Button } from "@/components/ui/button";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { FUN_WORDS as W } from "@/content/giftGuideFun1120";
import { giftGuides as G } from "@/content/giftGuides";
import { PickPrice } from "@/components/giftGuides/PickPrice";
import { PickThumb } from "../GiftGuideView";
import { PickLink } from "../PickLink";
import { removeIdeaFromPlanner, removeSantaIdea, type SantaFor } from "./santaIdeas";

/**
 * FTU-1501 (fix queue 1203 Q4-50 review): the Swipe done grid. Each saved gift keeps the guides' card look (photo, name,
 * price, one link) but has no heart: the heart showed filled and a tap on it went to My Wish List, so a gift saved for
 * Mom could land on MY list (owner 11-20: "thats not my wish list") and the heart could never be emptied. Instead each
 * card says who it is saved for, with a Remove that takes it back off that person's planner list (and, in a signed-out
 * Secret Santa round, off the ideas kept on this device). Guard: src/test/fixQueue1203/q4-50.test.tsx.
 */
export function SwipeSavedGrid({ saved, forName, santa, onRemoved }: {
  saved: (CatalogPick & { guide?: string })[];
  forName: string;
  santa: SantaFor | null;
  onRemoved: (href: string) => void;
}) {
  const remove = (href: string) => {
    removeIdeaFromPlanner(forName, href);
    if (santa) removeSantaIdea(santa.code, href);
    onRemoved(href);
  };
  return (
    <ul className="gg-list gg-top10 gg-swipe-saved" data-swipe-saved-grid="">
      {saved.map((p) => (
        <li key={p.href} data-gift-pick="" data-swipe-saved-item={p.href}>
          <PickLink href={p.href} plain={false}>
            <PickThumb pick={p} />
            <span className="gg-nm">
              <span className="gg-nm-name">{p.name}</span>
              <small className="gg-nm-meta"><PickPrice pick={p} /></small>
            </span>
            <span className="sr-only"> ({G.newTab})</span>
          </PickLink>
          <span className="gg-swipe-saved-for">
            <span data-swipe-saved-for="">{W.swipeSavedForTag(forName)}</span>
            <Button type="button" variant="link" size="inline" className="gg-link" aria-label={W.swipeRemoveLabel(p.name, forName)}
              onClick={() => remove(p.href)} data-swipe-remove={p.href}>{W.swipeRemove}</Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
