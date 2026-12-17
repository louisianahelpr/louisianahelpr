/**
 * A shop's hours in Louisiana time: "Open now · until 5 PM" or "Closed ·
 * opens Tuesday 9 AM". Shared by the shop page (ShopProfile) and the Browse
 * card (ShopsHomeView), so the two never disagree.
 */
import type { ShopHour } from "@/lib/shops/api";
import { louisianaNow } from "./louisianaClock";
import { wordInLang } from "@/lib/i18n/inLang";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function fmtTime(t: string): string {
  const [hh, mm] = t.split(":").map(Number);
  const ampm = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return mm ? `${h12}:${String(mm).padStart(2, "0")} ${ampm}` : `${h12} ${ampm}`;
}

// louisianaNow lives in its own leaf so Home's shop-order reads (home-shop-reads) can use it without this module.
export { louisianaNow };

/**
 * "Open now · until 5 PM", "Closed · opens Tuesday 9 AM", or null when the shop set no hours. SHO-014: in Spanish
 * "Abierto ahora · hasta las 5 PM" / "Cerrado · abre el martes a las 9 AM" (enShopsBrowse shb.hours.*); English reads
 * the same words as before, even where the Shops dictionary has not loaded.
 */
export function openStatus(hours: ShopHour[], now: Date = new Date()): { open: boolean; label: string } | null {
  if (hours.length === 0) return null;
  const { weekday, hhmm } = louisianaNow(now);
  const current = hours.find((h) => h.weekday === weekday && h.opens <= hhmm && hhmm < h.closes);
  if (current) {
    const time = fmtTime(current.closes);
    return { open: true, label: wordInLang("shb.hours.openUntil", `Open now · until ${time}`, { time }) };
  }
  // SHO-173: d === 7 is the same weekday next week (a shop open one day a week, after today's hours).
  for (let d = 0; d <= 7; d++) {
    const day = (weekday + d) % 7;
    const next = hours
      .filter((h) => h.weekday === day && (d > 0 || h.opens > hhmm))
      .sort((a, b) => a.opens.localeCompare(b.opens))[0];
    if (next) {
      const when = d === 0 ? wordInLang("shb.hours.today", "today") : d === 1 ? wordInLang("shb.hours.tomorrow", "tomorrow") : wordInLang(`shb.hours.on.${day}`, WEEKDAYS[day]);
      const time = fmtTime(next.opens);
      return { open: false, label: wordInLang("shb.hours.opensAt", `Closed · opens ${when} ${time}`, { when, time }) };
    }
  }
  return { open: false, label: wordInLang("shb.hours.closed", "Closed") };
}
