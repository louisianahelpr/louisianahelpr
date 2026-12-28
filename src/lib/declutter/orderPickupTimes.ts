/**
 * A3-18 / A3-19 (lead 11-01 5:01 PM; A3-50: the 7-day rule): when a paid Declutter pickup happens, or by when it must
 * be booked. Read from the order row (declutter_orders.pickup_slot_start / pickup_slot_end, B110; book_by,
 * 20261101230519), never computed on the client.
 *   - A time chosen at checkout and booked: the card names it ("Pickup Sat 11/2, 3–5 PM · porch"), with no "by".
 *   - Nothing booked: the card says "· by <book_by>" (paid + 7 days). Nothing is cancelled at it (owner Q2477).
 * Times are said in Louisiana time, as the notices are (America/Chicago).
 * Guard: src/lib/declutter/orderPickupTimes.test.ts.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";

export type OrderPickupTimes = {
  id: string;
  book_by: string | null;
  pickup_slot_start: string | null;
  pickup_slot_end: string | null;
};

/** The database answers these while the columns or their grant are not deployed yet (the web can ship first): no times, not an error. */
const COLUMN_NOT_YET = new Set(["42703", "PGRST204", "42501"]);

export async function fetchOrderPickupTimes(orderIds: string[]): Promise<OrderPickupTimes[]> {
  if (orderIds.length === 0) return [];
  const res = await supabase.from("declutter_orders").select("id, book_by, pickup_slot_start, pickup_slot_end").in("id", orderIds);
  if (res.error && COLUMN_NOT_YET.has(res.error.code ?? "")) return [];
  // Any other error throws through unwrap() so the retry policy keeps the HTTP status (queryReadsThrowThroughUnwrap).
  // The generated types predate book_by (20261101230519); the row shape is the select above.
  return (unwrap(res) ?? []) as unknown as OrderPickupTimes[];
}

export const orderPickupTimesKey = (orderIds: string[]) => ["declutter", "order-pickup-times", orderIds.join(",")] as const;

const TZ = "America/Chicago";
// Some engines put a narrow no-break space before AM/PM; the words use a plain space, as the notices do.
const part = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(d).replace(/[\u202f\u00a0]/g, " ");
// DBU-13: the day and "a.m."/"p.m." in the member's language. In Spanish "mar, 29 de dic", as every other date on the card
// (orderWhen); it read "Tue 12/29" beside "mar, 29/12", and in January "1/5" and "5/1" for one day.
const esDay = (d: Date) => new Intl.DateTimeFormat("es-US", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(d).replace(/[\u202f\u00a0]/g, " ");
const day = (d: Date) => (getLang() === "es" ? esDay(d) : `${part(d, { weekday: "short" })} ${part(d, { month: "numeric", day: "numeric" })}`);
const ampm = (d: Date) => {
  const pm = part(d, { hour: "numeric", hour12: true }).endsWith("PM");
  return getLang() === "es" ? (pm ? "p.m." : "a.m.") : pm ? "PM" : "AM";
};
/** "3" or "3:30", no AM/PM. */
const clock = (d: Date) => {
  const [h, m] = part(d, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?[AP]M$/, "").split(":");
  return m === "00" ? h : `${h}:${m}`;
};

/** "Sat 11/2, 3–5 PM" for a porch window; "Sat 11/2, 3:30 PM" for an exact time (as declutter_pickup_when says them). */
export function pickupWhenWords(startIso: string, endIso: string | null, porch: boolean): string {
  return `${day(new Date(startIso))}, ${timeWords(startIso, porch ? endIso : null)}`;
}

/** "3–5 PM" for a window, "3:30 PM" for one time. */
function timeWords(startIso: string, endIso: string | null): string {
  const a = new Date(startIso);
  if (!endIso) return `${part(a, { hour: "numeric", minute: "2-digit", hour12: true }).replace(/\s?[AP]M$/, "")} ${ampm(a)}`;
  const b = new Date(endIso);
  return ampm(a) === ampm(b)
    ? `${clock(a)}–${clock(b)} ${ampm(b)}`
    : `${clock(a)} ${ampm(a)}–${clock(b)} ${ampm(b)}`;
}

/** DEC-178: the clock part alone ("3–5 PM", "4:30 PM"), in Louisiana time, for a line that already says the day ("Today, 3–5 PM"). */
export function clockOnlyWords(startIso: string, endIso: string | null = null): string {
  return timeWords(startIso, endIso);
}

/** "by Sun 11/8, 5:07 PM". */
export function bookByWords(iso: string): string {
  const d = new Date(iso);
  // Area 06b H1 (design audit 11-18): Spanish read "Siguiente: … · by Thu 11/19"; the "by" and the date are in the
  // member's language ("antes de jue, 19 de nov, 5:07 p.m."), the same dp.byTime words timeLeft uses.
  if (getLang() === "es") {
    const es = new Intl.DateTimeFormat("es-US", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(/[\u202f\u00a0]/g, " ");
    return t("dp.byTime", { time: es });
  }
  return `by ${day(d)}, ${part(d, { hour: "numeric", minute: "2-digit", hour12: true })}`;
}

/**
 * What the card says about the time, from the order row and whether a time is booked:
 *   - chosen: the checkout time is the booked one (words, no "by");
 *   - by: nothing booked yet and a book_by is set ("by <date>");
 *   - neither: null (an old booking says its own time, as before).
 */
export function orderTimeWords(t: OrderPickupTimes | null | undefined, handover: string | null, bookedSlotStart: string | null):
  { chosen: string | null; by: string | null } {
  const booked = !!bookedSlotStart;
  // Audit 1110 F405: a door or meetup booking whose time is not the checkout time (moved, the checkout time had passed,
  // or no order times read) still names the BOOKING's own time, so the order chat's line (which has no booking panel
  // "below" it) and the buyer's line carry the same time. A porch booking is a day, never shown as a clock time (A1-C2).
  const own = booked && handover !== "porch" ? pickupWhenWords(bookedSlotStart!, null, false) : null;
  if (!t) return { chosen: own, by: null };
  const chosen = booked && t.pickup_slot_start && Date.parse(t.pickup_slot_start) === Date.parse(bookedSlotStart!)
    ? pickupWhenWords(t.pickup_slot_start, t.pickup_slot_end, handover === "porch")
    : own;
  return { chosen, by: !booked && t.book_by ? bookByWords(t.book_by) : null };
}

/**
 * F424 (whole-app audit 2026-11-10): the order CHAT has no booking panel below its step line, so a booked time the
 * checkout row does not name (moved, or an old booking) is said from the booking itself, never "the pickup time below".
 */
export function chatTimeWords(t: OrderPickupTimes | null | undefined, handover: string | null,
  booking: { slot_start: string | null; slot_end: string | null } | null): { chosen: string | null; by: string | null } {
  const words = orderTimeWords(t, handover, booking?.slot_start ?? null);
  // A porch line never points below (it names the day or the photo), so only the door and meetup lines need it.
  if (words.chosen || !booking?.slot_start || handover === "porch") return words;
  return { ...words, chosen: pickupWhenWords(booking.slot_start, booking.slot_end, false) };
}
