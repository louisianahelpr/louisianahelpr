/**
 * The first lines of /shops/mine before a shop exists (shops audit 11-08 #9): everything the owner meets before the
 * first sale, said before they fill in the form. Opening is free; there is no ID check for Shops (owner 2026-11-20,
 * 20261120203904).
 *
 * SHO-055 (Shops deep audit 12-03): one faint paragraph became a card a stranger can read: what a shop is for (used
 * things go in Declutter), how an order's card hold works (ORDER_HOLD_TEXT, from the owner's side), that the street
 * address stays private (shb.edit.storefrontHint's rule), that the shop shows as soon as it opens, and what comes next.
 * "You need to be 18 or older" is gone: every member attests 18+ at sign-up (owner rule). The one-time setup fee is
 * named only when the platform's live amount is above $0 (`onboarding_fee_cents`; 0 on prod when measured 12-15),
 * never while that read is out, so the words don't change under the reader and never name a fee that isn't charged.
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
  const fee = profile?.onboarding_fee_paid !== true && feeCents !== null && feeCents > 0 ? feeCents : null;
  return (
    // V-463 (audit 12-3) + SHO-055: one readable card; the money line (what the shop keeps, how buyers pay, when the
    // money reaches the bank) is its own bullet.
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-open-intro-title" data-shop-open-intro="">
      <h2 id="shop-open-intro-title" className="text-ds-15 font-semibold text-foreground">{t("sed.introTitle")}</h2>
      <p className="text-ds-13 text-foreground">{t("sed.intro")}</p>
      <ul className="list-disc space-y-1 pl-5 text-ds-13 text-foreground">
        <li data-shop-open-money="">{t("sed.introMoney")}</li>
        <li>{t("sed.introHold")}</li>
        <li>{t("sed.introAddress")}</li>
        <li>{t("sed.introLive")}</li>
        <li>{fee !== null ? t("sed.introPayoutsFee", { fee: dollars(fee) }) : t("sed.introPayouts")}</li>
      </ul>
    </section>
  );
}
