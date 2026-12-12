import { Button } from "@/components/ui/button";
import { BUNCH_MAX_PHOTOS, sortTimeLeftLine, type BunchItem, type BunchPhoto } from "@/lib/declutter/bunch";
import { BunchByHandChoice } from "./DeclutterBunchPile";
import { BunchSection } from "./DeclutterBunchSection";
import { BunchIntake } from "./DeclutterBunchIntake";
import { ReadingPhotos } from "./SellProgress";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { t } from "@/lib/i18n/language";
import type { RefObject } from "react";
import "@/lib/i18n/enListingParts";

/**
 * Sell a bunch's photos step (add photos, by hand or sorted, the sorting progress and its one failure line), moved
 * out of DeclutterBunchView.tsx unchanged (component size ratchet, Q184).
 */
export function BunchPhotosStep({ firstStep, items, photos, blocked, fileRef, onPhotos, byHand, setByHand, sorting, adding, found, thumbs, sortNote, pileCount, busy, onSortAllAgain }: {
  firstStep: number; items: BunchItem[]; photos: BunchPhoto[]; blocked: boolean; fileRef: RefObject<HTMLInputElement>; onPhotos: (list: FileList | null) => Promise<void>;
  byHand: boolean; setByHand: (on: boolean) => void; sorting: { done: number; total: number; retrying?: boolean } | null; adding: { ready: number; total: number } | null;
  found: number; thumbs: Map<string, string>; sortNote: string | null; pileCount: number; busy: boolean; onSortAllAgain: () => Promise<void>;
}) {
  return (
      <BunchSection id="bunch-photos" title={firstStep === 1 && items.length === 0 ? t("lp.bv.addPhotos") : t("lp.bv.photosHead", { step: firstStep })}>
        {/* FTUD-229: the grouping tip is the one thing to do right here, so it reads at body size, not the smallest grey. */}
        <p className="text-ds-14 text-foreground" data-bunch-tip="">{t("lp.bv.pickAll", { max: BUNCH_MAX_PHOTOS })}</p>
        <HiddenFileInput ref={fileRef} accept="image/*" multiple id="bunch-files" aria-label={t("lp.bv.addPhotos")} disabled={blocked} onChange={(e) => void onPhotos(e.target.files)} />
        {blocked ? (
          <Button type="button" variant="outline" size="sm" disabled>{t("lp.bv.addPhotos")}</Button>
        ) : (
          // FTU-1246: before any photo, Add photos is the page's main action: full width and filled.
          <Button asChild variant={photos.length > 0 ? "outline" : "default"} size={photos.length > 0 ? "sm" : "default"} className={photos.length > 0 ? "cursor-pointer" : "w-full cursor-pointer"}>
            <label htmlFor="bunch-files">{photos.length > 0 ? t("lp.bv.addMore") : t("lp.bv.addPhotos")}</label>
          </Button>
        )}
        {/* F339: what is sent, in small grey under the button, not before the seller has done anything. */}
        <BunchByHandChoice on={byHand} disabled={blocked} onChange={setByHand} />
        {sorting && <ReadingPhotos adding={adding} sorting={sorting} found={found} left={sorting.total > sorting.done ? sortTimeLeftLine(sorting.done, sorting.total) : null} />}
        {sorting && (
          <BunchIntake keys={photos.filter((p) => !items.some((it) => it.photoKeys.includes(p.key))).map((p) => p.key)} urls={thumbs}
            ready={adding?.ready ?? 0} total={adding?.total ?? 0} />
        )}
        {/* FTUD-93: the one place a sorting failure is said, with one button for every pile; the pile cards below keep
            only their photos and buttons while it shows. */}
        {sortNote && (
          <div className="space-y-2" data-bunch-note-box="">
            <p className="text-ds-13 text-foreground" role="alert" data-bunch-note="">{sortNote}</p>
            {pileCount > 1 && (
              <Button type="button" size="sm" className="rounded-full" disabled={busy} data-bunch-sort-all="" onClick={() => void onSortAllAgain()}>{t("lp.bv.sortAllAgain")}</Button>
            )}
          </div>
        )}
      </BunchSection>
  );
}
