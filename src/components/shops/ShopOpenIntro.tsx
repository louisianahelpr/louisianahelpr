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
    // V-463 (audit 12-3): the money lines (what the shop keeps, how buyers pay, when the money reaches the bank) sit in
    // a small tinted box at 14px above the form, instead of one 13px gray line that never said how selling pays.
    <div className="rounded-ds-md p-card text-ds-14 text-foreground" style={{ background: "hsl(var(--bark) / 0.08)" }} data-shop-open-intro="">
      <p>
      {t("sed.intro")}
      </p>
      <p className="mt-1.5" data-shop-open-money="">
      {t("sed.introMoney")}
      {" "}{!feeOwed ? t("sed.introPayouts") : feeCents ? t("sed.introPayoutsFee", { fee: dollars(feeCents) }) : t("sed.introPayoutsFeeNoAmount")}
      </p>
    </div>
  );
}
