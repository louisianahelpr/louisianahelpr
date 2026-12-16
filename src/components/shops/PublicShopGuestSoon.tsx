/**
 * FTU-0884 / FTU-1593 / FTU-0889 (fix queue 12-03 Q3-26): a signed-out visitor on a shared shop link while Shops is not
 * open to everyone. Signing up would not let them order yet, so the hero says so (the line members already get), offers
 * the app itself ("Join Louisiana Helpr free"), says once what Louisiana Helpr is (the landing's subhead), and keeps
 * "Already a member? Sign in". PublicShopView swaps back to "Sign up to order or message" once the switch opens.
 */
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";

export function PublicShopGuestSoon({ back }: { back: string }) {
  const { t } = useLanguage();
  return (
    <div className="w-full space-y-2" data-public-shop-guest-soon="">
      {/* SHO-032: never "opens soon" in the iPhone app (owner 10-31, hideUnopenedInApp). */}
      {!hideUnopenedInApp() && <p className="w-full rounded-xl bg-muted/70 px-3 py-2.5 text-center text-ds-13 text-muted-foreground">{t("shb.pub.opensSoon")}</p>}
      <div className="flex justify-center">
        <Button asChild variant="outline" className="w-full rounded-full sm:w-auto sm:px-8">
          <Link to="/signup">{t("shb.pub.join")}</Link>
        </Button>
      </div>
      <p className="text-center text-ds-13 text-muted-foreground">
        {t("shb.pub.whatIsBefore")}{" "}
        <Link className="link-standard font-semibold" to="/">Louisiana Helpr</Link>{" "}
        {t("shb.pub.whatIsAfter")}
      </p>
      <p className="text-center text-ds-13 text-muted-foreground">
        {t("shb.pub.member")}{" "}
        <Link className="link-standard inline-flex min-h-11 items-center px-1 font-semibold" to={`/login?redirect=${back}`}>
          {t("shb.pub.signIn")}
        </Link>
      </p>
    </div>
  );
}
