import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import { boostPriceForTier, formatFeeUsd } from "@/lib/productPrices";
import { monthlyFreeBoostsRemaining } from "@/lib/subscriptionTiers";
import "@/lib/i18n/enJobPoster";
import { t } from "@/lib/i18n/language";

/**
 * FTU-1713: the Boost row's words, "Not getting applicants? Boost for $3". The price is the one JobBoostDialog quotes
 * (the same tier rule, the same monthly free boosts), so the row never names a price the sheet then changes; a member
 * whose boost is free reads "Boost it" with no price.
 */
export function useBoostLabel(): string {
  const membershipsOn = useMembershipsOn();
  const { profile } = useCurrentUser();
  const tier = (profile?.subscription_tier ?? "free") as string;
  const expires = profile?.subscription_expires_at ? new Date(profile.subscription_expires_at) : null;
  const active = membershipsOn && (expires ? expires > new Date() : true);
  const price = boostPriceForTier(tier, active);
  const free = price.free
    || monthlyFreeBoostsRemaining(tier, active, profile?.boost_credit_used_month, profile?.boost_credit_used_count) > 0;
  return free ? t("jp.boostAskFree") : t("jp.boostAsk", { price: formatFeeUsd(price.free ? 0 : price.cents) });
}
