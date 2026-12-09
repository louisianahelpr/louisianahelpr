import type { WalletCardState } from "@/hooks/useWalletCard";
import { wordInLang } from "@/lib/i18n/inLang";

const BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  discover: "Discover",
  diners: "Diners Club",
  jcb: "JCB",
  unionpay: "UnionPay",
};

/** Stripe's card brand id as people say it ("visa" -> "Visa"); anything unknown reads "card". */
export function cardBrandLabel(brand: string): string {
  return BRANDS[brand.toLowerCase()] ?? "card";
}

/**
 * JOB-393 / V-334: under the auto-tip switch, which card the tip is charged to, or that a card has to be saved first.
 * Nothing while the card is loading or could not be read.
 */
export function AutoTipCardNote({ card }: { card: WalletCardState }) {
  if (card.status === "card") {
    const brand = cardBrandLabel(card.brand);
    return (
      <p data-testid="auto-tip-card" className="font-sans text-ds-12 text-muted-foreground">
        {wordInLang("mny.at.cardOn", `Charged to ${brand} •• ${card.last4}`, { brand, last4: card.last4 })}
      </p>
    );
  }
  if (card.status === "none") {
    return (
      <p data-testid="auto-tip-card" className="font-sans text-ds-12 text-muted-foreground">
        {wordInLang("mny.at.cardNone", "Save a card at your next checkout to turn this on")}
      </p>
    );
  }
  return null;
}
