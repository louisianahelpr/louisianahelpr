import type { Prefs, Row } from "./types";
import { defaultPrefs } from "./constants";

/**
 * V-358 review (fix queue Q3-16): how many of a group's switches start ON for everyone and are off now: each row's App
 * switch, its Email switch (a row with no email has only App) and any `extraKeys` drawn in the group (quote reminders
 * email, Job reminders). A switch that starts off (Helpr on the way by email) is never counted. `emailOn` says what a
 * switch shows (NotificationPreferences' `shownOn`: the Promotions email can be never chosen).
 */
/** What a switch shows, the way the page summary reads it: an email switch through `emailOn`, any other from `prefs`. */
const isOn = (prefs: Prefs, k: keyof Prefs, emailOn: (key: keyof Prefs) => boolean): boolean =>
  k.startsWith("email_") && k !== "email_enabled" ? emailOn(k) : prefs[k] === true;

export function groupOffCount(
  prefs: Prefs,
  shownRows: readonly Row[],
  emailOn: (key: keyof Prefs) => boolean,
  extraKeys: readonly (keyof Prefs)[] = [],
): number {
  const keys: (keyof Prefs)[] = [...extraKeys];
  for (const r of shownRows) {
    keys.push(r.key);
    if (!r.noEmailSwitch) keys.push(r.emailKey);
  }
  return keys.filter((k) => defaultPrefs[k] === true && !isOn(prefs, k, emailOn)).length;
}
