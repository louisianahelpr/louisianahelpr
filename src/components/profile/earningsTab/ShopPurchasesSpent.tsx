import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import type { ShopPurchase } from "@/lib/shops/shopPurchases";
import { formatCents } from "./earningsTabHelpers";
import { moneyNote, moneyShortDate } from "./moneyWords";

/** "Pralines", "Pralines and 2 more", or the plain words when an old order has no lines. */
export function shopPurchaseTitle(titles: readonly string[], t: ReturnType<typeof useLanguage>["t"]): string {
  if (titles.length === 0) return t("mny.rc.shopOrder");
  return titles.length === 1 ? titles[0] : t("mny.rc.andMore", { first: titles[0], n: titles.length - 1 });
}

/** SSH-07: the Spent half's Shops orders, each what the card paid less what came back, each opening its order. */
export function ShopPurchasesSpent({ purchases }: { purchases: readonly ShopPurchase[] }) {
  const { t, lang } = useLanguage();
  if (purchases.length === 0) return null;
  return (
    <div className="space-y-3" data-spent-shops="">
      <h3 className="font-display font-bold leading-tight text-ds-17 pt-1" style={{ color: "hsl(var(--ink-deep))" }}>
        {t("mny.s.shopOrders")}
      </h3>
      {purchases.map((p) => {
        const title = shopPurchaseTitle(p.titles, t);
        return (
          <Link key={p.id} to={`/shops/orders?order=${encodeURIComponent(p.id)}`} data-spent-shop-order="" className="rounded-ds-md liquid-glass p-3.5 flex items-start justify-between gap-3 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex-1 min-w-0">
              <h4 className="font-display font-bold leading-tight truncate text-ds-15" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }} title={title}>
                {title}
              </h4>
              <p className="font-sans text-ds-12 mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                {moneyShortDate(new Date(p.ms), lang)}
                {p.refundedCents > 0 ? moneyNote(` · ${formatCents(p.refundedCents)} refunded`, lang) : ""}
              </p>
            </div>
            <p className="font-sans font-bold tabular-nums text-ds-16 shrink-0" style={{ color: "hsl(var(--ink-deep))" }}>
              {formatCents(p.cents)}
            </p>
          </Link>
        );
      })}
    </div>
  );
}
