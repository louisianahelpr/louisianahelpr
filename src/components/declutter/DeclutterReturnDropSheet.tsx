/**
 * FTU-0818 / FTU-1166 (audit 12-03): the buyer's return drop-off photo was sent the moment it was taken, so a blurry or
 * wrong shot told the seller the item was back. Like the porch pickup photo (PickedUpPhotoSheet, BUY-5), it now shows
 * here first with Retake and a confirm; only "Send photo · it's back" calls returnDroppedOff.
 */
import { useEffect, useMemo } from "react";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclRefund";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { safeBlobUrl } from "@/lib/safeBlobUrl";
import { focusSheetItself } from "./focusSheetItself";
import { FallbackImg } from "./FallbackImg";

export function ReturnDropPhotoSheet({ file, who, pending, onSend, onRetake, onClose }: {
  /** The photo just taken; null closes the sheet. */
  file: File | null;
  /** The seller's first name, or "the seller", as it reads mid-sentence. */
  who: string;
  pending: boolean;
  onSend: (file: File) => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // Only the blob: URL made for the File just picked is ever drawn (safeBlobUrl says why). It is drawn through
  // FallbackImg, the shared photo <img> whose src passes safePhotoSrc (CodeQL js/xss-through-dom #670, as the
  // order-talk photo picker does), so no second raw <img src> sink exists for a picked file.
  const shown = safeBlobUrl(url);
  return (
    <Sheet open={!!file} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-return-drop-sheet="">
        <SheetHero title={t("drt.dropQ")} />
        {shown && shown.startsWith("blob:") && (
          <div className="mt-3 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-photo-empty">
            <FallbackImg src={shown} alt={t("drt.dropAlt")} className="h-full w-full object-cover" />
          </div>
        )}
        <p className="mt-3 rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-sheet-note="">
          {t("drt.dropTells", { who })}
        </p>
        <SheetFooter>
          <SheetSecondaryAction onClick={onRetake} disabled={pending}>{t("drt.dropRetake")}</SheetSecondaryAction>
          <SheetPrimaryAction onClick={() => file && onSend(file)} disabled={pending || !file}>
            {pending ? t("drt.saving") : t("drt.dropSend")}
          </SheetPrimaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
