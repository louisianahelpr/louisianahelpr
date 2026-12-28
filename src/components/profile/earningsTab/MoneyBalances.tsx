import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useSpendableGiftCards } from "@/hooks/useSpendableGiftCards";
import { formatCents } from "@/components/profile/earningsTab/earningsTabHelpers";
import { useLanguage } from "@/lib/i18n/language";
import { report } from "@/lib/errorLogger";
import "@/lib/i18n/enMoneyPages";

/** Unredeemed referral credit, in cents. A narrow read: the Referrals page's useReferralData also mints a code. */
async function fetchReferralCreditCents(userId: string): Promise<number> {
  const { data, error } = await supabase.from("referral_credits").select("amount").eq("user_id", userId).eq("redeemed", false);
  if (error) {
    report(error, { severity: "warning", tags: { source: "MoneyBalances" } });
    return 0;
  }
  return ((data ?? []) as Array<{ amount: number | string | null }>).reduce((s, r) => s + Math.round(Number(r.amount ?? 0) * 100), 0);
}

/**
 * FTU-1367: Money is where a newcomer looks for what they have, so spendable gift cards and referral credit (both
 * real money) get one compact row each under the Earned | Spent switcher, only when above $0.
 */
export function MoneyBalances() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const userId = user?.id;
  const gifts = useSpendableGiftCards();
  const referral = useQuery({
    queryKey: ["referral-credit-cents", userId],
    queryFn: () => fetchReferralCreditCents(userId!),
    enabled: !!userId,
    staleTime: 60_000,
  });
  const giftCents = gifts.cards.reduce((s, c) => s + c.amountCents, 0);
  const creditCents = referral.data ?? 0;
  if (giftCents <= 0 && creditCents <= 0) return null;
  return (
    <ul className="space-y-1" data-money-balances="">
      {giftCents > 0 && (
        <li className="flex items-center justify-between gap-3 text-ds-14" data-money-balance="gift">
          <span>
            {t("mny.bal.gift")} <span className="font-semibold tabular-nums">{formatCents(giftCents)}</span>
            {/* PRO-09: the balance adds the cards up; each one still pays for one job or order. */}
            {gifts.cards.length > 1 && <span className="block text-ds-12 text-muted-foreground" data-gift-one-per="">{t("mny.bal.giftOnePer", { n: gifts.cards.length })}</span>}
          </span>
          <Link to="/profile?tab=gift_card&show=received" className="inline-flex min-h-11 items-center font-semibold text-primary underline">
            {t("mny.bal.useIt")}
          </Link>
        </li>
      )}
      {creditCents > 0 && (
        <li className="flex items-center justify-between gap-3 text-ds-14" data-money-balance="referral">
          <span>
            {t("mny.bal.referral")} <span className="font-semibold tabular-nums">{formatCents(creditCents)}</span>
          </span>
          <Link to="/profile?tab=referral" className="inline-flex min-h-11 items-center font-semibold text-primary underline">
            {t("mny.bal.seeIt")}
          </Link>
        </li>
      )}
    </ul>
  );
}
