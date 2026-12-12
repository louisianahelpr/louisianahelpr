/**
 * OWN-9 (owner 12-11, "Fill it in myself" on Sell a bunch): the choice and what it does to the list, with no photo tool.
 * The pile card (DeclutterBunchPile.tsx) is where the seller groups the photos.
 */
import { useState, type Dispatch, type SetStateAction } from "react";
import { addSorted, blankItem, keepCleanablePhotos, notSortedPile, unusablePhotosNote, type BunchItem, type BunchPhoto } from "@/lib/declutter/bunch";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/**
 * OWN-9: the bunch's "Fill it in myself" choice, and its photos: checked (keepCleanablePhotos, the same check a sort
 * makes, no photo tool), then together in one pile for the seller to group. `note` is the screen's note to keep with it.
 */
type Setter<T> = Dispatch<SetStateAction<T>>;
export function useBunchByHand(setPhotos: Setter<BunchPhoto[]>, setItems: Setter<BunchItem[]>, setNote: (note: string | null) => void) {
  const [byHand, setByHand] = useState(false);
  async function pileByHand(added: BunchPhoto[], note: string | null) {
    const { photos: usable, unusable } = await keepCleanablePhotos(added, []);
    setNote([note, unusablePhotosNote(unusable)].filter(Boolean).join(" ") || null);
    setPhotos((ps) => [...ps, ...usable]);
    if (usable.length > 0) setItems((its) => addSorted(its, [notSortedPile(usable.map((p) => p.key), t("lp.bp.byHand"))]));
  }
  return { byHand, setByHand, pileByHand };
}

/** OWN-9: the chosen photos leave the pile as one new blank item, last on the list. Never one item per photo. */
export function itemFromPile(items: BunchItem[], pileKey: string, photoKeys: string[]): BunchItem[] {
  const pile = items.find((it) => it.key === pileKey);
  const take = pile ? pile.photoKeys.filter((k) => photoKeys.includes(k)) : [];
  if (!pile || take.length === 0) return items;
  const rest = items.map((it) => (it.key === pileKey ? { ...it, photoKeys: it.photoKeys.filter((k) => !take.includes(k)) } : it));
  return [...rest.filter((it) => it.photoKeys.length > 0), blankItem(take)];
}
