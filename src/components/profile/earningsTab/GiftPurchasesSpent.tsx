import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import type { GiftPurchase } from "@/lib/giftPurchases";
import { formatCents } from "./earningsTabHelpers";
import { moneyShortDate } from "./moneyWords";

/**
 * FTU-0676 / FTU-1354 (fix queue Q4-24): the Spent half's "Gift cards you bought", each the card charge (face value plus
 * the handling fee, src/lib/giftPurchases.ts), each opening the gift card page. Refunded ones are left out by the
 * caller, as Spent counts only money that stayed charged.
 */
export function GiftPurchasesSpent({ gifts }: { gifts: readonly GiftPurchase[] }) {
  const { t, lang } = useLanguage();
  if (gifts.length === 0) return null;
  return (
    <div className="space-y-3" data-spent-gifts="">
      <h3 className="font-display font-bold leading-tight text-ds-17 pt-1" style={{ color: "hsl(var(--ink-deep))" }}>
        {t("mny.s.giftsBought")}
      </h3>
      {gifts.map((g) => (
        <Link key={g.id} to="/profile?tab=gift_card" data-spent-gift="" className="rounded-ds-md liquid-glass p-3.5 flex items-start justify-between gap-3 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="flex-1 min-w-0">
            <h4 className="font-display font-bold leading-tight truncate text-ds-15" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }} title={g.title}>
              {g.title}
            </h4>
            <p className="font-sans text-ds-12 mt-1" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {moneyShortDate(new Date(g.ms), lang)}
            </p>
          </div>
          <p className="font-sans font-bold tabular-nums text-ds-16 shrink-0" style={{ color: "hsl(var(--ink-deep))" }}>
            {formatCents(g.chargedCents)}
          </p>
        </Link>
      ))}
    </div>
  );
}
