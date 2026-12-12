/**
 * "Today 3 PM", "Tomorrow 9 AM" or "Tue, Dec 8, 3 PM" (DEC-405: one style on the sheet, the panels and the notices) for a free-ask pickup time, in Louisiana time and the viewer's language. Shared
 * by the item page (DeclutterFreeClaim) and Selling's "Free items to give" row (FTU-1300), so both name the same time.
 * Each caller passes its own "today" words, so no screen dictionary rides with this file onto another screen.
 */
import { getLang } from "@/lib/i18n/language";

export function pickupTimeLabel(iso: string, today: (time: string) => string, tomorrow?: (time: string) => string): string {
  const zone = "America/Chicago";
  // F260q: day and clock words in the viewer's language.
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).format(x);
  const time = new Intl.DateTimeFormat(locale, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(d).replace(":00", "");
  if (day(d) === day(new Date())) return today(time);
  // FTU-0727: a caller that passes its "tomorrow" words reads the day after today the way the ask sheet does.
  if (tomorrow && day(d) === day(new Date(Date.now() + 86_400_000))) return tomorrow(time);
  return `${new Intl.DateTimeFormat(locale, { timeZone: zone, weekday: "short", month: "short", day: "numeric" }).format(d)}, ${time}`;
}
