import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { report } from "@/lib/errorLogger";
import { openInRealBrowser } from "@/lib/inAppBrowser";
import { readFirstTouch } from "@/lib/signupSource";
import { useLanguage } from "@/lib/i18n/language";
import { withHeldGift } from "@/pages/auth/useHeldLink";
import "@/lib/i18n/enScreens";

/**
 * This page's address for another browser. A gift card's claim token was taken out of the address (SEQ-01), so it goes
 * back into the copy, or the gift would not follow the person to Safari or Chrome. Worked out at the tap only: drawn
 * into the page, a token could be read by whatever records pages.
 */
function addressForAnotherBrowser(): string {
  const url = new URL(window.location.href);
  const redirect = withHeldGift(url.searchParams.get("redirect"));
  if (redirect) url.searchParams.set("redirect", redirect);
  return url.href;
}

/**
 * What Log in and Sign up show instead of "Continue with Google" inside Facebook's or Instagram's browser (FTU-0019).
 * GRO-01: the way out is one tap that opens this page in Safari or Chrome, where Google works, not a menu to find. The
 * tap can do nothing in some versions of those apps, so the menu and "Copy link" stay right under it.
 * Guard: src/test/googleSignInHiddenInAppBrowsers.test.tsx.
 */
export function InAppBrowserHelp() {
  const { t } = useLanguage();
  const wayOut = (page: string) => openInRealBrowser(page, readFirstTouch()?.source ?? null, navigator.userAgent);
  const out = wayOut(window.location.href);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(addressForAnotherBrowser());
      toast(t("auth.inAppCopied"), { id: "in-app-copy" });
    } catch (err) {
      // No clipboard in this web view (or it was refused): say how to copy by hand.
      report(err, { severity: "info", tags: { area: "auth", op: "inAppCopyLink" } });
      toast.error(t("auth.inAppCopyFailed"), { id: "in-app-copy" });
    }
  };
  return (
    <div data-in-app-help="" className="space-y-2 text-center text-ds-13 font-sans text-muted-foreground">
      {out && (
        <Button asChild variant="outline" size="authMain" className="w-full rounded-full text-foreground">
          <a
            href={out.href}
            data-in-app-open={out.name}
            onClick={(e) => e.currentTarget.setAttribute("href", wayOut(addressForAnotherBrowser())?.href ?? out.href)}
            onBlur={(e) => e.currentTarget.setAttribute("href", out.href)}
          >
            {t("auth.inAppOpen", { browser: out.name })}
          </a>
        </Button>
      )}
      <p data-in-app-way-out="">{t(out ? "auth.inAppNothing" : "auth.inAppWayOut")}</p>
      <Button type="button" variant="outline" size="sm" className="rounded-full" data-in-app-copy="" onClick={() => void copyLink()}>
        {t("auth.inAppCopy")}
      </Button>
      {!out && <p data-google-in-app="">{t("auth.googleInApp")}</p>}
    </div>
  );
}
