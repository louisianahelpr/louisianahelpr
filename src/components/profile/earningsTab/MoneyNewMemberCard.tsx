import { useContext } from "react";
import { Link } from "react-router-dom";
import { DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import "@/lib/i18n/enMoneyPages";
import { MoneyChooseView } from "./MoneyViewSwitcher";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

/**
 * Fix queue 12-03 Q3-24 (FTU-1345 / FTU-0668 / V-314): a brand-new member's Earned half. In place of "$0.00 total
 * earned · 0 jobs" and "$0.00 in tips", one card says what this page is for and gives two next steps, for everyone
 * (never role-based): find work, or sell something, plus where the fees are explained. EarningsTab decides "brand-new"
 * inside the Earned half's own arrival gate (pageReady), so the card is drawn in the same paint as the half and never
 * swaps in after a $0 card.
 */
export function MoneyNewMemberCard() {
  const { t } = useLanguage();
  const chooseView = useContext(MoneyChooseView);
  return (
    <div className="rounded-2xl liquid-glass p-card" data-money-new-member="">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <DollarSign className="w-4 h-4 text-primary" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display font-bold leading-tight text-ds-17" style={{ color: "hsl(var(--ink-deep))" }}>
            {t("mny.new.title")}
          </h2>
          <p className="font-sans mt-1 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("mny.new.body")}
          </p>
        </div>
      </div>
      {/* The green primary on the right of the pair (buttonPairsPrimaryRight); Sell names the shared start path. */}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="wrapSm">
          <Link to={SELL_START_PATH}>{t("mny.new.sell")}</Link>
        </Button>
        <Button asChild variant="primary" size="wrapSm">
          <Link to="/jobs?tab=browse">{t("mny.new.findWork")}</Link>
        </Button>
      </div>
      {/* V-308 (audit 12-3): someone who came to hire sees where paying lives: at checkout, and in Spent after. For
          everyone (never role-based); the button opens the Spent half the way the switch does. */}
      <p className="font-sans mt-3 text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-money-new-spent="">
        {t("mny.new.spent")}
        {chooseView && <>{" "}<InlineTextButton onClick={() => chooseView("spent")} data-money-new-see-spent="">{t("mny.new.seeSpent")}</InlineTextButton></>}
      </p>
      <Link to="/fees" className="link-standard tap-44 font-semibold text-ds-13 inline-block mt-3">
        {t("mny.new.fees")}
      </Link>
    </div>
  );
}
