import "@/lib/i18n/enNotifPrefs";
import { t } from "@/lib/i18n/language";
import type { Prefs, Row } from "./types";
import { defaultPrefs } from "./constants";

type ShownOn = (key: keyof Prefs) => boolean;

/** Every switch a set of rows draws: each row's Push and Email switch (a dash is no switch), and any `extraKeys`. */
export function switchKeys(shownRows: readonly Row[], extraKeys: readonly (keyof Prefs)[] = []): (keyof Prefs)[] {
  const keys: (keyof Prefs)[] = [...extraKeys];
  for (const r of shownRows) {
    if (!r.noPushSwitch) keys.push(r.key);
    if (!r.noEmailSwitch) keys.push(r.emailKey);
  }
  return keys;
}

/** How many of these switches start ON for everyone and are off now: what the member turned off. */
export const turnedOffCount = (keys: readonly (keyof Prefs)[], shownOn: ShownOn): number =>
  keys.filter((k) => defaultPrefs[k] === true && !shownOn(k)).length;

/**
 * SET-10: what a group's header says. It counted only switches that start on and left out the two "All notifications"
 * switches, so it said "All on" over switches that were off. Now: a main switch that is off comes first (nothing below
 * gets through that way), then how many the member turned off; "All on" only when every switch is on, and "Usual
 * settings" when the only ones off are those that start off for everyone.
 */
export function groupStatus(
  prefs: Prefs,
  shownRows: readonly Row[],
  shownOn: ShownOn,
  emailMasterEnabled: boolean,
  extraKeys: readonly (keyof Prefs)[] = [],
): string {
  const keys = switchKeys(shownRows, extraKeys);
  // Job reminders have one switch for every channel, so both main switches matter to them.
  const isEmail = (k: keyof Prefs) => k.startsWith("email_");
  const isReminder = (k: keyof Prefs) => k.startsWith("remind_");
  const pushOff = !prefs.push_enabled && keys.some((k) => !isEmail(k));
  const emailOff = !emailMasterEnabled && keys.some((k) => isEmail(k) || isReminder(k));
  if (pushOff && emailOff) return t("np.grp.bothOff");
  if (pushOff) return t("np.grp.pushOff");
  if (emailOff) return t("np.grp.emailOff");
  const off = turnedOffCount(keys, shownOn);
  if (off > 0) return off === 1 ? t("np.grp.oneOff") : t("np.grp.off", { n: off });
  return keys.every(shownOn) ? t("np.grp.allOn") : t("np.grp.usual");
}
