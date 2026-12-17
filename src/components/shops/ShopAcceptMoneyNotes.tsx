import { useSellerSetupFeeDue } from "@/hooks/useSellerSetupFeeDue";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { formatPriceExact } from "@/lib/format";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/**
 * SHO-091 / SHO-077 / SHO-084 (Shops deep audit 12-03): what the accept dialog's "you get {amount}" leaves out. The first
 * payout has the one-time setup fee taken out (useSellerSetupFeeDue: only once it is known to be due, at the live
 * amount), and a shop with no payout account is told where to add it. Mounted only while the dialog is open, so the
 * payout status read never runs on the dashboard's first paint.
 */
export default function ShopAcceptMoneyNotes() {
  const { t } = useLanguage();
  const { due, cents } = useSellerSetupFeeDue();
  const { payoutPrompt } = useStripeConnectStatus();
  const setupBlock = usePayoutSetupBlock();
  const needsAccount = payoutPrompt.kind === "setup" && setupBlock !== "paused";
  if (!due && !needsAccount) return null;
  return (
    <>
      {due && <span className="mt-2 block" data-testid="shop-accept-setup-fee">{t("shb.dash.acceptSetupFee", { fee: `$${formatPriceExact(cents / 100)}` })}</span>}
      {needsAccount && <span className="mt-2 block" data-testid="shop-accept-payout-setup">{t("shb.dash.acceptPayoutSetup")}</span>}
    </>
  );
}
