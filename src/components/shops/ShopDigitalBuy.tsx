/**
 * Buy a digital download from a shop's page (owner 11-08; migrations 20261108182917 + 20261108185110).
 *
 * Website: Buy asks for the buyer's billing address (a download's sales tax is figured where the buyer lives) and
 * opens the Stripe page (shop-checkout 'buy_digital'). After paying, the download is in Shops > Orders.
 *
 * iPhone app: Buy opens this same page on louisianahelpr.com, where the buyer pays by card. No Apple in-app purchase.
 * This is the one place the app branches on the platform, because the App Store rule is platform-specific: App Review
 * Guideline 3.1.1(a) says the purchase-link entitlements "are not required for developers to include buttons,
 * external links, or other calls to action in their United States storefront apps", and 3.1.3 lets apps on the United
 * States storefront encourage other purchase methods (both as revised after the 2025 Epic v. Apple injunction; text
 * read on developer.apple.com/app-store/review/guidelines on 2026-11-08). shop-checkout also refuses a download page
 * asked for by the app itself. SHO-358 (12-03): that permission is the US storefront only, so the app links out only
 * when StoreKit says the storefront is the USA (useDownloadBuyMode); anywhere else it shows the downloads with no Buy.
 *
 * The server re-checks every rule; nothing here is the protection.
 */
import { useEffect, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isNativePlatform } from "@/lib/nativeInit";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { fetchShopItems, formatItemPrice, type ShopItem } from "@/lib/shops/items";
import { buyerFeeCents, fetchMyOrders, formatCents, requestDigitalPurchase, SHOP_SERVICE_FEE_INCLUDED, type ShopOrder } from "@/lib/shops/orders";
import { billingAddressProblem, digitalBuyUrl, type BillingAddress } from "@/lib/shops/digitalFiles";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import { useDownloadBuyMode } from "@/hooks/useDownloadBuyMode";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * SHO-370 (fix queue 12-15): the download items this buyer already owns, by the server's own already_bought rule
 * (shops_request_digital_order: an is_digital order for the item in accepted or handed_over; a refunded one is neither).
 */
export function ownedDownloadIds(orders: readonly Pick<ShopOrder, "is_digital" | "status" | "shop_order_lines">[] | undefined): Set<string> {
  const owned = new Set<string>();
  for (const o of orders ?? []) {
    if (!o.is_digital || (o.status !== "accepted" && o.status !== "handed_over")) continue;
    for (const l of o.shop_order_lines ?? []) if (l.item_id) owned.add(l.item_id);
  }
  return owned;
}

export default function ShopDigitalBuy({ shopId }: { shopId: string }) {
  const headId = useId();
  const { t } = useLanguage();
  const mode = useDownloadBuyMode();
  const [params, setParams] = useSearchParams();
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId), enabled: !!shopId });
  const downloads = (items.data ?? []).filter((i) => i.kind === "digital" && i.status === "live");
  const [picked, setPicked] = useState<ShopItem | null>(null);
  const [addr, setAddr] = useState<BillingAddress>({ line1: "", city: "", state: "LA", postal_code: "" });
  const [opening, setOpening] = useState(false);
  // SHO-369: a step opened from a link (?buy=) scrolls into view and puts the cursor in the first field.
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  // SHO-370: the buyer's own orders (the same read as My orders), so an owned download says so before any address.
  const { user } = useCurrentUser();
  const mine = useQuery({
    queryKey: ["shops", "my-orders", user?.id ?? null],
    queryFn: () => fetchMyOrders(user!.id),
    enabled: !!user?.id && downloads.length > 0,
  });
  const owned = ownedDownloadIds(mine.data);

  // S2-015 (Shops audit 2): shop-checkout adds the first-time setup fee to a download too; say so before paying.
  const setupFeeCents = useFirstPayoutFeeCents();
  const setupFeeKnown = useFirstPayoutFeeKnown();
  // The app's link-out lands here with ?buy=<item>: open that item's address step.
  const buyParam = params.get("buy");
  // SHO-154 (12-03): the item card's "Buy" sets the same param, so a second card's Buy switches the open step.
  // SHO-369 (fix queue 12-15): the param is used once and then dropped, so Cancel stays closed. Keyed on the item list
  // the query returns (a stable reference), not the filtered array a render makes.
  useEffect(() => {
    if (!buyParam || isNativePlatform) return;
    const hit = (items.data ?? []).find((d) => d.id === buyParam && d.kind === "digital" && d.status === "live");
    if (!hit) return;
    setPicked(hit);
    setFocusOnOpen(true);
    setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });
  }, [buyParam, items.data, setParams]);
  useEffect(() => {
    if (!picked || !focusOnOpen) return;
    setFocusOnOpen(false);
    const field = document.getElementById("dl-line1");
    field?.scrollIntoView?.({ block: "center" });
    field?.focus({ preventScroll: true });
  }, [picked, focusOnOpen]);
  const cancel = () => setPicked(null);

  // SHO-358: in the app nothing shows until StoreKit has said which storefront this is.
  if (downloads.length === 0 || mode === "pending") return null;

  const tapBuy = (item: ShopItem) => {
    if (mode === "app") {
      void openExternalUrl(digitalBuyUrl(shopId, item.id)).catch(() => toast.error(t("shb.sp.dl.openFailed")));
      return;
    }
    setPicked(item);
  };

  // What the buyer pays, in words (S2-015, SHO-380): the setup fee on its own, charged once per account.
  const payLine = (item: ShopItem): string => {
    const items = item.price_cents + buyerFeeCents(item.price_cents);
    const vars = { total: formatCents(items + setupFeeCents), items: formatCents(items), setup: formatCents(setupFeeCents) };
    if (setupFeeCents > 0) return t(setupFeeKnown ? "shb.sp.dl.payWithSetup" : "shb.sp.dl.payWithSetupMaybe", vars);
    return t(setupFeeKnown ? "shb.sp.dl.pay" : "shb.sp.dl.payMaybe", vars);
  };

  const pay = async () => {
    if (!picked) return;
    const problem = billingAddressProblem(addr);
    if (problem) {
      toast.error(problem);
      return;
    }
    setOpening(true);
    try {
      const url = await requestDigitalPurchase(picked.id, { ...addr, state: addr.state.trim().toUpperCase() });
      await openExternalUrl(url);
    } catch (err) {
      toast.error(shopsErrorMessage(err));
      setOpening(false);
    }
  };

  return (
    // SHO-381: the same card as the Items and Order cards around it.
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm" aria-labelledby={headId} data-testid="shop-digital-buy">
      <h2 id={headId} className="text-base font-bold">{t("shb.sp.dl.title")}</h2>
      <ul className="space-y-2">
        {downloads.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border p-3">
            <FileDown className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-ds-13 font-medium [overflow-wrap:anywhere]">{d.title}</p>
              <p className="text-ds-11 text-muted-foreground">{t("shb.sp.dl.kind")}</p>
            </div>
            {owned.has(d.id) ? (
              <Button asChild variant="outline" data-testid="shop-digital-owned">
                <Link to="/shops/orders">{t("shb.sp.dl.owned")}</Link>
              </Button>
            ) : mode === "none" ? (
              <span className="text-ds-13 font-semibold">{formatItemPrice(d.price_cents)}</span>
            ) : (
              <Button type="button" className="btn-grad-primary" onClick={() => tapBuy(d)} disabled={opening}>
                {t("shb.sp.dl.buy", { price: formatItemPrice(d.price_cents) })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {mode === "none" && <p className="text-ds-13 text-muted-foreground" data-testid="shop-digital-not-in-app">{t("shb.items.notInApp")}</p>}
      {picked && !isNativePlatform && !owned.has(picked.id) && (
        <div className="space-y-3 rounded-2xl border border-border p-4" data-testid="shop-digital-billing">
          {/* SHO-380: a real heading for the step. */}
          <h3 className="text-base font-bold [overflow-wrap:anywhere]">{t("shb.sp.dl.buyTitle", { title: picked.title })}</h3>
          <p className="text-ds-13">
            {/* SHO-380: the setup fee is named on its own and said to be charged once per account. Same amounts as before. */}
            {/* SHO-511: the same amounts, in the member's language. */}
            {`${payLine(picked)}. ${shopWords(SHOP_SERVICE_FEE_INCLUDED)}`} {t("shb.sp.dl.whereAfter")}
          </p>
          <p className="text-ds-13 font-medium">{t("shb.sp.dl.billingTitle")}</p>
          <div className="space-y-1.5">
            <Label htmlFor="dl-line1">{t("shb.sp.dl.street")}</Label>
            <Input id="dl-line1" autoComplete="billing address-line1" value={addr.line1} onChange={(e) => setAddr((a) => ({ ...a, line1: e.target.value }))} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="dl-city">{t("shb.sp.dl.city")}</Label>
              <Input id="dl-city" autoComplete="billing address-level2" value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dl-state">{t("shb.sp.dl.state")}</Label>
              <Input id="dl-state" autoComplete="billing address-level1" maxLength={2} value={addr.state} onChange={(e) => setAddr((a) => ({ ...a, state: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dl-zip">{t("shb.sp.dl.zip")}</Label>
              <Input id="dl-zip" inputMode="numeric" autoComplete="billing postal-code" maxLength={5} value={addr.postal_code} onChange={(e) => setAddr((a) => ({ ...a, postal_code: e.target.value }))} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={cancel} disabled={opening}>{t("shb.sp.dl.cancel")}</Button>
            <Button type="button" className="btn-grad-primary" onClick={() => void pay()} disabled={opening}>
              {opening ? t("shb.sp.dl.opening") : t("shb.sp.dl.continue")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
