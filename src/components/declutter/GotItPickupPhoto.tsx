import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { porchPhoto, uploadHandoverPhoto } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { currentPosition } from "@/lib/declutter/position";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import { PickedUpPhotoSheet } from "./DeclutterHandoverSheets";
import { invalidate } from "./paidOrders";

/**
 * FTU-1146 (fix queue 12-03, Q3-18 review): a paid porch buyer's pickup photo lives inside the "I got it" sheet, so
 * "I got it" is the card's one way to finish the sale. The photo goes in place of the plain confirm: it is sent
 * through declutter_porch_photo, which finishes the handover the same way (BUY-5: a preview with Retake first).
 * Moved off the card's PorchPanel; the sheet opens only once the porch photo is in (porch_photo_not_in on the server).
 */
export function GotItPickupPhoto({ orderId, userId, who, held, free = false, onDone }: {
  orderId: string;
  userId: string;
  /** The seller's first name, or "the seller". */
  who: string;
  /** LEAD-PORCH-SR: while a problem holds the money, the photo pays nobody; its label and hint stop saying it does. */
  held: boolean;
  /** FTU-1146 review: a free porch claim keeps its optional pickup photo too; nobody is paid, so no pay words. */
  free?: boolean;
  /** Closes the "I got it" sheet once the photo is in. */
  onDone: () => void;
}) {
  useLanguage();
  const qc = useQueryClient();
  const [shot, setShot] = useState<File | null>(null);
  const photo = useMutation({
    mutationFn: async (file: File) => {
      // Taken at the address: the position first, so a refusal uploads nothing.
      const where = await currentPosition();
      const path = await uploadHandoverPhoto(userId, orderId, file);
      return porchPhoto(orderId, path, where);
    },
    onSuccess: (r) => {
      setShot(null);
      toast(free ? t("dho.pickedFree") : r.paid === false ? t("dho.pickedHeld") : t("dho.pickedRefund"));
      invalidate(qc, orderId);
      onDone();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const fileId = `dcl-porch-${orderId}`;
  const payWords = !held && !free;
  return (
    <div className="mt-3 space-y-1" data-got-it-photo="">
      <label htmlFor={fileId} className="sr-only">{t(payWords ? "dho.sr.buyerPay" : "dho.sr.buyer")}</label>
      {/* The shops' handover pattern (ShopHandoverActions): a hidden camera input opened by a real button. */}
      <HiddenFileInput id={fileId} accept="image/*" capture="environment" tabIndex={-1} disabled={photo.isPending}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) setShot(f); e.target.value = ""; }} />
      <Button type="button" variant="link" size="sm" className="px-0 text-ds-14 font-semibold" disabled={photo.isPending}
        onClick={() => document.getElementById(fileId)?.click()} data-pickup-photo-button="">
        {photo.isPending ? t("dho.saving") : t("dho.addPickupPhoto")}
      </Button>
      <p className="text-ds-12 text-muted-foreground">{t(payWords ? "dho.hint.buyerPay" : "dho.hint.buyer")}</p>
      <PickedUpPhotoSheet file={shot} who={who} free={free} pending={photo.isPending}
        onSend={(f) => photo.mutate(f)} onRetake={() => document.getElementById(fileId)?.click()} onClose={() => setShot(null)} />
    </div>
  );
}
