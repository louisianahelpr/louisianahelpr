import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

/**
 * Board 177's two doors from You → Money: "Payout history" (bank payouts, each
 * opening what it carried) and "Receipts" (what left your card, fees owed, tax
 * forms). Payout history is offered only once payouts are set up: without a
 * payout account there are no bank payouts to list.
 * FTU-0681 (fix queue 1203 Q3-39): gift cards and referrals are money too, so Money links them (they lived only under
 * Settings › More): "Gift cards" on both halves, "Referrals" on the Earned half.
 */
export function MoneyRecordRows({ showPayouts, earned = false }: { showPayouts: boolean; earned?: boolean }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const rows = [
    ...(showPayouts ? [{ key: "payout_history", title: t("mny.payoutHistory"), sub: t("mny.payoutHistorySub") }] : []),
    { key: "receipts", title: t("mny.receipts"), sub: t("mny.receiptsSub") },
    { key: "gift_card", title: t("mny.giftCards"), sub: t("mny.giftCardsSub") },
    ...(earned ? [{ key: "referral", title: t("mny.referrals"), sub: t("mny.referralsSub") }] : []),
  ];
  return (
    <div className="space-y-2" data-money-record-rows="">
      {rows.map((r) => (
        <ListRow
          key={r.key}
          onClick={() => navigate(`/profile?tab=${r.key}`)}
          className="rounded-2xl liquid-glass gap-3 px-4 py-3"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{r.title}</span>
            <span className="block text-ds-11 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>{r.sub}</span>
          </span>
          {/* Polish audit 11-27 #72: a 20px chevron (the 13px "›" read as a stray mark). */}
          <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" data-money-chevron="" />
        </ListRow>
      ))}
    </div>
  );
}
