/**
 * SHO-059 (fix queue 12-03 Q4-75): "Close my shop" sat right under the main Save, a full-width outline button the
 * same size, in the middle of the page, and read like a second Save. Taking a break and closing now live in the last
 * card of Edit my shop: the pause row (ShopPauseRow, the same one Shop settings shows), then a red text button with
 * what closing takes down. The close itself and its confirm are unchanged (moved here from ShopEditView.tsx).
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { closeMyShop } from "@/lib/shops/api";
import { fetchShopOpenOrderCount } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import "@/lib/i18n/enShopsBrowse";
import ShopPauseRow from "./ShopPauseRow";

export default function ShopCloseCard({ shopId, hidden, className = "" }: { shopId: string; hidden: boolean; className?: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmClose, setConfirmClose] = useState(false);
  // SHO-062: with open orders the close was refused only after the confirm. The count comes first: while any order is
  // open, the card says how many with a way to them instead of offering a close that will be turned down.
  const openOrders = useQuery({ queryKey: ["shops", "open-order-count", shopId], queryFn: () => fetchShopOpenOrderCount(shopId) });
  const open = openOrders.data ?? 0;
  const close = useMutation({
    mutationFn: closeMyShop,
    onSuccess: () => {
      setConfirmClose(false);
      toast.success(t("sed.closed"));
      void qc.invalidateQueries({ queryKey: ["shops"] });
      navigate("/shops");
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  return (
    <section className={`space-y-4 rounded-2xl border border-border bg-card p-4 ${className}`} aria-labelledby="shop-close-card" data-testid="shop-close-card">
      <h2 id="shop-close-card" className="text-base font-semibold">{t("sed.closeCardTitle")}</h2>
      <ShopPauseRow shopId={shopId} />
      <div className="space-y-1">
        {open > 0 ? (
          <p className="text-ds-13 text-foreground" data-close-open-orders={open}>
            {t(open === 1 ? "sed.closeOpenOrders1" : "sed.closeOpenOrders", { n: open })}{" "}
            <Link to="/shops?tab=shop" className="link-standard font-semibold">{t("sed.closeSeeOrders")}</Link>
          </p>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="px-0 text-destructive-ink hover:text-destructive-ink" disabled={close.isPending || hidden || openOrders.isPending} onClick={() => setConfirmClose(true)}>
            {t("sed.close")}
          </Button>
        )}
        <p className="text-ds-11 text-muted-foreground">{t("sed.closeCardBody")}</p>
        {hidden && <p className="text-ds-11 text-muted-foreground">{t("shb.edit.lockedHidden")}</p>}
      </div>
      {/* The app's own confirm, never window.confirm (off-brand and unreliable inside the iOS WebView; SecurityTab). */}
      <BrandConfirmDialog
        open={confirmClose}
        onOpenChange={(next) => {
          if (!close.isPending) setConfirmClose(next);
        }}
        title={t("sed.closeTitle")}
        description={t("shb.edit.closeBody")}
        primaryLabel={close.isPending ? t("sed.closing") : t("sed.close")}
        primaryTone="sienna"
        primaryDisabled={close.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          close.mutate();
        }}
        secondaryLabel={t("sed.keepShop")}
      />
    </section>
  );
}
