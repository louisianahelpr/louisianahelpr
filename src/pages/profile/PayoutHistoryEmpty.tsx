import { Landmark } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/button";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { useOpenActivitySections } from "@/components/profile/profileLanding/openActivitySections";
import { useLanguage } from "@/lib/i18n/language";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import "@/lib/i18n/enMoneyPages";

/**
 * Fix queue 1203 V-369 / V-370: Payout history with nothing in it. It was a gray "once you're hired" note stacked on
 * a gray "No payouts yet. When Stripe sends money..." line, then a blank page. Now ONE message: what this list is,
 * who Stripe is, and two ways to start earning. The not-hired-yet sentence (PayoutSetupPausedNotice's words) is part
 * of the same message, only when that is the reason, in the member's language. "Sell on Declutter" only when Declutter is open to them. Nothing here starts payout setup.
 */
export function PayoutHistoryEmpty() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const needsHire = usePayoutSetupBlock() === "needs_hire";
  // V-369: same answer as Your activity, so a member never lands on a section that is closed to them.
  const declutterOpen = useOpenActivitySections().open.some((s) => s.key === "declutter");
  return (
    <EmptyState
      variant="inline"
      icon={Landmark}
      title={t("mny.ph.emptyTitle")}
      body={
        <span data-payout-history-empty="">
          {needsHire && <><span>{t("mny.ph.needsHire")}</span>{" "}</>}
          {t("mny.ph.emptyBody")} {t("mny.ph.emptyStripe")}
        </span>
      }
      action={
        <div className="flex flex-col gap-2 w-full">
          <BarkPillButton type="button" className="w-full" onClick={() => navigate("/jobs")}>{t("mny.ph.findJob")}</BarkPillButton>
          {declutterOpen && (
            <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={() => navigate(SELL_START_PATH)}>{t("mny.ph.sellDeclutter")}</Button>
          )}
        </div>
      }
    />
  );
}
