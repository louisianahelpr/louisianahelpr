/**
 * SHO-069 (deep audit 12-03): the shop owner's dashboard never said the shop was paused. An owner who paused for a
 * holiday and forgot saw "No new orders right now" with no reason, and "Open again" lived only on the shop page.
 * This notice sits at the top of the dashboard while the shop is paused, with the same "Open again" the shop page has
 * (shops_set_paused). It reads the shop page's own query (same key as ShopView), so a visit to the shop page and back
 * costs no extra read.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { confirmConsequential } from "@/lib/toastPolicy";
import { Button } from "@/components/ui/button";
import { fetchShop, setShopPaused } from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { ShopsNotice } from "./shopsUi";

export default function ShopPausedBanner({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const shop = useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId) });
  const reopen = useMutation({
    mutationFn: () => setShopPaused(false),
    onSuccess: () => {
      // Reopening puts the shop back in front of every buyer: confirmed through the channel the toast policy renders.
      confirmConsequential(t("shb.dash.openedAgain"));
      void qc.invalidateQueries({ queryKey: ["shops"] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  if (!shop.data?.paused) return null;
  return (
    <div data-testid="shop-dashboard-paused">
      <ShopsNotice tone="warn" title={t("shb.dash.pausedTitle")}>
        <p>{t("shb.dash.pausedBody")}</p>
        <Button type="button" size="sm" className="btn-grad-primary mt-2 rounded-full" disabled={reopen.isPending} onClick={() => reopen.mutate()}>
          {t("shb.dash.openAgain")}
        </Button>
      </ShopsNotice>
    </div>
  );
}
