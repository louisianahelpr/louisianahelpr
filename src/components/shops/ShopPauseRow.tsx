/**
 * SHO-069 (deep audit 12-03, folded 03#26): Shop settings had no way to pause the shop; pausing lived only on the
 * shop page. This row sits under Shop settings: "Take a break" while the shop is open (asks first, then
 * shops_set_paused(true)), and the same "Open my shop again" while it is paused. It reads the shop page's own query
 * (the key ShopView and ShopPausedBanner use), so the row, the banner and the shop page always agree.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { fetchShop, setShopPaused } from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopOrders";

export default function ShopPauseRow({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const shop = useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId) });
  const pause = useMutation({
    mutationFn: (next: boolean) => setShopPaused(next),
    onSuccess: (paused) => {
      // Pausing or reopening changes what every buyer can do (the Open my shop precedent, shopOpenConfirms): said
      // through the one success channel the toast policy renders; toast.success alone renders nothing.
      confirmConsequential(paused ? t("shv.pausedToast") : t("shb.dash.openedAgain"));
      setAsking(false);
      void qc.invalidateQueries({ queryKey: ["shops"] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  if (!shop.data) return null;
  const paused = shop.data.paused;
  return (
    <section className="space-y-2" aria-labelledby="shop-pause-head" data-testid="shop-pause-row" data-paused={paused ? "true" : "false"}>
      <h3 id="shop-pause-head" className="text-ds-13 font-semibold">{t("shb.dash.pauseRowTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{paused ? t("shb.dash.pausedRowBody") : t("shb.dash.pauseRowBody")}</p>
      {paused ? (
        <Button type="button" size="sm" className="btn-grad-primary rounded-full" disabled={pause.isPending} onClick={() => pause.mutate(false)}>
          {t("shb.dash.openAgain")}
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={pause.isPending} onClick={() => setAsking(true)}>
          {t("shb.dash.pauseRowButton")}
        </Button>
      )}
      <BrandConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("shb.dash.pauseQ")}
        description={t("shb.dash.pauseConfirmBody")}
        primaryLabel={t("shb.dash.pauseRowButton")}
        primaryDisabled={pause.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          pause.mutate(true);
        }}
        secondaryLabel={t("shb.dash.pauseKeepOpen")}
      />
    </section>
  );
}
