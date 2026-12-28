import type { Prefs } from "./types";
import { declutterRows, shopsRows } from "./constants";
import { declutterColumnsPresent, shopsColumnsPresent, type ColumnPresence } from "./deployLagColumns";
import { REMINDER_PREF_KEYS } from "./JobRemindersGroup";
import { groupExtraKeys, shownMainRows } from "./MainRowGroups";
import { switchKeys, turnedOffCount } from "./groupStatus";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";

/**
 * V-358 review: every switch on the page that starts ON for everyone and is off now, the Declutter and Shops groups
 * (when their columns are deployed, the same test that shows them) and the Job reminders switches included. Otherwise a
 * member who turned off Declutter offers was told nothing below needed changing. The two "All notifications" switches
 * are not counted: the line says those in words (SET-10).
 */
export function summaryOffCount(columns: ColumnPresence, shownOn: (key: keyof Prefs) => boolean): number {
  const shown = [
    ...shownMainRows(columns),
    ...(declutterColumnsPresent(columns) ? declutterRows : []),
    ...(shopsColumnsPresent(columns) ? shopsRows : []),
  ];
  const extra = [...groupExtraKeys("Messages", columns), ...groupExtraKeys("Jobs", columns), ...REMINDER_PREF_KEYS.filter((k) => columns[k])];
  return turnedOffCount(switchKeys(shown, extra), shownOn);
}

/**
 * V-358 (visual audit 12-3, fix queue Q3-16): the Notifications page runs about seven phone screens of switches with no
 * overview, so a newcomer could not tell whether they needed to do anything. One line under the title says it: push or
 * email turned off for everything, how many alerts the member turned off, or all set; and (while no phone or browser
 * gets push) to turn alerts on below, as the push card sits under this line.
 */
export function NotificationSummary({ off, pushOn, emailOn, noPushDevice }: { off: number; pushOn: boolean; emailOn: boolean; noPushDevice: boolean }) {
  const { t } = useLanguage();
  const main = !pushOn && !emailOn ? t("np.summary.bothOff") : !pushOn ? t("np.summary.pushOff") : !emailOn ? t("np.summary.emailOff") : null;
  const count = off === 1 ? t("np.summary.oneOff") : off > 1 ? t("np.summary.someOff", { n: off }) : null;
  // While no phone or browser gets push the card below does need the member, so "Nothing below needs changing" is not said.
  const status = [main, count].filter(Boolean).join(" ") || (noPushDevice ? t("np.summary.allOnButPush") : t("np.summary.allOn"));
  return (
    <p data-testid="notif-summary" className="mb-3 font-sans text-ds-13 text-muted-foreground">
      {status}
      {noPushDevice && <> {t("np.summary.turnOnPush")}</>}
    </p>
  );
}
