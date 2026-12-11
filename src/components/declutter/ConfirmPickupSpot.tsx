/**
 * "Confirm your pickup spot" (FTU-0850 / DEC-310, owner 2026-12-11): on a seller's sale (`orderId`) or saved place
 * (`address`) whose house the map couldn't find. Shown only while the server lists it as unconfirmed.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { confirmPickupSpot } from "@/lib/declutter/confirmSpot";
import { currentPosition } from "@/lib/declutter/position";
import "@/lib/i18n/enPorchPlaces";
import { t, useLanguage } from "@/lib/i18n/language";
import { useUnconfirmedSpot } from "./useUnconfirmedSpot";

/** `quiet`: an outline button, where the card already has its one solid step (a door pickup) or on a settings row. */
export function ConfirmPickupSpot({ orderId, address, quiet = false }: { orderId?: string; address?: string; quiet?: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const spot = useUnconfirmedSpot({ orderId, address });
  const [done, setDone] = useState(false);
  const confirm = useMutation({
    mutationFn: async (where: string) => confirmPickupSpot(where, await currentPosition()),
    onSuccess: async () => {
      setDone(true);
      await qc.invalidateQueries({ queryKey: ["declutter"] });
    },
  });
  if (done) return <p role="status" className="text-ds-13 font-semibold text-foreground" data-spot-confirmed="">{t("ppk.spot.done")}</p>;
  if (!spot) return null;
  return (
    <div className="space-y-2" data-confirm-pickup-spot="">
      <p className="text-ds-16 font-semibold text-foreground">{t("ppk.spot.head")}</p>
      {/* The sale card may hold a second address, so the one to stand at is named. */}
      <p className="text-ds-13 text-foreground [overflow-wrap:anywhere]">{t(orderId ? "ppk.spot.sale" : "ppk.spot.place", { address: spot.address })}</p>
      <Button type="button" size="sm" className="rounded-full" variant={quiet ? "outline" : "default"} disabled={confirm.isPending}
        aria-label={confirm.isPending ? undefined : t("ppk.spot.btnAria")} onClick={() => confirm.mutate(spot.address)}>
        {confirm.isPending ? t("ppk.spot.finding") : t("ppk.spot.btn")}
      </Button>
      {confirm.isError && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink">{declutterErrorMessage(confirm.error)}</p>}
    </div>
  );
}
