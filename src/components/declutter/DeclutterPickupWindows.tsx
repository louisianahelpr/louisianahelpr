/**
 * The seller's pickup times where buyers need them (deep audit #2 + #58, lead 2026-10-28):
 *  - ItemPickupTimes: "Pickup times: Mon–Fri 5–8 PM" on the item page.
 *  - PickupSlotPicker: the buyer's booking picker, day chips then time chips, every one inside the seller's
 *    windows and before the 7-day deadline (src/lib/declutter/pickupSlots.ts, the server's own rule), never a
 *    free date and 12-hour wheel that the server then refuses.
 * Both read through SECURITY DEFINER reads (20261028195840); before those are deployed they return null and the
 * screens keep what they showed before.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useInRouterContext } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchOrderPickupWindows } from "@/lib/declutter/handover";
import { fetchSamePickupSlot, fetchTaskPickupWindows } from "@/lib/helprTasks/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { pickupDays, porchWindowDays, windowsSummary } from "@/lib/declutter/pickupSlots";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { Chip } from "./DeclutterFilterPanel";
import { DateTimeField } from "@/components/DateTimeField";
import { t, useLanguage } from "@/lib/i18n/language";
import { getLang } from "@/lib/i18n/currentLang";
import "@/lib/i18n/enDeclBuy";

/**
 * Day chips, then that day's time chips. `onPick` gets the slot's ISO start (null while none is chosen).
 * `fallback` renders when the reads are not deployed yet (the old free picker).
 * An order (the buyer booking) or an OPEN delivery task (the Helpr accepting it: helpr_task_pickup_windows,
 * 20261028232930, the same chips and the same rule).
 */
export function PickupSlotPicker({ orderId, taskId, value, onPick, fallback, enabled = true, own = false, helpr = false, current = null, noTimes = null, porch = false, actions = null }: {
  orderId?: string;
  taskId?: string;
  value: string | null;
  onPick: (iso: string | null) => void;
  fallback: ReactNode;
  /**
   * Shown under "No pickup times are open" (LEAD-PLACE-TIMES: a porch buyer who cannot book at all can still report
   * it, D2-9's one exception, as the porch-day card's noDays did).
   */
  noTimes?: ReactNode;
  /** Audit 1c D3-8: false once the task is taken, so no read asks for a task that is no longer open (task_not_found). */
  enabled?: boolean;
  /** AUD31-83: the seller moving their own Helpr pickup reads "Your pickup times", not "The seller's". */
  own?: boolean;
  /** DEC-182 reviewer nit: the seller is moving a Helpr's pickup (SellerMoveHelprPickup): "message the Helpr", not the buyer. */
  helpr?: boolean;
  /** AUD31-83: the time booked now, marked among the chips ("now"). */
  current?: string | null;
  /**
   * A3-63 follow-up (lead 11-01: a porch pickup is a 2-hour window): a porch order's chips are 2-hour windows ("3–5 PM",
   * porchWindowDays, as checkout offers them); the chip's ISO is the window's start, which declutter_book_pickup turns
   * into the order's window (20261102005411).
   */
  porch?: boolean;
  /**
   * Deep audit 11-22 #48: the caller's Book button, drawn only where there is something to book (the chips, or the
   * free picker before the reads are deployed). With no open times, a failed read or while loading it is not drawn, so
   * no dead "Book" sits under "No pickup times are open".
   */
  actions?: ReactNode;
}) {
  useLanguage();
  const q = useQuery(taskId
    ? { queryKey: ["helpr-tasks", "task-pickup-windows", taskId], queryFn: () => fetchTaskPickupWindows(taskId), enabled }
    : { queryKey: ["declutter", "order-pickup-windows", orderId], queryFn: () => fetchOrderPickupWindows(orderId ?? "") });
  // Slots are worked out once per read: a long-open card keeps the same chips (the server re-checks on Book).
  // A shop order's slots start no earlier than its ready date at 8 AM (earliestPickupAt, the bound accept checks):
  // a slot AT that instant is bookable, so the floor sits 1 ms before it (the slot builders keep starts > floor).
  const days = useMemo(() => {
    if (!q.data) return [];
    // Only the task read carries it (fetchTaskPickupWindows); the order read has no ready-date bound.
    const earliestIso = (q.data as { earliestPickupAt?: string | null }).earliestPickupAt;
    const earliest = earliestIso ? Date.parse(earliestIso) - 1 : 0;
    return (porch ? porchWindowDays : pickupDays)(q.data.windows, Math.max(Date.now(), earliest), q.data.latestPickupAt ? Date.parse(q.data.latestPickupAt) : null);
  }, [q.data, porch]);
  const [dayPick, setDayPick] = useState<string | null>(null);
  if (q.isError) return <ErrorState variant="inline" title="We couldn't load the seller's pickup times." body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (q.isLoading) return <p className="text-sm text-muted-foreground" role="status">Loading the seller's pickup times…</p>;
  if (q.data === null) return <>{fallback}{actions}</>;
  // DEC-182 (small call S6; reviewer 12-03): the seller moving their own booking with none of their times open before
  // the buyer's deadline gets no free date-and-time box (any hour, no deadline, no OK from the buyer). The line says
  // the deadline and the two ways to a time: add pickup times, or agree one with the buyer in the chat.
  if (days.length === 0 && own && !taskId) {
    const by = q.data?.latestPickupAt ?? null;
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground" data-testid="declutter-no-own-slots">{helpr
          ? (by ? t("dbk.noOwnTimesHelprBy", { by: formatDeadline(by) }) : t("dbk.noOwnTimesHelpr"))
          : (by ? t("dbk.noOwnTimesBy", { by: formatDeadline(by) }) : t("dbk.noOwnTimes"))}</p>
        <Link to="/declutter/settings" className="inline-block text-sm font-semibold text-foreground underline underline-offset-2" data-add-pickup-times="">{t("dbk.addPickupTimes")}</Link>
        {actions}
      </div>
    );
  }
  if (days.length === 0) {
    return <div className="space-y-2"><p className="text-sm text-muted-foreground" data-testid="declutter-no-pickup-slots">{taskId
      ? "Can't be booked: none of the seller's pickup times are left before the deadline."
      // DEC-158 / FTU-1144 (12-03): "Message the seller to agree a time" was a dead end (declutter_book_pickup takes no
      // time outside the windows), so a buyer with a report form below (every pickup kind passes noTimes) is told to use it.
      : noTimes ? t("dbuy.time.noneOpen")
      : "No pickup times are open before the pickup deadline. Message the seller to agree a time."}</p>{noTimes}</div>;
  }
  const chosenDay = days.find((d) => d.ymd === dayPick) ?? days.find((d) => d.slots.some((s) => s.iso === value)) ?? days[0];
  return (
    <div className="space-y-2" data-testid="declutter-slot-picker">
      <p className="text-xs text-muted-foreground">{own ? "Your pickup times" : "The seller's pickup times"}: {windowsSummary(q.data?.windows ?? [])}
        {/* DEC-182: the seller sees the buyer's 7-day deadline their move must beat. */}
        {own && !taskId && q.data?.latestPickupAt ? ` · ${t("dbk.before", { by: formatDeadline(q.data.latestPickupAt) })}` : null}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Pickup day">
        {days.map((d) => (
          <Chip key={d.ymd} on={d.ymd === chosenDay.ymd} onClick={() => { setDayPick(d.ymd); onPick(null); }}>{d.label}</Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={`Pickup time on ${chosenDay.label}`}>
        {chosenDay.slots.map((s) => (
          <Chip key={s.iso} on={s.iso === value} onClick={() => onPick(s.iso)}>{s.label}{current && Date.parse(s.iso) === Date.parse(current) ? " (now)" : ""}</Chip>
        ))}
      </div>
      {actions}
    </div>
  );
}

/**
 * DEC-158 / FTU-1144 (fix queue 12-03 Q1-06 review): the SELLER of a paid pickup (door, meetup or porch) the buyer has
 * not booked, when the seller's own times leave nothing to book before the pickup deadline. The buyer can only book
 * inside those times (declutter_book_pickup), so the seller is told now, with a way to add a time, instead of first
 * hearing of it in the day-7 cancel notice. The same read and the same slot rule as the buyer's PickupSlotPicker, so
 * the line shows exactly when the buyer sees "None of the seller's pickup times are open". Says nothing while loading,
 * on a failed read, before the read is deployed, or when any time is open.
 */
export function SellerNoOpenTimes({ orderId, porch = false }: { orderId: string; porch?: boolean }) {
  useLanguage();
  const inRouter = useInRouterContext();
  const q = useQuery({ queryKey: ["declutter", "order-pickup-windows", orderId], queryFn: () => fetchOrderPickupWindows(orderId) });
  const latest = q.data?.latestPickupAt ?? null;
  const none = useMemo(() => {
    if (!q.data || !latest) return false;
    const slotDays = porch ? porchWindowDays : pickupDays;
    return slotDays(q.data.windows, Date.now(), Date.parse(latest)).length === 0;
  }, [q.data, latest, porch]);
  if (!none || !latest) return null;
  return (
    <p className="text-sm" data-testid="declutter-seller-no-open-times">
      {t("dbk.sellerNoTimes", { by: orderWhen(latest) })}{" "}
      {inRouter && <Link to="/declutter/settings" className="link-standard underline font-semibold" data-add-pickup-time="">{t("dbk.addPickupTime")}</Link>}
    </p>
  );
}

/** `<input type="datetime-local">` value -> ISO (the device's own time zone). */
function localInputToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * The Helpr's "Accept delivery" time (lead 2026-10-28): the buyer's day + time chips over the seller's windows for
 * this OPEN delivery (helpr_task_pickup_windows, 20261028232930), so every time offered is one helpr_task_accept
 * takes. Before that read is deployed, the old free field. `onPick` gets the ISO start (null while none is chosen).
 */
/** `actions` (FTU-1272): the caller's Accept, drawn only where a time can be picked (PickupSlotPicker's `actions`). */
export function TaskPickupTime({ taskId, by, value, onPick, enabled = true, actions = null }: { taskId: string; by: string; value: string | null; onPick: (iso: string | null) => void; enabled?: boolean; actions?: ReactNode }) {
  const [free, setFree] = useState("");
  const id = `helpr-slot-${taskId}`;
  // Audit 1c D3-2: already going to this seller? Offer that time first, so it is one visit. A failed read only hides the offer.
  const same = useQuery({ queryKey: ["helpr-tasks", "same-pickup-slot", taskId], queryFn: () => fetchSamePickupSlot(taskId), enabled });
  return (
    <div className="space-y-2">
      {same.data && (
        <div className="space-y-1" data-testid="helpr-same-pickup-slot">
          <p className="text-ds-13 font-semibold">You're already picking up from this seller</p>
          <Chip on={value === same.data} onClick={() => onPick(same.data)}>
            Same time: {new Date(same.data).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          </Chip>
        </div>
      )}
      <PickupSlotPicker taskId={taskId} value={value} onPick={onPick} enabled={enabled} actions={actions} fallback={<>
        <label htmlFor={id} className="block text-ds-13 font-semibold">Pickup time (inside the seller's pickup times, by {by})</label>
        <DateTimeField id={id} label="Pickup time" value={free} onChange={(v) => { setFree(v); onPick(localInputToIso(v)); }} />
      </>} />
    </div>
  );
}

/** DEC-182: "Tue, Dec 8, 3:00 PM", the buyer's pickup deadline on the seller's move, in the member's language
 *  ("mar, 8 dic, 3:00 p. m."), the same en-US / es-US pick as pickupSlots.ts. */
export function formatDeadline(iso: string): string {
  return new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
