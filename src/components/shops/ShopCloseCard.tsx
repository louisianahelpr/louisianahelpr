/**
 * SHO-059 (fix queue 12-03 Q4-75): "Close my shop" sat right under the main Save, a full-width outline button the
 * same size, in the middle of the page, and read like a second Save. Taking a break and closing now live in the last
 * card of Edit my shop: the pause row (ShopPauseRow, the same one Shop settings shows), then a red text button with
 * what closing takes down. The close itself and its confirm are unchanged (moved here from ShopEditView.tsx).
 */
import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { closeMyShop } from "@/lib/shops/api";
import { fetchShopOpenOrderCount } from "@/lib/shops/orders";
import { fetchShopCloseBlock } from "@/lib/shops/handover";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import "@/lib/i18n/enShopsBrowse";
import ShopPauseRow from "./ShopPauseRow";

/** Its own piece, so Stripe is asked about the bank only while a payout really is what holds the shop open. */
function PayoutBlock() {
  const { t } = useLanguage();
  const { payoutPrompt } = useStripeConnectStatus();
  // While adding a bank is paused for everyone there is nothing to link to.
  const setupPaused = usePayoutSetupPaused();
  if (setupPaused || payoutPrompt.kind !== "setup" || payoutPrompt.checking) return <>{t("sed.closePayout")}</>;
  return (
    <>
      {t("sed.closePayoutBank")}{" "}
      <Link to="/profile?tab=payment" className="link-standard font-semibold">{t("sed.closeAddBank")}</Link>
    </>
  );
}

export default function ShopCloseCard({ shopId, hidden, className = "" }: { shopId: string; hidden: boolean; className?: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmClose, setConfirmClose] = useState(false);
  // SHO-062: with open orders the close was refused only after the confirm. The count comes first: while any order is
  // open, the card says how many with a way to them instead of offering a close that will be turned down.
  const openOrders = useQuery({ queryKey: ["shops", "open-order-count", shopId], queryFn: () => fetchShopOpenOrderCount(shopId) });
  const open = openOrders.data ?? 0;
  // SMA-11: a problem report or a payout still open is refused too, so it is said here, with "Add your bank" when that
  // is what the payout waits for. A failed read offers Close as before; the server's refusal then shows in the pop-up.
  const blockRead = useQuery({ queryKey: ["shops", "close-block", shopId], queryFn: () => fetchShopCloseBlock(shopId), retry: false });
  const block = open === 0 ? blockRead.data ?? null : null;
  const [askPause, setAskPause] = useState(false);
  const paused = useCallback(() => setAskPause(false), []);
  const close = useMutation({
    mutationFn: closeMyShop,
    onSuccess: () => {
      setConfirmClose(false);
      toast.success(t("sed.closed"));
      void qc.invalidateQueries({ queryKey: ["shops"] });
      navigate("/shops");
    },
    // SMA-11: the refusal shows inside the pop-up (below), not as a toast over its question and button.
    onError: () => {
      void openOrders.refetch();
      void blockRead.refetch();
    },
  });
  return (
    <section className={`space-y-4 rounded-2xl border border-border bg-card p-4 ${className}`} aria-labelledby="shop-close-card" data-testid="shop-close-card">
      <h2 id="shop-close-card" className="text-base font-semibold">{t("sed.closeCardTitle")}</h2>
      <ShopPauseRow shopId={shopId} ask={askPause} onAsked={paused} />
      <div className="space-y-1">
        {open > 0 ? (
          <p className="text-ds-13 text-foreground" data-close-open-orders={open}>
            {t(open === 1 ? "sed.closeOpenOrders1" : "sed.closeOpenOrders", { n: open })}{" "}
            <Link to="/shops?tab=shop" className="link-standard font-semibold">{t("sed.closeSeeOrders")}</Link>
          </p>
        ) : block ? (
          <p className="text-ds-13 text-foreground" data-close-block={block}>
            {block === "problem" ? t("sed.closeProblem") : <PayoutBlock />}
          </p>
        ) : (
          <Button type="button" variant="ghost" size="sm" className="px-0 text-destructive-ink hover:text-destructive-ink" disabled={close.isPending || hidden || openOrders.isPending || blockRead.isPending} onClick={() => { close.reset(); setConfirmClose(true); }}>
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
      >
        {close.isError ? <p role="alert" className="text-ds-13 text-destructive-ink" data-testid="shop-close-refused">{shopsErrorMessage(close.error)}</p> : null}
        <Button type="button" variant="outline" className="w-full" disabled={close.isPending} onClick={() => { setConfirmClose(false); setAskPause(true); }}>
          {t("shb.edit.closePause")}
        </Button>
      </BrandConfirmDialog>
    </section>
  );
}
