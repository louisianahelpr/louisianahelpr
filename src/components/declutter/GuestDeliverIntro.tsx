/**
 * FTU-1266 / FTU-0987 (fix queue 12-03): a signed-out visitor who opened a "Deliver for pay" link
 * (/declutter?tab=deliver or ?view=deliver) got Browse alone, a grid of items for sale with nothing about earning.
 * They now see the Deliver tab's own explainer (DeliverExplainer: what it is and what a driver earns, from the real
 * pay rule) with "Sign up to deliver" and "Log in", each coming back to the Deliver tab. Browse stays under it.
 * Loaded on its own, only for such a link, so plain guest Browse downloads none of it.
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import { DeliverExplainer } from "./DeclutterDeliverExplainer";
import "@/lib/i18n/enDeclutter";

export const GUEST_DELIVER_BACK = encodeURIComponent("/declutter?tab=deliver");

export function GuestDeliverIntro() {
  const { t } = useLanguage();
  return (
    <div className="space-y-3" data-guest-deliver="">
      <DeliverExplainer />
      <div className="flex flex-wrap items-center gap-4">
        <Button asChild variant="primary" size="md" className="rounded-full px-5">
          <Link to={`/signup?redirect=${GUEST_DELIVER_BACK}`} data-guest-deliver-signup="">{t("decl.guestDeliver.signUp")}</Link>
        </Button>
        <Link to={`/login?redirect=${GUEST_DELIVER_BACK}`} className="inline-flex min-h-11 items-center text-ds-15 font-semibold link-standard text-[hsl(var(--bark))]" data-guest-deliver-login="">
          {t("decl.guestDeliver.logIn")}
        </Link>
      </div>
    </div>
  );
}
