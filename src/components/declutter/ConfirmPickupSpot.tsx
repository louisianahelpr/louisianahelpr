/**
 * "Confirm your pickup spot" (FTU-0850 / DEC-310, owner 2026-12-11): on a seller's sale (`orderId`) or saved place
 * (`address`) whose house the map couldn't find. Shown only while the server lists it as unconfirmed. `returning`: the
 * sale's item is on its way back, so the words are about the return.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { confirmPickupSpot } from "@/lib/declutter/confirmSpot";
import { currentPosition } from "@/lib/declutter/position";
import "@/lib/i18n/enPorchPlaces";
import { t, useLanguage } from "@/lib/i18n/language";
import { addressKey, useUnconfirmedSpot } from "./useUnconfirmedSpot";

/** `quiet`: an outline button, where the card already has its one solid step (a door pickup) or on a settings row. */
export function ConfirmPickupSpot({ orderId, address, quiet = false, returning = false }: { orderId?: string; address?: string; quiet?: boolean; returning?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const spot = useUnconfirmedSpot({ orderId, address });
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const confirm = useMutation({
    mutationFn: async (where: string) => confirmPickupSpot(where, await currentPosition()),
    onSuccess: async (_, where) => {
      setDoneFor(where);
      await qc.invalidateQueries({ queryKey: ["declutter"] });
    },
  });
  // A sale with items at two addresses may have one left: that one is asked next, never called confirmed.
  if (doneFor && (!spot || addressKey(spot.address) === addressKey(doneFor))) return <p role="status" className="text-ds-13 font-semibold text-foreground" data-spot-confirmed="">{t("ppk.spot.done")}</p>;
  if (!spot) return null;
  return (
    <div className="space-y-2" data-confirm-pickup-spot="">
      <p className="text-ds-16 font-semibold text-foreground">{t("ppk.spot.head")}</p>
      {/* The sale card may hold a second address, so the one to stand at is named. */}
      <p className="text-ds-13 text-foreground [overflow-wrap:anywhere]">{t(returning ? "ppk.spot.return" : orderId ? "ppk.spot.sale" : "ppk.spot.place", { address: spot.address })}</p>
      <Button type="button" size="sm" className="rounded-full" variant={quiet ? "outline" : "default"} disabled={confirm.isPending}
        aria-label={confirm.isPending ? undefined : t("ppk.spot.btnAria")} onClick={() => confirm.mutate(spot.address)}>
        {confirm.isPending ? t("ppk.spot.finding") : t("ppk.spot.btn")}
      </Button>
      {confirm.isError && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink">{declutterErrorMessage(confirm.error)}</p>}
    </div>
  );
}
