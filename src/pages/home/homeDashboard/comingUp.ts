import type { Job, AppliedApp } from "@/components/job-card/activityConstants";
import { postedActivityBucket, appliedActivityBucket } from "@/components/job-card/activityFilters";
import { jobStartDateTime, parseLocalDate } from "@/lib/dateUtils";
import { jobStartTimeLabel } from "@/lib/jobDate";
import type { CartLine } from "@/lib/declutter/api";
import type { MyBooking } from "@/lib/declutter/handover";
import type { ShopOrder } from "@/lib/shops/orders";
import { jobOnContinueDay, type ContinueDay } from "@/lib/continueDayWords";
import "@/lib/i18n/enHome";
import { getLang, t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/** Day and time words in the member's language (F260q). */
const locale = () => (getLang() === "es" ? "es-US" : "en-US");

/** Which side of which section a Coming up row is on (spec v2 §5.4: the role caption). */
export type ComingUpRole = "posted" | "working" | "buying" | "selling" | "ordered" | "shop";

/** Board 7 / spec v2 §5.4: each row says which side you are on, in plain words. */
export const COMING_UP_ROLE: Record<ComingUpRole, string> = {
  posted: "You hired",
  working: "You're working",
  buying: "You're buying",
  selling: "You're selling",
  ordered: "You ordered",
  shop: "Your shop",
};

export interface ComingUpItem {
  id: string;
  section: "jobs" | "declutter" | "shops";
  role: ComingUpRole;
  title: string;
  /** When it happens (ms), the sort key. A date-only row (a shop order's ready day) sits at that day's start. */
  at: number;
  /** Boards 7 and 11: "Today", "Tomorrow", else "Sat, Dec 5" (V-080: never a bare weekday). */
  day: string;
  /** "2:00 PM", or null when the row has a day but no time. */
  time: string | null;
  /** The exact item (spec v2 §4.3: every Coming up row opens it in one tap). */
  to: string;
  /** A Declutter sale the seller sets out on the porch (V-086: its Needs you line says "set it out", not "hand it over"). */
  porch?: boolean;
}

interface ComingUpInputs {
  postedJobs: readonly Job[];
  appliedApps: readonly AppliedApp[];
  /** Declutter cart lines (declutter_my_cart): both sides, paid lines carry their order. */
  cart: readonly CartLine[];
  /** declutter_bookings for those orders: the 30-minute pickup slot, once booked. */
  bookings: readonly MyBooking[];
  /** Shops orders I placed (fetchMyOrders). */
  myOrders: readonly ShopOrder[];
  /** Orders to my shop (fetchShopOrders). */
  shopOrders: readonly ShopOrder[];
  /** The active continue days of my jobs under way, by job id (useContinueDays): a SET day is the job's next visit. */
  continueDays?: Readonly<Record<string, ContinueDay>>;
}

const timeOf = (d: Date) => d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

/**
 * The day words boards 7 and 11 use: "Today", "Tomorrow", the weekday ("Sat")
 * for the rest of this week, then the date ("Sun, Nov 1"). Short, so the
 * phone row's "<your side> · <day> <time>" fits 375 without cutting the time.
 */
export function comingUpDay(day: Date, now: number): string {
  const days = Math.round((startOfDay(day.getTime()) - startOfDay(now)) / 86_400_000);
  if (days === 0) return t("home.day.today");
  if (days === 1) return t("home.day.tomorrow");
  // V-080 (fix queue 12-03): a bare "Sat" did not say which Saturday; past tomorrow the row always carries the date.
  return day.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" });
}

/** "Oak rocking chair", or "Oak rocking chair + 2 more" for a several-item order. */
function itemsTitle(titles: readonly string[]): string {
  const first = titles[0] ?? t("home.yourItem");
  return titles.length > 1 ? t("home.more", { first, n: titles.length - 1 }) : first;
}

function jobRow(job: Job, role: "posted" | "working", id: string, now: number): ComingUpItem | null {
  if (!job.date_needed) return null;
  // The job's own day and start time (its zone, as every job clock reads it); no time = the day's start.
  const at = jobStartDateTime(job.date_needed, job.start_time ?? null);
  if (!at) return null;
  // The shared rule (jobStartTimeClass, TRAIN24): a malformed or "flexible" column value never prints raw.
  const time = jobStartTimeLabel(job.start_time, job.is_flexible_schedule);
  return { id, section: "jobs", role, title: job.title, at: at.getTime(), day: comingUpDay(parseLocalDate(job.date_needed), now), time, to: `/jobs/${job.id}` };
}

/**
 * SHO-483: what happens on a Shops order's day, by how it is handed over. An appointment is one for both sides. A Helpr
 * delivery nobody took (helpr_unfilled_at) is a pickup again, as on the order card.
 */
function shopVerb(o: ShopOrder, side: "ordered" | "shop"): MsgKey {
  if ((o.shop_order_lines ?? []).some((l) => l.kind === "service" || !!l.at_buyer)) return "home.cu.appointment";
  const helprDelivers = o.fulfillment === "helpr_delivers" && !o.helpr_unfilled_at;
  if (side === "ordered") return o.fulfillment === "shop_delivers" || helprDelivers ? "home.cu.delivery" : "home.cu.pickUp";
  if (o.fulfillment === "shop_delivers") return "home.cu.deliver";
  return helprDelivers ? "home.cu.readyForHelpr" : "home.cu.getReady";
}

/**
 * COMING UP (spec v2 §5.4, board 7): ONE agenda from every section and both
 * sides, sorted by when. Only things with a REAL date (spec §1.5): a job's
 * day, a booked Declutter pickup slot, a Shops order's ready day. Nothing is
 * guessed: a paid Declutter sale with no booked slot, a Helpr delivery (its
 * own task holds the time) and a shop order not yet accepted are left out.
 * Rows from before today are left out too (the agenda looks forward).
 */
export function deriveComingUp(i: ComingUpInputs, now: number = Date.now()): ComingUpItem[] {
  const rows: ComingUpItem[] = [];
  // Continue another day (Auditor 11, 11-01): a job under way with a SET day comes back on that day, so it is on
  // the agenda at the new day and time (it was missing, and Home said "Nothing else booked").
  const setDay = (jobId: string) => (i.continueDays?.[jobId]?.status === "set" ? i.continueDays[jobId] : null);
  for (const job of i.postedJobs) {
    const day = job.status === "in_progress" ? setDay(job.id) : null;
    if (!day && postedActivityBucket(job, 0) !== "scheduled") continue;
    const r = jobRow(jobOnContinueDay(job, day), "posted", `p-${job.id}`, now);
    if (r) rows.push(r);
  }
  for (const a of i.appliedApps) {
    if (!a.job) continue;
    const day = a.job.status === "in_progress" && a.job.helper_id === a.helper_id ? setDay(a.job.id) : null;
    if (!day && appliedActivityBucket(a) !== "scheduled") continue;
    const r = jobRow(jobOnContinueDay(a.job, day), "working", `a-${a.id}`, now);
    if (r) rows.push(r);
  }

  // Declutter: a paid order still in its handover, with its pickup slot booked.
  const orders = new Map<string, CartLine[]>();
  for (const l of i.cart) {
    if (l.status !== "paid" || !l.order_id || l.order_status === "handed_over" || l.handover === "delivery") continue;
    orders.set(l.order_id, [...(orders.get(l.order_id) ?? []), l]);
  }
  for (const [orderId, lines] of orders) {
    const slot = i.bookings.find((b) => b.order_id === orderId)?.slot_start;
    const at = slot ? new Date(slot) : null;
    if (!at || Number.isNaN(at.getTime())) continue;
    const buyer = lines[0].my_side === "buyer";
    const what = itemsTitle(lines.map((l) => l.item_title));
    const verb = buyer ? "home.cu.pickUp" : lines[0].handover === "porch" ? "home.cu.putOut" : "home.cu.handOver";
    rows.push({
      id: `d-${orderId}`,
      section: "declutter",
      role: buyer ? "buying" : "selling",
      title: t(verb, { what }),
      at: at.getTime(),
      day: comingUpDay(at, now),
      time: timeOf(at),
      // FTU-0097 (fix queue 12-03): one tap opens the order itself (BUY-30's &order= deep link), not the list.
      to: `/declutter?tab=${buyer ? "buying" : "selling"}&order=${encodeURIComponent(orderId)}`,
      ...(!buyer && lines[0].handover === "porch" ? { porch: true } : {}),
    });
  }

  // Shops: an ACCEPTED order on its ready day (a date, no time), from either side.
  const shopRow = (o: ShopOrder, side: "ordered" | "shop"): ComingUpItem | null => {
    if (o.status !== "accepted" || !/^\d{4}-\d{2}-\d{2}$/.test(o.ready_date ?? "")) return null;
    // SHO-483: a download is ready the moment it is bought, so nothing is coming up.
    if (o.is_digital) return null;
    const what = itemsTitle((o.shop_order_lines ?? []).map((l) => l.title));
    return {
      id: `${side === "ordered" ? "o" : "s"}-${o.id}`,
      section: "shops",
      role: side,
      title: t(shopVerb(o, side), { what }),
      at: new Date(`${o.ready_date}T00:00:00`).getTime(),
      day: comingUpDay(parseLocalDate(o.ready_date), now),
      time: null,
      to: side === "ordered" ? "/shops/orders" : "/shops/dashboard",
    };
  };
  for (const o of i.myOrders) { const r = shopRow(o, "ordered"); if (r) rows.push(r); }
  for (const o of i.shopOrders) { const r = shopRow(o, "shop"); if (r) rows.push(r); }

  const from = startOfDay(now);
  return rows.filter((r) => r.at >= from).sort((x, y) => x.at - y.at);
}

/**
 * V-080 (fix queue 12-03): a Coming up row already listed under Needs you is not repeated. A to-do and its Coming up
 * row share an id for the same job or shop order (`p-<job>`, `a-<application>`, `s-<order>`), and the waiting card
 * names its job, whose Coming up row opens `/jobs/<job>`. Returns the rows left and how many were left out.
 */
export function notInNeedsYou(
  rows: readonly ComingUpItem[],
  todoIds: readonly string[],
  waitingJobId: string | null,
): { rows: ComingUpItem[]; inNeedsYou: number } {
  // V-086 (fix queue Q3-05): a paid Declutter order's to-do is `dh-<order>` and its booked pickup row `d-<order>`, so the
  // same pickup showed in both lists.
  const ids = new Set(todoIds.flatMap((id) => (id.startsWith("dh-") ? [id, `d-${id.slice(3)}`] : [id])));
  const waitingTo = waitingJobId ? `/jobs/${waitingJobId}` : null;
  const kept = rows.filter((r) => !ids.has(r.id) && !(waitingTo && r.section === "jobs" && r.to === waitingTo));
  return { rows: kept, inNeedsYou: rows.length - kept.length };
}

/**
 * V-086 (fix queue Q3-05 review): notInNeedsYou leaves a booked pickup's Coming up row (`d-<order>`) out, because its
 * to-do (`dh-<order>`) is in Needs you. That row was the only place Home showed the booked day and time, so the to-do
 * now carries them ("You paid · pick it up Sat, Dec 5 at 9:00 AM") and opens the order itself, as the row did. A to-do
 * with no booked slot keeps its own words.
 */
export function withPickupTimes<T extends { id: string; meta: string; to: string }>(todos: readonly T[], rows: readonly ComingUpItem[]): T[] {
  const slots = new Map(rows.filter((r) => r.section === "declutter" && r.id.startsWith("d-") && r.time).map((r) => [r.id.slice(2), r]));
  const soon = new Set([t("home.day.today"), t("home.day.tomorrow")]);
  return todos.map((td) => {
    const r = td.id.startsWith("dh-") ? slots.get(td.id.slice(3)) : undefined;
    if (!r?.time) return td;
    // "pick it up today at 9:00 AM": a mid-sentence Today / Tomorrow is lower case; a date keeps its capitals.
    const day = soon.has(r.day) ? r.day.toLocaleLowerCase(locale()) : r.day;
    const key = r.role === "buying" ? "home.cu.paidAt" : r.porch ? "home.cu.soldPorchAt" : "home.cu.soldAt";
    return { ...td, meta: t(key, { day, time: r.time }), to: r.to };
  });
}
