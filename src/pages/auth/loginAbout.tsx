import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

/** V-058: one line on the Log in card that names Louisiana Helpr and says what it is. V-059: sent here from Shops, it
 *  says what Shops are instead. */
export function LoginAbout({ redirect }: { redirect: string | null }) {
  const { t } = useLanguage();
  const shops = !!redirect && /^\/shops(?:[/?#]|$)/.test(redirect);
  return <p className="text-ds-14 text-muted-foreground [text-wrap:pretty]" data-login-about="">{shops ? t("login.aboutShops") : t("login.about")}</p>;
}

/** HSU-16: the way out, on the two-step code screen, for someone whose phone is gone. The words were only in Settings,
 *  which they cannot open while logged out. */
export function LoginLostPhone() {
  const { t } = useLanguage();
  return (
    <p className="text-center text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-login-lost-phone="">
      {t("login.mfaLostPhone")}{" "}
      <Link to="/support?topic=login" className="tap-44 font-semibold underline" style={{ color: "hsl(var(--bark))" }}>{t("login.mfaContact")}</Link>
    </p>
  );
}

/** V-063: the Log in page has no site header, so a visitor who only wants to look gets a way to the public list. */
export function LoginJustLooking() {
  const { t } = useLanguage();
  return (
    <p className="pt-3 text-center text-ds-13 text-muted-foreground" data-login-just-looking="">
      {t("login.justLooking")}{" "}
      <Link to="/browse" className="font-bold inline-flex items-center min-h-11 px-1" style={{ color: "hsl(var(--bark))" }}>
        {t("login.browseLink")}
      </Link>
    </p>
  );
}
