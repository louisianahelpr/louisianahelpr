/**
 * LEAD-BUNCH-34-SLOW (split out of DeclutterBunchView.tsx, componentSizeRatchet): each sorted item's photos go up while
 * the seller looks them over (into the folder of the id its draft will be made with), so List only creates, attaches
 * and publishes. Not during a run: listing sends its own.
 */
import { useEffect, useMemo, type Dispatch, type SetStateAction } from "react";
import type { BunchItem } from "@/lib/declutter/bunch";
import { BunchStager } from "@/lib/declutter/bunchStage";

export function useBunchStager(
  sellerId: string | undefined,
  items: BunchItem[],
  files: ReadonlyMap<string, File>,
  listing: boolean,
  setItems: Dispatch<SetStateAction<BunchItem[]>>,
): BunchStager | null {
  const stager = useMemo(() => {
    if (!sellerId) return null;
    const s = new BunchStager(sellerId);
    // DEC-305: each early copy is kept on its item (saved with the work), so a reopened screen attaches it, not a new one.
    s.onStaged = (itemKey, photoKey, path) =>
      setItems((its) => its.map((it) => (it.key === itemKey && it.photoKeys.includes(photoKey) && it.staged?.[photoKey] !== path
        ? { ...it, staged: { ...it.staged, [photoKey]: path } }
        : it)));
    return s;
  }, [sellerId, setItems]);
  useEffect(() => {
    if (listing || !stager) return;
    // ONE id per item: an id given out here is saved on its item at once (the app id listing makes its draft with).
    const given = stager.sync(items, files);
    if (given.size > 0) setItems((its) => its.map((it) => (!it.appId && given.has(it.key) ? { ...it, appId: given.get(it.key) } : it)));
    // DEC-305: a photo moved off an item (its copy there was just removed) is no longer kept on it.
    if (items.some((it) => it.staged && Object.keys(it.staged).some((k) => !it.photoKeys.includes(k)))) {
      setItems((its) => its.map((it) => {
        if (!it.staged) return it;
        const kept = Object.entries(it.staged).filter(([k]) => it.photoKeys.includes(k));
        return kept.length === Object.keys(it.staged).length ? it : { ...it, staged: kept.length > 0 ? Object.fromEntries(kept) : undefined };
      }));
    }
  }, [stager, items, files, listing, setItems]);
  return stager;
}
