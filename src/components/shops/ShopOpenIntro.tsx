/**
 * The first lines of /shops/mine before a shop exists (shops audit 11-08 #9): everything the owner meets before the
 * first sale, said before they fill in the form. Opening is free; there is no ID check for Shops (owner 2026-11-20,
 * 20261120203904); the one-time account setup fee comes out of the first payout (shop_payout_take_setup_fee, the
 * platform's live amount).
 */
import { useOnboardingFeeCents } from "@/hooks/useOnboardingFee";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

export default function ShopOpenIntro() {
  const feeCents = useOnboardingFeeCents();
  const { profile } = useCurrentUser();
  const { t } = useLanguage();
  const feeOwed = profile?.onboarding_fee_paid !== true;
  return (
    <p className="text-ds-13 text-muted-foreground">
      {t("sed.intro")}
      {" "}{!feeOwed ? t("sed.introPayouts") : feeCents ? t("sed.introPayoutsFee", { fee: dollars(feeCents) }) : t("sed.introPayoutsFeeNoAmount")}
    </p>
  );
}
