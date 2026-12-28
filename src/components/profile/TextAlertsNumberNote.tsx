import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CHANGE_TEXT_NUMBER_PARAM, formatUsPhone, normalizeUsPhone, type SmsConsent } from "@/lib/smsConsent";
import { fetchSmsConsent } from "@/lib/smsConsentQuery";
import "@/lib/i18n/enAccount";
import { useLanguage } from "@/lib/i18n/language";

/**
 * SET-05: saving a new phone in Edit profile never moved text alerts (the new number has to confirm a code first), and
 * nothing said so. Under the phone box: where texts still go, and a way to move them, while the two numbers differ.
 * Nothing shows while texts are off, or when the read fails (the note is extra; the save is unaffected).
 */
export function TextAlertsNumberNote({ phone }: { phone: string }) {
  const { t } = useLanguage();
  // A plain read, not React Query: Edit profile also renders outside the app's query provider (its tests).
  const [data, setData] = useState<SmsConsent | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const consent = await fetchSmsConsent();
        if (alive) setData(consent);
      } catch (e) {
        console.warn("[TextAlertsNumberNote] text alert number not read", e);
      }
    })();
    return () => { alive = false; };
  }, []);
  const typed = normalizeUsPhone(phone);
  if (!data?.sms_opt_in || !data.phone_e164 || !typed || typed === data.phone_e164) return null;
  return (
    <p className="mt-1.5 text-ds-13 leading-snug text-foreground" role="status" data-text-alerts-number="">
      {t("pef.textsStillGoTo", { phone: formatUsPhone(data.phone_e164) })}{" "}
      <Link to={`/profile?tab=notifications&${CHANGE_TEXT_NUMBER_PARAM}=change`} className="font-semibold text-primary underline underline-offset-2">
        {t("pef.textsMove")}
      </Link>
    </p>
  );
}
