/**
 * SHO-266 (deep audit 12-03): the shop's payout line under a finished order, said for where THIS shop stands.
 * A pending payout read "...once payouts are set up in Settings and nothing is on hold" for every shop, including one
 * whose payouts work, with no link and a screen name that doesn't exist. Now:
 *   - payouts work: it is being sent, and when banks show it;
 *   - no payout account yet: "Add your bank" links to You > Money (/profile?tab=payment);
 *   - payout setup not offered right now (paused, or not open to this member yet): it waits safely, no link;
 *   - not known yet: the neutral words.
 * A sent payout names its day; a failed one links to the payout account (Declutter's FailedPayoutLink).
 * The status reads share one cached query each (useStripeConnectStatus, usePayoutSetupBlock): no request per card.
 */
import { Link } from "react-router-dom";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { payoutText, SHOP_PAYOUT_MAX_TRIES, type ShopPayout, type ShopPayoutSetup } from "@/lib/shops/handover";
import { FailedPayoutLink } from "@/components/declutter/FailedPayoutLink";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

const LINE = "text-ds-13 font-semibold"; // SHO-289: body text, never the smallest line on the card

type CardPayout = ShopPayout & { /** SMA-14: the order's handover time, for the buyer's 24 hours. */ handed_over_at?: string | null };

export function ShopPayoutLine({ payout }: { payout: CardPayout }) {
  useLanguage();
  if (payout.status === "pending") return <PendingPayoutLine payout={payout} />;
  const failedRetrying = payout.status === "failed" && Number(payout.attempts ?? 0) < SHOP_PAYOUT_MAX_TRIES;
  return (
    <p className={LINE} data-testid="shop-payout-line">
      {payoutText(payout)}
      {failedRetrying ? <FailedPayoutLink /> : null}
    </p>
  );
}

function PendingPayoutLine({ payout }: { payout: CardPayout }) {
  const block = usePayoutSetupBlock();
  const { profile } = useCurrentUser();
  const { payoutPrompt } = useStripeConnectStatus();
  const setup: ShopPayoutSetup = block !== null ? "blocked"
    : payoutPrompt.kind === "setup" ? (payoutPrompt.checking ? "checking" : "needs_setup")
      : payoutPrompt.kind === "none" && !!profile ? "ready"
        : null;
  return (
    <p className={LINE} data-testid="shop-payout-line" data-payout-setup={setup ?? "unknown"}>
      {payoutText(payout, setup)}
      {setup === "needs_setup" ? (
        <>{" "}<Link to="/profile?tab=payment" className="link-standard underline font-semibold" data-testid="shop-payout-setup-link">{t("shb.payout.setUpLink")}</Link></>
      ) : null}
    </p>
  );
}
