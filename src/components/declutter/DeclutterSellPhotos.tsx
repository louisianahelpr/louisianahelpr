/**
 * Step 1 of selling (owner, 2026-10-19: photo-first, as on Mercari / OfferUp):
 * "Add photos" comes before anything else. A photo can only be stored on a
 * saved draft, so before the first save the chosen photos wait on the device
 * (shown from local previews, never uploaded) and go up the moment the details
 * are saved (DeclutterSellView's saveDetails). After that, photos upload as
 * they are added, as before. Claude's listing panel (SellAiDraft.tsx) sits
 * under the photos and works from either kind (owner 2026-10-28).
 */
import { useEffect, useMemo, type ReactNode } from "react";
import { Camera, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { photoPublicUrl, type DeclutterPhoto } from "@/lib/declutter/api";
import { DECLUTTER_MAX_PHOTOS, DECLUTTER_MIN_PHOTOS } from "@/lib/declutter/photoRules";
import { CARD_PHOTO_SMALL_PX, squarePhotoUrl } from "@/lib/declutter/photoSizes";
import { toast } from "sonner";
import { FallbackImg } from "./FallbackImg";
import { useHeldPhotoReorder } from "./heldPhotoReorder";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { t, t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";

export const MAX_PHOTOS = DECLUTTER_MAX_PHOTOS;
const MIN_PHOTOS = DECLUTTER_MIN_PHOTOS;

/** Board 31a: the first photo is the listing's cover (the gallery and Browse card show photos by position). */
function CoverChip() {
  return (
    <span data-cover-chip="" className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-background/95 px-2 py-0.5 text-ds-12 font-semibold text-foreground">
      {t("sf.ph.cover")}
    </span>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="iconCompact" className="absolute top-0 right-0 [&_svg]:size-4" onClick={onClick} aria-label={label}>
      <span className="w-7 h-7 rounded-full bg-background/90 text-foreground shadow flex items-center justify-center" aria-hidden>
        <X className="w-4 h-4" />
      </span>
    </Button>
  );
}

export function SellPhotos({
  uploaded,
  held,
  onFiles,
  onRemoveUploaded,
  onRemoveHeld,
  uploading,
  heldFailed = false,
  refusedNote = null,
  onMakeCover,
  coverHeld = -1,
  onReorderHeld,
  onReorderUploaded,
  coverUndo = null,
  free = false,
  tipDone = false,
  aiPanel,
}: {
  uploaded: DeclutterPhoto[];
  /** Photos chosen before the first save: on the device only. */
  held: File[];
  /** The photos just picked that fit (up to 12 in all), as a plain list: the box is emptied right after, and its own list with it. */
  onFiles: (files: File[]) => void;
  onRemoveUploaded: (photoId: string) => void;
  onRemoveHeld: (index: number) => void;
  uploading: number;
  /** The held photos are ones that failed to upload at Post: each says so. */
  heldFailed?: boolean;
  /** Photos that couldn't be added, by name and why. */
  refusedNote?: string | null;
  /** A held photo becomes the cover. */
  onMakeCover?: (index: number) => void;
  /** DSE-09: the held photo picked as the cover of a listing that has saved photos already (it goes first on Save). */
  coverHeld?: number;
  /** POST-S9: a held photo dragged onto another's place (heldPhotoReorder.ts). */
  onReorderHeld?: (from: number, to: number) => void;
  /** DEC-330: an uploaded photo moved (dragged, or made the cover = moved to 0); saved on the item at once. */
  onReorderUploaded?: (from: number, to: number) => void;
  /** The AI moved the cover: says so, and this puts it back. */
  coverUndo?: (() => void) | null;
  free?: boolean;
  /** The listing is written: the photo tip has done its work. */
  tipDone?: boolean;
  /** Claude's listing panel (SellAiDraftPanel), once there is a photo. */
  aiPanel: ReactNode;
}) {
  const { t } = useLanguage();
  const previews = useMemo(() => held.map((f) => URL.createObjectURL(f)), [held]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const count = uploaded.length + held.length;
  // POST-S9: only photos still on the device reorder (their order is the upload order); a failed batch does not.
  const reorder = useHeldPhotoReorder(held.length, heldFailed ? undefined : onReorderHeld);
  // DEC-330: photos already on the item reorder too (declutter_set_photo_order), among themselves.
  const reorderUp = useHeldPhotoReorder(uploaded.length, onReorderUploaded, "uploaded");
  const addTile = count < MAX_PHOTOS && (
    <li>
      {/* Board 31a: the dashed "Add photos" tile after the photos. */}
      <label
        htmlFor="sell-files"
        data-add-photos=""
        className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-[hsl(var(--bark)/0.45)] bg-card text-[hsl(var(--bark))] dark:text-foreground"
      >
        <Camera className="h-6 w-6" aria-hidden />
        <span className="px-1 text-center text-ds-13 font-semibold">{uploading > 0 ? t("sf.addingN", { n: uploading }) : t("sf.addPhotosTile")}</span>
      </label>
    </li>
  );
  return (
    <div className="space-y-3" aria-label={t("sf.ph.group")} role="group">
      <HiddenFileInput id="sell-files" accept="image/*" multiple onChange={(e) => {
        // DSE-01: read before the box is emptied. A caller that read the box's own list later got nothing, with no word.
        const picked = Array.from(e.target.files ?? []);
        e.target.value = "";
        const fits = picked.slice(0, Math.max(0, MAX_PHOTOS - count - uploading));
        if (fits.length < picked.length) toast.error(tr("sf.t.photosLeftOut", { n: picked.length - fits.length }));
        if (fits.length > 0) onFiles(fits);
      }} />
      <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2.5" data-sell-photos="">
        {uploaded.map((p, i) => (
          <li key={p.id} className="relative" data-uploaded-index={i}
            data-photo-dragging={reorderUp.dragging === i ? "" : undefined}
            data-photo-drop={reorderUp.dragging !== null && reorderUp.dragging !== i && reorderUp.over === i ? "" : undefined}
            {...reorderUp.handlers(i)}>
            <div className={`relative rounded-2xl ${reorderUp.dragging === i ? "ring-2 ring-[hsl(var(--bark)/0.45)]" : reorderUp.dragging !== null && reorderUp.over === i ? "ring-2 ring-[hsl(var(--bark))]" : ""}`}>
            {/* The 340 square (a 3-column tile is ~105 CSS px at 375), the original only if that fails (Q2707 raw tiles:
                407,886-573,453 B raw, 17,128-28,794 B as the square, live seller photos 2026-11-05). */}
            <FallbackImg src={squarePhotoUrl(photoPublicUrl(p.storage_path), CARD_PHOTO_SMALL_PX) ?? photoPublicUrl(p.storage_path)} retrySrc={photoPublicUrl(p.storage_path)} decoding="async" draggable={false} alt={t("sf.ph.photo", { n: i + 1 })} className="aspect-square w-full select-none object-cover rounded-2xl bg-photo-empty [-webkit-touch-callout:none]" />
            {i === 0 && coverHeld < 0 && <CoverChip />}
            <RemoveButton label={t("sf.ph.remove", { n: i + 1 })} onClick={() => onRemoveUploaded(p.id)} />
            {onReorderUploaded && (i > 0 || coverHeld >= 0) && (
              <Button type="button" variant="ghost" size="iconCompact" data-make-cover="" data-uploaded-cover="" onClick={() => onReorderUploaded(i, 0)} aria-label={t("sf.ph.makeCoverAria", { n: i + 1 })} className="absolute top-0 left-0 [&_svg]:size-4" title={t("sf.ph.makeCover")}>
                <span className="w-7 h-7 rounded-full bg-background/90 text-[hsl(var(--sage-ink))] shadow flex items-center justify-center" aria-hidden>
                  <Star className="w-4 h-4" />
                </span>
              </Button>
            )}
            </div>
          </li>
        ))}
        {previews.map((url, i) => (
          <li key={url} data-held-photo="" data-held-index={i}
            data-photo-dragging={reorder.dragging === i ? "" : undefined}
            data-photo-drop={reorder.dragging !== null && reorder.dragging !== i && reorder.over === i ? "" : undefined}
            {...reorder.handlers(i)}>
            {/* The chips, the X and the Make cover star all sit on the photo, so every tile row is the same height. */}
            <div className={`relative rounded-2xl ${reorder.dragging === i ? "ring-2 ring-[hsl(var(--bark)/0.45)]" : reorder.dragging !== null && reorder.over === i ? "ring-2 ring-[hsl(var(--bark))]" : ""}`}>
            {/* Only a local blob: preview is drawn, through FallbackImg, the shared photo <img> whose src passes
                safePhotoSrc (CodeQL js/xss-through-dom #673, as the return drop-off preview does): no raw <img src>
                sink for a picked file. */}
            {url.startsWith("blob:") && (
              <FallbackImg src={url} alt={t("sf.ph.photo", { n: uploaded.length + i + 1 })} draggable={false} className="aspect-square w-full select-none object-cover rounded-2xl bg-photo-empty [-webkit-touch-callout:none]" />
            )}
            {heldFailed ? (
              <span data-photo-failed="" className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-background/95 px-2 py-0.5 text-ds-12 font-semibold text-destructive-ink">
                {t("sf.ph.notUp")}
              </span>
            ) : (coverHeld >= 0 ? i === coverHeld : uploaded.length === 0 && i === 0) && <CoverChip />}
            <RemoveButton label={t("sf.ph.remove", { n: uploaded.length + i + 1 })} onClick={() => onRemoveHeld(i)} />
            {/* FTU-1258: Make cover is a star in the tile's corner, like the X, not a 44px row under every photo. */}
            {onMakeCover && !heldFailed && uploaded.length + i > 0 && i !== coverHeld && (
              <Button type="button" variant="ghost" size="iconCompact" data-make-cover="" onClick={() => onMakeCover(i)} aria-label={t("sf.ph.makeCoverAria", { n: uploaded.length + i + 1 })} title={t("sf.ph.makeCover")} className="absolute top-0 left-0 [&_svg]:size-4">
                <span className="w-7 h-7 rounded-full bg-background/90 text-[hsl(var(--sage-ink))] shadow flex items-center justify-center" aria-hidden>
                  <Star className="w-4 h-4" />
                </span>
              </Button>
            )}
            </div>
          </li>
        ))}
        {addTile}
      </ul>
      {/* Design audit 11-17 #21: "0 of 12, at least 1" only repeated the subtitle above; the count shows once a photo is in.
          Design audit r2 #15: "1 of 12 photos", the count alone ("· these go up when you post" read as a warning). */}
      {(count > 0 || held.length > 0) && (
      <p className="text-ds-13 text-muted-foreground" data-photo-count="">
        {count < MIN_PHOTOS ? t("sf.photoCountMin", { n: count, max: MAX_PHOTOS, min: MIN_PHOTOS }) : t("sf.photoCount", { n: count, max: MAX_PHOTOS })}
        {/* Area 06 L13 (11-18): "2 of 12 photos. Hold and drag to reorder.", not a run-on of " · " parts. Design audit
            r2 #15 keeps "they go up when you post" off this line. */}
        {(onReorderHeld && !heldFailed && held.length > 1) || (onReorderUploaded && uploaded.length > 1) ? t("sf.dragReorder") : ""}
      </p>
      )}
      {coverUndo && (
        <p className="text-ds-13 text-foreground" data-cover-moved="">
          {t("sf.coverPicked")}{" "}
          <InlineTextButton onClick={coverUndo} className="font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2">{t("sf.undo")}</InlineTextButton>
        </p>
      )}
      {refusedNote && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink [overflow-wrap:anywhere]" data-photo-refused="">{refusedNote}</p>}
      {aiPanel}
      {/* Polish audit 11-27 #62 (11-25 #34): the tips are one grey 13px paragraph under the photos, not a bordered card
          with its own heading above the form. Same words. */}
      {!tipDone && (
        <p className="text-ds-13 text-muted-foreground" data-photo-tips="">
          <span className="font-semibold text-foreground">{free ? t("sf.tipFree") : t("sf.tipSell")}</span>
          {": "}{t("sf.tipBody")}
        </p>
      )}
    </div>
  );
}
