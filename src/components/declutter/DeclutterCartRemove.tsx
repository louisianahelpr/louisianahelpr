/**
 * "Remove" on a cart line (Declutter audit 2 B2-4 / lead A2-8, 2026-10-28): a buyer could not take an item out of
 * their cart, so it stayed held for 48 hours and a second "Buy now" from the same seller joined its checkout.
 * declutter_remove_cart_item (20261028221904) releases the hold: the item goes back on sale, the seller is told, no
 * strike. It asks first in the shared ConfirmSheet (never window.confirm).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchBundleRule } from "@/lib/declutter/bundle";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import { removeCartItem, type CartLine } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ConfirmSheet } from "./DeclutterConfirmSheet";

export function RemoveFromCart({ line, sellerId = null, paidCount = 0 }: {
  line: Pick<CartLine, "line_id" | "item_title"> & { source?: CartLine["source"]; price_cents?: number };
  /** FTUD-314: the seller and how many paid lines their checkout has, so taking one of 2 out says the bundle discount goes. */
  sellerId?: string | null;
  paidCount?: number;
}) {
  const { t } = useLanguage();
  // Trades (lead 11-08): removing a trade line backs out of the whole trade at once (declutter_remove_cart_item ends it).
  const trade = line.source === "swap";
  // FTUD-314: the bundle discount needs 2+ paid lines (lib/declutter/bundle.ts); the same read as the cart's hint.
  const dropsBundle = !trade && !!sellerId && paidCount === 2 && (line.price_cents ?? 0) > 0;
  const rule = useQuery({ queryKey: ["declutter", "bundle-rule", sellerId], queryFn: () => fetchBundleRule(sellerId as string), enabled: dropsBundle });
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => removeCartItem(line.line_id),
    onSettled: () => setAsking(false),
    onSuccess: () => {
      toast(trade ? t("dbuy.rm.doneTrade") : t("dbuy.rm.done"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <>
      <Button type="button" variant="link" size="sm" className="shrink-0 px-1 text-ds-13 font-semibold underline decoration-current underline-offset-2 text-[color:inherit]"
        aria-label={t("dbuy.rm.removeAria", { title: line.item_title })} disabled={remove.isPending} onClick={() => setAsking(true)}>
        {t("dbuy.rm.remove")}
      </Button>
      <ConfirmSheet open={asking} title={trade ? t("dbuy.rm.titleTrade") : t("dbuy.rm.title")} confirmLabel={trade ? t("dbuy.rm.backOut") : t("dbuy.rm.remove")}
        cancelLabel={trade ? t("dbuy.rm.keepTrade") : t("dbuy.rm.keep")} pending={remove.isPending}
        testId="declutter-remove-cart-line" plain onConfirm={() => remove.mutate()} onClose={() => setAsking(false)}>
        {trade
          // Area 05 #21 (11-18): curly quotes around the title, and a plain body (no warning tint: nothing is lost).
          ? t("dbuy.rm.bodyTrade", { title: line.item_title })
          : dropsBundle && rule.data
            ? `${t("dbuy.rm.body", { title: line.item_title })} ${t("dbuy.rm.bundleDrops", { pct: rule.data })}`
            : t("dbuy.rm.body", { title: line.item_title })}
      </ConfirmSheet>
    </>
  );
}
