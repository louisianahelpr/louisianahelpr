import type { Prefs, Row } from "./types";
import { defaultPrefs } from "./constants";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";

/**
 * V-358 (visual audit 12-3, fix queue Q3-16): the Notifications page runs about seven phone screens of switches with no
 * overview, so a newcomer could not tell whether they needed to do anything. One line under the title says it: all
 * set, or how many switches the member turned off, and (while no phone or browser gets push) to turn alerts on above.
 * Counts the two master switches and every main row's App and Email switch (a row with no email has only App) that
 * start ON for everyone and are off now; a switch that starts off (Helpr on the way by email) is not counted.
 */
export function offSwitchCount(prefs: Prefs, rows: readonly Row[], emailOn: (key: keyof Prefs) => boolean): number {
  const keys: (keyof Prefs)[] = ["push_enabled", "email_enabled"];
  for (const r of rows) {
    keys.push(r.key);
    if (!r.noEmailSwitch) keys.push(r.emailKey);
  }
  return keys.filter((k) => defaultPrefs[k] === true && !(k.startsWith("email_") && k !== "email_enabled" ? emailOn(k) : prefs[k] === true)).length;
}

export function NotificationSummary({ off, noPushDevice }: { off: number; noPushDevice: boolean }) {
  const { t } = useLanguage();
  const status = off === 0 ? t("np.summary.allOn") : off === 1 ? t("np.summary.oneOff") : t("np.summary.someOff", { n: off });
  return (
    <p data-testid="notif-summary" className="mb-3 font-sans text-ds-13 text-muted-foreground">
      {status}
      {noPushDevice && <> {t("np.summary.turnOnPush")}</>}
    </p>
  );
}
