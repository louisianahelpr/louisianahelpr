import type { Prefs, Row } from "./types";
import { declutterRows, defaultPrefs, rows, shopsRows } from "./constants";
import { declutterColumnsPresent, shopsColumnsPresent, type ColumnPresence } from "./deployLagColumns";
import { REMINDER_PREF_KEYS } from "./JobRemindersGroup";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";

/**
 * V-358 (visual audit 12-3, fix queue Q3-16): the Notifications page runs about seven phone screens of switches with no
 * overview, so a newcomer could not tell whether they needed to do anything. One line under the title says it: all
 * set, or how many switches the member turned off, and (while no phone or browser gets push) to turn alerts on below
 * (the push card sits under this line).
 * Counts the two master switches and every main row's App and Email switch (a row with no email has only App) that
 * start ON for everyone and are off now; a switch that starts off (Helpr on the way by email) is not counted.
 */
export function offSwitchCount(
  prefs: Prefs,
  shownRows: readonly Row[],
  emailOn: (key: keyof Prefs) => boolean,
  extraKeys: readonly (keyof Prefs)[] = [],
): number {
  const keys: (keyof Prefs)[] = ["push_enabled", "email_enabled", ...extraKeys];
  for (const r of shownRows) {
    keys.push(r.key);
    if (!r.noEmailSwitch) keys.push(r.emailKey);
  }
  return keys.filter((k) => defaultPrefs[k] === true && !(k.startsWith("email_") && k !== "email_enabled" ? emailOn(k) : prefs[k] === true)).length;
}

/**
 * V-358 review: every switch on the page that starts ON counts, not only the main rows: the Declutter and Shops
 * groups (when their columns are deployed, the same test that shows them), the Job reminders switches and the
 * quote reminders email. Otherwise a member who turned off Declutter offers was told nothing below needed changing.
 */
export function summaryOffCount(prefs: Prefs, columns: ColumnPresence, emailOn: (key: keyof Prefs) => boolean): number {
  const shown: Row[] = [
    ...rows,
    ...(declutterColumnsPresent(columns) ? declutterRows : []),
    ...(shopsColumnsPresent(columns) ? shopsRows : []),
  ];
  const extra: (keyof Prefs)[] = REMINDER_PREF_KEYS.filter((k) => columns[k]);
  if (columns.email_quote_reminders) extra.push("email_quote_reminders");
  return offSwitchCount(prefs, shown, emailOn, extra);
}

export function NotificationSummary({ off, noPushDevice }: { off: number; noPushDevice: boolean }) {
  const { t } = useLanguage();
  // While no phone or browser gets push the card below does need the member, so "Nothing below needs changing" is not said.
  const allOn = noPushDevice ? t("np.summary.allOnButPush") : t("np.summary.allOn");
  const status = off === 0 ? allOn : off === 1 ? t("np.summary.oneOff") : t("np.summary.someOff", { n: off });
  return (
    <p data-testid="notif-summary" className="mb-3 font-sans text-ds-13 text-muted-foreground">
      {status}
      {noPushDevice && <> {t("np.summary.turnOnPush")}</>}
    </p>
  );
}
