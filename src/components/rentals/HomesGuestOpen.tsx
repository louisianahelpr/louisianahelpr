import { Link } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enRentalsGate";

const BACK = encodeURIComponent("/rentals");

/**
 * HOM-26: /rentals for a signed-out visitor once Homes is open to everyone (RentalsGuestGate reads the switch). The list
 * itself needs an account (rentals_browse_listings refuses anyone signed out), so this says what Homes is and leads to
 * sign-up, as Shops does (ShopsGuestRoute).
 */
export default function HomesGuestOpen() {
  const { t } = useLanguage();
  return (
    <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null} showAdd={false}>
      <BrowseEmptyState
        icon={KeyRound}
        title={t("homes.guest.title")}
        body={t("homes.guest.body")}
        action={
          <div className="flex flex-col items-center gap-1" data-homes-guest-open="">
            <Button asChild variant="primary" size="wrap" className="rounded-full px-6">
              <Link to={`/signup?redirect=${BACK}`}>{t("homes.guest.signUp")}</Link>
            </Button>
            <p className="text-ds-13 text-muted-foreground">
              {t("homes.guest.member")}{" "}
              <Link className="link-standard inline-flex min-h-11 items-center px-1 font-semibold" to={`/login?redirect=${BACK}`}>
                {t("g.logIn")}
              </Link>
            </p>
          </div>
        }
      />
    </SectionScreen>
  );
}
