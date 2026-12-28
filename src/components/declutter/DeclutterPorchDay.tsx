/**
 * Porch pickup is a DAY, not a time (owner 2026-10-28: "make porch just pick a day but they also need to
 * know once it's on the porch so they don't show up and it's not there"). The buyer picks one of the
 * seller's pickup days (declutter_porch_days); the seller puts it out that day and posts the porch photo,
 * which tells the buyer (the photo's notice) and turns the card to "It's out. Pick it up today."
 *
 * The server (20261028225038) holds every rule: which days, move once, never once it is out, the
 * no-show and the auto-pay from the END of the day. Until that migration is live (the days read comes
 * back null) and for a pickup already booked for a TIME, the card keeps the time picker (`fallback`).
 */
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { bookPorchDay, fetchMyHandover, fetchPorchDays, type MyBooking } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { t, useLanguage } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSellTabs";

/** "2026-10-29" -> a local date (never shifted by the device's time zone). */
function localDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** FTU-0832: today's date in Louisiana ("2026-10-29"), so "Today" on a porch day matches the card's Central times. */
function louisianaDayKey(now: Date): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/**
 * The end of a Louisiana day ("2026-10-29" -> 2026-10-30 00:00 Central, CST or CDT), as the server ends a porch day
 * (declutter_report_no_show: the Louisiana date + 1). FTU-0832: the device's own midnight put "They didn't show" on a
 * "Today" card on a phone set to another zone (and on CI, in UTC, every evening from 6 PM Central).
 */
function louisianaDayEnd(day: string): Date {
  const next = localDay(day);
  next.setDate(next.getDate() + 1);
  const key = todayKey(next);
  const [y, m, d] = key.split("-").map(Number);
  for (const h of [5, 6]) {
    const at = new Date(Date.UTC(y, m - 1, d, h));
    if (louisianaDayKey(at) === key && louisianaDayKey(new Date(at.getTime() - 1)) !== key) return at;
  }
  return new Date(Date.UTC(y, m - 1, d, 6));
}

const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** Louisiana's today or tomorrow, else null: callers that put the day inside a sentence say it in lower case. */
export function porchDayNear(day: string, now = new Date()): "today" | "tomorrow" | null {
  const today = louisianaDayKey(now);
  if (day === today) return "today";
  const tomorrow = localDay(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return day === todayKey(tomorrow) ? "tomorrow" : null;
}

/**
 * "Today", "Tomorrow", else "Thu, Oct 30". Today and tomorrow are Louisiana's, whatever the device's zone.
 * FTU-0825 (fix queue 12-03 Q3-43): in the member's language ("Hoy", "Mañana", "jue, 30 oct"), never the device's.
 */
export function porchDayWords(day: string, now = new Date()): string {
  const near = porchDayNear(day, now);
  if (near) return capital(t(near === "today" ? "dho.today" : "dho.tomorrow"));
  // The calendar day itself (UTC midnight read back in UTC), so no zone moves it a day.
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** True when the picked day is today or already past (the item, once out, is to be picked up now). */
export function porchDayIsNow(day: string, now = new Date()): boolean {
  // FTU-0832: Louisiana's today, as porchDayWords says it, whatever the device's zone.
  return day <= louisianaDayKey(now);
}

/**
 * DEC-171 (Q4-78 review): true once the Louisiana day of the seller's porch photo has passed. The server refuses the
 * photo then (porch_day_over), and refuses a retake (porch_photo_closed), so the card stops offering either.
 */
export function porchDayPassed(day: string, now = new Date()): boolean {
  return day < louisianaDayKey(now);
}

export function porchPhotoDayOver(booking: { pickup_day?: string | null; slot_start?: string | null }, now = new Date()): boolean {
  const day = porchPhotoDay(booking);
  return !!day && porchDayPassed(day, now);
}

/**
 * Q2626 (audit 1102c R1): the day the server first takes the seller's porch photo (declutter_porch_photo,
 * 20261030164712: COALESCE(pickup_day, the Louisiana date of slot_start)). A porch pickup booked for a TIME has no
 * pickup_day, so the card used to ask for the photo the evening before ("put it out and take one photo" with the
 * primary "Take the porch photo"), and a seller who followed it left the item outside overnight. Null: not booked.
 */
export function porchPhotoDay(booking: { pickup_day?: string | null; slot_start?: string | null }): string | null {
  if (booking.pickup_day) return booking.pickup_day;
  // FTU-0832: the Louisiana date of slot_start, as the server takes it, never the device's zone.
  return booking.slot_start ? louisianaDayKey(new Date(booking.slot_start)) : null;
}

/**
 * When "They didn't show" may open. A booked time: its start (the button adds its own 15 minutes). A porch
 * day: 15 minutes before the day ends, so the button opens when the day is over (the server's rule).
 *
 * Q2627 (audit 1102c R2): the SELLER of a porch pickup waits until the item is no longer out, as the server
 * does (declutter_report_no_show: COALESCE(porch_until, the end of the slot's day)). Before, a porch time
 * opened "They didn't show" and "Report a problem" 15 minutes after the start, while the item was still out
 * ("out until 7:03 AM"), which broke D2-9, and the server then refused the tap (too_early).
 */
export function noShowFrom(booking: Pick<MyBooking, "slot_start" | "pickup_day"> & { porch_until?: string | null; slot_end?: string | null; window_end?: string | null }, porchSeller = false, porchBuyer = false): string | null {
  if (!booking.slot_start) return null;
  // FTUD-72: the porch BUYER's "It wasn't put out" (and Report a problem) waits for the window's end, like the seller's.
  const buyerEnd = porchBuyer ? porchBuyerWindowEnd(booking) : null;
  if (buyerEnd) return new Date(new Date(buyerEnd).getTime() - 15 * 60_000).toISOString();
  if (porchSeller) {
    const until = booking.porch_until ? new Date(booking.porch_until) : louisianaDayEnd(louisianaDayKey(new Date(booking.slot_start)));
    return new Date(until.getTime() - 15 * 60_000).toISOString();
  }
  if (!booking.pickup_day) return booking.slot_start;
  return new Date(louisianaDayEnd(booking.pickup_day).getTime() - 15 * 60_000).toISOString();
}

/**
 * FTUD-67..77 lane (FTUD-72): when the porch BUYER's window ends. "It wasn't put out" opened 15 minutes into a
 * 2-hour porch window, while the seller still had time to put the item out. The buyer's button now waits for the
 * window's end: the end of the pickup day, else the window the buyer picked (DBU-03: window_end, never the booking's own
 * 30 minutes unless the order has no window), or the seller's "out until" when that is later. The server's rule
 * (declutter_report_no_show, 20261228061307). The whole table: docs/specs/declutter-porch-pickup.md.
 */
export function porchBuyerWindowEnd(booking: Pick<MyBooking, "slot_start" | "pickup_day"> & { porch_until?: string | null; slot_end?: string | null; window_end?: string | null }): string | null {
  if (!booking.slot_start) return null;
  if (booking.pickup_day) return louisianaDayEnd(booking.pickup_day).toISOString();
  const end = booking.window_end ?? booking.slot_end ?? null;
  const until = booking.porch_until ?? null;
  return until && (!end || Date.parse(until) > Date.parse(end)) ? until : end;
}

/**
 * True once the booked pickup is over (owner 2026-10-29, D2-9: no "Report a problem" while the order waits for
 * pickup): 15 minutes after a booked time, or the end of a porch day, the moment "They didn't show" opens. The
 * "I got it" sheet's "Something's not right" (the handover itself) still opens the form. No booking yet: false.
 * The porch seller's moment is the end of the porch window (Q2627, noShowFrom).
 */
export function pickupTimeOver(booking: (Pick<MyBooking, "slot_start" | "pickup_day"> & { porch_until?: string | null; slot_end?: string | null; window_end?: string | null }) | null, now = Date.now(), porchSeller = false, porchBuyer = false): boolean {
  const from = booking ? noShowFrom(booking, porchSeller, porchBuyer) : null;
  return !!from && now >= new Date(from).getTime() + 15 * 60_000;
}

type Booking = MyBooking & { buyer_reschedules?: number; seller_reschedules?: number };

export function PorchDayPanel({ orderId, side, booking, fallback, noDays }: {
  orderId: string;
  side: "buyer" | "seller";
  booking: Booking | null;
  /** The time picker: before the server knows days, and for a pickup already booked for a time. */
  fallback: ReactNode;
  /** The buyer's way out when the seller has no pickup days left (the only "Report a problem" before a day is booked, D2-9). */
  noDays?: ReactNode;
}) {
  useLanguage();
  const qc = useQueryClient();
  const booked = booking?.slot_start ? booking.pickup_day ?? null : null;
  const timeBooked = !!booking?.slot_start && !booking.pickup_day;
  const days = useQuery({ queryKey: ["declutter", "porch-days", orderId], queryFn: () => fetchPorchDays(orderId), enabled: !timeBooked });
  const [pick, setPick] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  // Audit 1028 D1-5: once the seller's porch photo is in, it is out; the seller no longer moves the day.
  const out = useQuery({ queryKey: ["declutter", "handover", orderId], queryFn: () => fetchMyHandover(orderId), enabled: side === "seller" && !!booked });
  const putOut = side === "seller" && !!out.data?.set_out_at;
  const book = useMutation({
    mutationFn: (day: string) => bookPorchDay(orderId, day),
    onSuccess: (r) => {
      toast(r.result === "booked" ? t("dpk.booked") : t("dpk.changed"));
      setPick(null);
      setMoving(false);
      for (const key of [["declutter", "porch-days", orderId], ["declutter", "bookings"], ["declutter", "my-cart"], ["declutter", "handover", orderId]]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (timeBooked) return <>{fallback}</>;
  if (days.isError) {
    return <ErrorState variant="inline" title={t("dpk.loadErr")} body={declutterErrorMessage(days.error)} onRetry={() => void days.refetch()} />;
  }
  if (days.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dpk.loading")}</p>;
  // The server does not know porch days yet: the time picker, as before.
  if (days.data === null) return <>{fallback}</>;
  const movedAlready = side === "buyer" ? (booking?.buyer_reschedules ?? 0) >= 1 : (booking?.seller_reschedules ?? 0) >= 1;
  const choosing = (!booked && side === "buyer") || moving;
  // The days on offer: never the one already booked (with only that day left, the card says none are left).
  const otherDays = (days.data ?? []).filter((d) => d !== booked);
  return (
    <div className="space-y-2" data-porch-day={booked ?? ""}>
      {booked ? (
        <p className="text-ds-13">
          {t("dpk.dayLabel")} <span className="font-medium">{porchDayWords(booked)}</span>.{" "}
          {side === "seller" ? (porchPhotoDayOver({ pickup_day: booked }) && !putOut ? null : t("dpk.sellerDay")) : t("dpk.buyerDay")}
        </p>
      ) : null /* A3-49: the seller's waiting line is the card's next-step line, said once. */}
      {booked && !moving && !movedAlready && !putOut && (
        <InlineTextButton className="text-ds-13 font-semibold underline underline-offset-2" data-porch-day-move="" onClick={() => setMoving(true)}>
          {t("dpk.moveOnce")}
        </InlineTextButton>
      )}
      {choosing && (
        <fieldset className="space-y-2">
          <legend className="text-ds-11 font-medium">{booked ? t("dpk.pickAnother") : t("dpk.pickDay")}</legend>
          {otherDays.length === 0 ? (
            <div className="space-y-2">
              {/* Night audit sold states #8: the seller read the buyer's line about "the seller". */}
              <p className="text-ds-13 text-muted-foreground">
                {side === "seller"
                  ? t("dpk.noneSeller")
                  : t("dpk.noneBuyer")}
              </p>
              {side === "buyer" && !booked && noDays}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t("dpk.daysAria")}>
              {otherDays.map((d) => (
                <ToggleChip key={d} pressed={pick === d} onClick={() => setPick(d)}>
                  {porchDayWords(d)}
                </ToggleChip>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {otherDays.length > 0 && <Button type="button" variant="primary" size="sm" className="px-5 text-ds-13 font-semibold"
              disabled={!pick || book.isPending} onClick={() => { if (pick) book.mutate(pick); }}>
              {book.isPending ? t("dpk.saving") : booked ? t("dpk.moveTo") : t("dpk.book")}
            </Button>}
            {moving && <Button type="button" variant="link" size="sm" className="px-0 text-ds-13 font-semibold underline decoration-current underline-offset-2 text-[color:inherit]" onClick={() => { setMoving(false); setPick(null); }}>{t("dpk.keep", { day: porchDayWords(booked ?? "") })}</Button>}
          </div>
          {side === "buyer" && (
            <p className="text-ds-11 text-muted-foreground">
              {t("dpk.dontGo")}
            </p>
          )}
        </fieldset>
      )}
    </div>
  );
}
