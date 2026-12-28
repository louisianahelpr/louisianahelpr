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
import { useShopsPausedForMe } from "./ShopEditNotices";
import { useEffect, useId, useRef, useState } from "react";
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
import { useFirstPayoutFeeCents } from "@/hooks/useFirstPayoutFee";
import { useDownloadBuyMode } from "@/hooks/useDownloadBuyMode";
import { useAuthReady } from "@/hooks/useAuthReady";
import { usePageRestored } from "@/hooks/usePageRestored";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** SHO-370: the downloads this member already owns (a paid, not refunded download order: shops_request_digital_order's
 * already_bought rule), so Buy is never offered for one. */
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
  // SHO-370: the member's own orders (the shop page often has none cached), only when this shop sells downloads.
  const { user } = useAuthReady();
  const myOrders = useQuery({
    queryKey: ["shops", "my-orders", user?.id ?? null],
    queryFn: () => fetchMyOrders(user!.id),
    enabled: !!user?.id && downloads.length > 0,
  });
  const owned = ownedDownloadIds(myOrders.data);
  const [picked, setPicked] = useState<ShopItem | null>(null);
  const [addr, setAddr] = useState<BillingAddress>({ line1: "", city: "", state: "LA", postal_code: "" });
  const [opening, setOpening] = useState(false);
  // SSH-03: Back from the payment page can bring this page back as it was left, stuck on "Opening…".
  usePageRestored(() => setOpening(false));

  // S2-015 (Shops audit 2): shop-checkout adds the first-time setup fee to a download too; say so before paying.
  const setupFeeCents = useFirstPayoutFeeCents();
  // The app's link-out lands here with ?buy=<item>: open that item's address step.
  const buyParam = params.get("buy");
  // SHO-154 (12-03): the item card's "Buy" sets the same param, so a second card's Buy switches the open step.
  // SHO-369: the param is used once (then removed, so Cancel can close the step), and the step is scrolled into view with
  // the first field focused: a buyer landing from the app otherwise sees the top of the shop and no change.
  const billingRef = useRef<HTMLDivElement>(null);
  const reveal = useRef(false);
  useEffect(() => {
    if (!buyParam || isNativePlatform) return;
    const hit = downloads.find((d) => d.id === buyParam);
    if (!hit) return;
    if (picked?.id !== hit.id) setPicked(hit);
    reveal.current = true;
    setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });
  }, [buyParam, downloads, picked, setParams]);
  // SHO-161 / SHO-369: opened from a ?buy= link, the step sits far below the fold, so the page goes to it and its first
  // field, once (the param is dropped, so a back-and-forth never scrolls again).
  useEffect(() => {
    if (!picked || !reveal.current) return;
    reveal.current = false;
    billingRef.current?.scrollIntoView?.({ block: "center" });
    document.getElementById("dl-line1")?.focus({ preventScroll: true });
  }, [picked]);
  const cancel = () => {
    setPicked(null);
    if (buyParam) setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });
  };

  // SHO-420: at the Shops strike limit there is no Buy (the order card above says why and until when).
  const struck = useShopsPausedForMe();
  // SHO-358: in the app nothing shows until StoreKit has said which storefront this is.
  if (downloads.length === 0 || mode === "pending") return null;

  const tapBuy = (item: ShopItem) => {
    if (mode === "app") {
      void openExternalUrl(digitalBuyUrl(shopId, item.id)).catch(() => toast.error(t("shb.sp.dl.openFailed")));
      return;
    }
    setPicked(item);
    // A card's ?buy= would pull the step back to its item; the list's own Buy wins.
    if (buyParam && buyParam !== item.id) setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });
  };

  // What the buyer pays, in words (S2-015, SHO-380): the setup fee on its own, charged once per account.
  const payLine = (item: ShopItem): string => {
    const items = item.price_cents + buyerFeeCents(item.price_cents);
    const vars = { total: formatCents(items + setupFeeCents), items: formatCents(items), setup: formatCents(setupFeeCents) };
    if (setupFeeCents > 0) return t("shb.sp.dl.payWithSetup", vars);
    return t("shb.sp.dl.pay", vars);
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
            {/* SSH-18: the name keeps room to read; on a small phone the button drops under it. */}
            <div className="min-w-[9rem] flex-1">
              <p className="line-clamp-2 text-ds-13 font-medium [overflow-wrap:anywhere]">{d.title}</p>
              <p className="text-ds-11 text-muted-foreground">{t("shb.sp.dl.kind")}</p>
            </div>
            {owned.has(d.id) ? (
              <Button asChild variant="outline">
                <Link to="/shops/orders" data-testid="shop-digital-owned">{t("shb.sp.dl.owned")}</Link>
              </Button>
            ) : mode === "none" || struck ? (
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
      {picked && !struck && !isNativePlatform && (
        <div ref={billingRef} className="space-y-3 rounded-2xl border border-border p-4" data-testid="shop-digital-billing">
          {/* SHO-380: a real heading for the step. */}
          <h3 className="text-base font-bold [overflow-wrap:anywhere]">{t("shb.sp.dl.buyTitle", { title: picked.title })}</h3>
          <p className="text-ds-13">
            {/* SHO-380: the setup fee is named on its own and said to be charged once per account. Same amounts as before. */}
            {/* SHO-511: the same amounts, in the member's language. */}
            {`${payLine(picked)}. ${shopWords(SHOP_SERVICE_FEE_INCLUDED)}`} {t("shb.sp.dl.whereAfter")}
          </p>
          {/* SSH-21: said before paying, not first on the order. */}
          <p className="text-ds-13 font-medium" data-testid="shop-digital-no-cancel">{t("shb.sp.dl.noCancel")}</p>
          <p className="text-ds-13 font-medium">{t("shb.sp.dl.billingTitle")}</p>
          {/* SHO-362: the card page must show this same address, or the purchase stops (nothing charged). */}
          <p className="text-ds-11 text-muted-foreground" data-testid="shop-digital-billing-note">{t("shb.sp.dl.billingNote")}</p>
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
