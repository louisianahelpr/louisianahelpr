/**
 * SHO-070 (Shops deep audit 12-03): the home-kitchen yearly limit on the Shop tab. The year's sales against the
 * Louisiana cap, the 80% warning and the yearly "my sales are under the limit" confirmation were only inside the item
 * editor and the quote form, so a baker who only fills orders never saw them, and nothing asked again on January 1.
 * Shown only to a shop with a live home-kitchen item; reads shops_my_cottage_status and confirms with
 * shops_confirm_cottage_year (the same RPCs the editor uses).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { confirmCottageYear, fetchCottageStatus, fetchShopItems } from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import { ShopsNotice } from "./shopsUi";
import { ShopSettingSaved } from "./shopSettingsUi";
import "@/lib/i18n/enShopEdit";

const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

function useHomeKitchen(shopId: string) {
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
  const sellsHomeFood = (items.data ?? []).some((i) => i.kind === "home_food" && i.status === "live");
  const cottage = useQuery({ queryKey: ["shops", "cottage"], queryFn: fetchCottageStatus, enabled: sellsHomeFood });
  return sellsHomeFood ? cottage.data : undefined;
}

/**
 * SHO-070 (owner 2026-12-22): each January new home-kitchen orders are refused (cottage_year_unconfirmed) until the
 * owner confirms, so the Shop tab says so at the top, with one tap to the confirmation in Shop settings.
 */
export function ShopHomeKitchenPaused({ shopId, onConfirm }: { shopId: string; onConfirm: () => void }) {
  const { t } = useLanguage();
  const c = useHomeKitchen(shopId);
  if (!c || c.confirmed) return null;
  return (
    <div data-testid="shop-home-kitchen-paused">
      <ShopsNotice title={t("sed.hk.pausedTitle")} tone="warn">
        <p>{t("sed.hk.pausedBody", { year: String(c.year) })}</p>
        <Button type="button" size="sm" className="mt-3" onClick={onConfirm}>{t("sed.hk.pausedCta")}</Button>
      </ShopsNotice>
    </div>
  );
}

export default function ShopHomeKitchenCard({ shopId }: { shopId: string }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const c = useHomeKitchen(shopId);
  const [ticked, setTicked] = useState(false);
  const confirm = useMutation({
    mutationFn: confirmCottageYear,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["shops", "cottage"] }),
  });
  if (!c) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-border/60 p-4" aria-labelledby="shop-home-kitchen-head" data-testid="shop-home-kitchen">
      <div className="space-y-1">
        <h3 id="shop-home-kitchen-head" className="text-ds-13 font-semibold">{t("sed.hk.title", { year: String(c.year) })}</h3>
        <p className="text-ds-13 text-muted-foreground" data-testid="shop-home-kitchen-sales">
          {t("sed.ie.capCloseBody", { sales: dollars(c.sales_cents), cap: dollars(c.cap_cents) })}
        </p>
        <p className="text-ds-13 text-muted-foreground">{t("sed.hk.outside")}</p>
      </div>
      {c.reached ? (
        <ShopsNotice title={t("sed.ie.capReachedTitle")} tone="warn"><p>{t("sed.ie.capReachedBody")}</p></ShopsNotice>
      ) : c.warn ? (
        <ShopsNotice title={t("sed.ie.capCloseTitle")} tone="warn"><p>{t("sed.hk.warnBody")}</p></ShopsNotice>
      ) : null}
      {!c.confirmed && (
        <div className="space-y-2" data-testid="shop-home-kitchen-confirm">
          <p className="text-ds-13">{t("sed.hk.confirmLead", { year: String(c.year) })}</p>
          <div className="flex items-start gap-2">
            <Checkbox id="hk-under-cap" checked={ticked} onCheckedChange={(v) => setTicked(v === true)} />
            <Label htmlFor="hk-under-cap" className="block min-h-11 flex-1 font-normal leading-snug">
              {t("sed.stmt.cottageYear", { cap: dollars(c.cap_cents) })}
            </Label>
          </div>
          <Button type="button" size="sm" variant="outline" disabled={!ticked || confirm.isPending} onClick={() => confirm.mutate()}>
            {t("sed.hk.confirm")}
          </Button>
          {confirm.isError && <p className="text-ds-13 text-destructive-ink" role="alert">{shopsErrorMessage(confirm.error)}</p>}
        </div>
      )}
      <ShopSettingSaved show={confirm.isSuccess && c.confirmed} text={t("sed.hk.confirmed", { year: String(c.year) })} />
    </section>
  );
}
