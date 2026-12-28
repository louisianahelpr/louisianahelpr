import type { BuyerState, CartLine, FreeAskToPick, MyOffer } from "@/lib/declutter/api";
import { openCheckouts, sellerMove } from "@/lib/declutter/tabs";
import { checkoutLinkFor } from "@/lib/declutter/buyNowHold";
import { isDeclutterBuyingTodo } from "@/lib/declutter/buyingTodo";
import type { MyRefundTodo } from "@/lib/declutter/refundRequests";

/** An open problem on one of the member's orders, and whether its next move is the buyer's (their side still missing). */
export interface TodoProblem {
  order_id: string;
  reporter_side: string;
  /** The buyer has not added their side yet (declutter_order_problem's other_side_note is empty). Unknown = false. */
  awaits_buyer: boolean;
}

/**
 * DEC-465: what waits on the member as a SELLER beyond offers, refunds and free asks (my_badge_reads 'seller_asks'):
 * a buyer's question, an open trade offer, a bundle ask, or a buyer's problem report still missing the seller's side.
 */
export interface SellerAsk {
  kind: "question" | "trade" | "bundle" | "report";
  id: string;
  item_id: string | null;
  order_id: string | null;
  title: string | null;
  /** Items in a bundle ask (or on the reported order). */
  n: number;
  /** The answer-by time (trades, bundle asks); null when there is none. */
  due: string | null;
}
import { formatCents } from "@/lib/shops/formatCents";
import { buyNowTotalCents, checkoutAmounts } from "@/lib/declutter/money";
import type { TodoItem } from "@/pages/home/homeDashboard/needsYouTodos";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/*
 * The Declutter half of the Home To-do list, on its own so the Declutter pages can read the same rows (owner 11-11,
 * F363: every Declutter badge and the Buying "Needs you" group are the Home To-do rows) without pulling the Jobs
 * tracker, status lines and job-card filters that needsYouTodos.ts imports onto the /declutter critical path
 * (Q178 budget, lead 2026-11-11). TodoItem is a type-only import, erased at build.
 */

/*
 * Design audit area 02 #4 (11-18): these rows were English on a Spanish Home ("Pick up ...", "Buying · paid, waiting
 * for the pickup", "Open order"). Each line is its English here and its Spanish by key (dt.*, esDeclTodos.ts) through
 * wordInLang, so the /declutter path carries no English dictionary for them (Q178 budget).
 */
const side = (seller: boolean) => (seller ? w("dt.selling", "Selling") : w("dt.buying", "Buying"));
/** "by Mon 2:00 PM" (SHO-228: Home's shop to-do reads the same words for its 24-hour answer deadline). */
export const by = (ms: number) => w("dt.by", `by ${byWhen(ms)}`, { when: byWhen(ms) });

/** "$30" for whole dollars (garage-sale prices), "$7.50" otherwise. */
const dollars = (cents: number) => (cents % 100 === 0 ? `$${cents / 100}` : formatCents(cents));

/**
 * DEC-083 (owner 11-27, "One price, fee included"): an offer amount as the BUYER sees it, the one-item checkout total
 * with the buyer fee in it ("$32.20" for a $30.00 offer), the same figure the Buying card shows (DeclutterOffersSection
 * shownFor, oneItemTotalDollars). The seller's rows keep the item price.
 */
const buyerDollars = (cents: number) => formatCents(buyNowTotalCents(cents));

/** "Mon 2:00 PM" in Louisiana time: the Declutter to-do's "by" (the offer's respond_by, the cart's checkout_by). */
function byWhen(ms: number): string {
  const d = new Date(ms);
  const loc = getLang() === "es" ? "es-US" : "en-US";
  const day = d.toLocaleDateString(loc, { timeZone: "America/Chicago", weekday: "short" });
  const time = d.toLocaleTimeString(loc, { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  return `${day} ${time}`;
}

/** "I got it" opens an hour before the booked time, as on the order card (OrderSteps gotItOpen). */
const GOT_IT_OPENS_MS = 60 * 60_000;

/**
 * FTU-1150: the one thing a paid order waits on its buyer for, or null while it waits on the seller, the carrier or the
 * clock. The order card's own rule (OrderSteps orderWaitsOnYou), read from the cart's facts, so Home and the badges
 * never list an order the card says is waiting. Only a booked order gets here (an unbooked one is dt.bookTime).
 */
function buyerMove(l: CartLine, s: BuyerState, now: number): Pick<TodoItem, "title" | "action"> | null {
  const v = { item: l.item_title };
  const gotIt = { title: w("dt.gotIt", `Tap "I got it" for ${l.item_title}`, v), action: w("dt.gotItAction", "I got it") };
  if (s.no_show_reported_at) return null;
  if (s.buyer_no_show_answer_by && Date.parse(s.buyer_no_show_answer_by) > now) {
    return { title: w("dt.missedSay", `The seller says you missed the pickup for ${l.item_title}`, v), action: w("dt.answer", "Answer") };
  }
  if (s.confirmed_at) return null;
  switch (l.handover) {
    case "porch":
      return s.set_out_at && !s.picked_up_at ? { title: w("dt.pickUpPorch", `Pick up ${l.item_title} from the porch`, v), action: w("dt.openOrder", "Open order") }
        // DBU-02: the window ended with no porch photo; the order card offers "It wasn't put out" (and "I have it").
        : s.late_from && !s.picked_up_at && now >= Date.parse(s.late_from)
          ? { title: w("dt.wasPutOut", `Was ${l.item_title} put out for you?`, v), action: w("dt.openOrder", "Open order") } : null;
    case "seller_delivery":
      if (s.delivered_at) return gotIt;
      if (s.needs_time) return { title: w("dt.pickDelivery", `Pick a delivery time for ${l.item_title}`, v), action: w("dt.pickDeliveryAction", "Pick a time") };
      if (s.move_asked) return { title: w("dt.moveAsked", `The seller asked for a new delivery time for ${l.item_title}`, v), action: w("dt.answer", "Answer") };
      return s.late_from && now >= Date.parse(s.late_from)
        ? { title: w("dt.didArrive", `Did ${l.item_title} arrive?`, v), action: w("dt.openOrder", "Open order") } : null;
    case "ship":
      return null;
    default: {
      const slot = l.pickup_at ? Date.parse(l.pickup_at) : NaN;
      return s.seller_confirmed_at || (Number.isFinite(slot) && now >= slot - GOT_IT_OPENS_MS) ? gotIt : null;
    }
  }
}

/**
 * A3-81 (audit 11-01, High): what needs the member on Declutter, from the SAME rules as the Buying / Selling badges
 * (src/lib/declutter/tabs.ts declutterTodo): an offer waiting on their answer (either side), a cart checkout still
 * inside its time (one per seller: one checkout per seller), and a paid pickup order still in its handover. Each
 * carries its deadline when it has one. A Helpr-delivered order is left out (the Helpr does the handover).
 */
export function declutterTodos(
  cart: readonly CartLine[],
  offers: readonly MyOffer[],
  now: number,
  refunds: readonly MyRefundTodo[] = [],
  freeAsks: readonly FreeAskToPick[] = [],
  problems: readonly TodoProblem[] = [],
  sellerAsks: readonly SellerAsk[] = [],
): { item: TodoItem; due: number | null; waiting: boolean }[] {
  const out: { item: TodoItem; due: number | null; waiting: boolean }[] = [];
  // F363 side effect (owner 11-11): each ORDER is one to-do, even with two moves on it (a refund offer to answer AND
  // its handover). The dated refund row wins; the order's handover row is dropped. Home, the badges and the Buying
  // "Needs you" chip all count these rows, so all three count the order once.
  const ordersWithRow = new Set<string>();
  // F363 side effect (b) (owner 11-11): an open problem the SELLER reported on the member's purchase, with the buyer's
  // side still missing, is the buyer's to answer, so the order is under Needs you (it used to fall to Waiting). It is
  // that order's one row: it comes first, ahead of a refund offer or the handover on the same order. A purchase that
  // ended (cancelled, refunded) has none; once the buyer has added their side it is back on the seller / the team.
  const buyerOrders = new Map<string, CartLine>();
  for (const l of cart) {
    if (l.my_side !== "buyer" || !l.order_id || (l.order_status !== "paid" && l.order_status !== "handed_over")) continue;
    if (!buyerOrders.has(l.order_id)) buyerOrders.set(l.order_id, l);
  }
  for (const p of problems) {
    const l = buyerOrders.get(p.order_id);
    if (!l || p.reporter_side !== "seller" || !p.awaits_buyer || ordersWithRow.has(p.order_id)) continue;
    ordersWithRow.add(p.order_id);
    out.push({
      due: null,
      waiting: true,
      item: {
        id: `dp-${p.order_id}`,
        section: "declutter",
        title: w("dt.problemTitle", `Add your side: the seller reported a problem with ${l.item_title}`, { item: l.item_title }),
        meta: w("dt.problemMeta", "Buying · the seller reported a problem"),
        to: `/declutter?tab=buying&order=${p.order_id}`,
        action: w("dt.addSide", "Add your side"),
      },
    });
  }
  // A3-81 (a), first: a refund request waiting on the member. The seller answers within 24 hours (answer_by), or it
  // goes to Louisiana Helpr; a buyer answers the seller's part offer by offer_answer_by.
  for (const r of refunds) {
    const due = Date.parse(r.due_at);
    if (!Number.isFinite(due) || due < now) continue;
    const seller = r.my_side === "seller";
    if (ordersWithRow.has(r.order_id)) continue;
    const what = r.title ? (r.item_count > 1 ? w("dt.more", `${r.title} + ${r.item_count - 1} more`, { title: r.title, n: r.item_count - 1 }) : r.title) : w("dt.yourOrder", "your order");
    ordersWithRow.add(r.order_id);
    // DEC-243: a return waiting on this side (the seller confirms or collects; the buyer drops off or sends the address).
    const returning = r.status === "returning";
    out.push({
      due,
      waiting: true,
      item: {
        id: `dr-${r.request_id}`,
        section: "declutter",
        title: returning
          ? (seller ? w("dt.returnSeller", "Get the item back and confirm it") : w("dt.returnBuyer", "Finish your part of the return"))
          : seller ? w("dt.refundReq", "Answer a refund request") : w("dt.refundOffer", "Answer the seller's refund offer"),
        meta: `${side(seller)} · ${what} · ${by(due)}`,
        // DEC-466: straight to the order (useLinkedOrder opens and focuses it), not the whole tab.
        to: `/declutter?tab=${seller ? "selling" : "buying"}&order=${r.order_id}`,
        action: returning ? w("dt.openReturn", "Open return") : seller ? w("dt.answerReq", "Answer request") : w("dt.answerOffer", "Answer offer"),
      },
    });
  }
  for (const o of offers) {
    if (o.status !== "open" || o.awaiting !== o.my_side) continue;
    const due = Date.parse(o.respond_by);
    const live = Number.isFinite(due) && due >= now ? due : null;
    if (Number.isFinite(due) && due < now) continue;
    const seller = o.my_side === "seller";
    out.push({
      due: live,
      waiting: true,
      item: {
        id: `do-${o.offer_id}`,
        section: "declutter",
        // The amount is in the task itself, so no money line repeats it (Home prints money as "order total").
        title: seller
          ? w("dt.offer", `Answer a ${dollars(o.amount_cents)} offer`, { amount: dollars(o.amount_cents) })
          : o.counter_count === 0 && o.from_wanted !== true
            ? // DEC-095: the seller's offer to savers (isSaverOffer, sellerTools.ts): the saver made no offer to counter.
              w("dt.saverOffer", `Answer the seller's ${buyerDollars(o.amount_cents)} offer`, { amount: buyerDollars(o.amount_cents) })
            : w("dt.counter", `Answer the seller's ${buyerDollars(o.amount_cents)} counteroffer`, { amount: buyerDollars(o.amount_cents) }),
        meta: `${side(seller)} · ${o.item_title}${live ? ` · ${by(live)}` : ""}`,
        // DEC-466: straight to the offer (useLinkedOffer opens and focuses it).
        to: `/declutter?tab=${seller ? "selling" : "buying"}&offer=${o.offer_id}`,
        action: w("dt.answerOffer", "Answer offer"),
      },
    });
  }
  // F363: the same one-per-seller rule the Buying badge counts (tabs.ts openCheckouts), so the two numbers agree.
  for (const [k, lines] of openCheckouts(cart, now)) {
    const due = Math.min(...lines.map((l) => Date.parse(l.checkout_by)));
    // DEC-455: Home prints money as "{amount} order total", so it is what Pay charges: the item plus the buyer fee
    // (checkoutAmounts, the rule declutter_start_checkout freezes). With 2+ priced lines the seller's bundle discount
    // (a server preview) can lower it, and an all-free or trade checkout charges nothing, so those rows show no amount.
    const priced = lines.filter((l) => l.price_cents > 0).map((l) => l.price_cents);
    // DEC-474: a free claim or a trade charges nothing, so its step is choosing the pickup, never "Check out".
    if (priced.length === 0) {
      const item = lines[0].item_title;
      const trade = lines.every((l) => l.source === "swap");
      out.push({
        due,
        waiting: true,
        item: {
          id: `dc-${k}`,
          section: "declutter",
          title: trade
            ? w("dt.freePickTrade", `Choose a pickup for your trade: ${item}`, { item })
            : lines.length === 1
              ? w("dt.freePickOne", `Choose a pickup for ${item}`, { item })
              : w("dt.freePickN", `Choose a pickup for ${lines.length} items`, { n: lines.length }),
          meta: w("dt.freeMeta", `Buying · free · ${by(due)}`, { by: by(due) }),
          // FTUD-359: straight to this checkout (CartHold scrolls to ?checkout=<seller>), not the top of Buying.
          to: checkoutLinkFor(lines[0].seller_id),
          action: w("dt.freePick", "Choose pickup"),
        },
      });
      continue;
    }
    out.push({
      due,
      waiting: true,
      item: {
        id: `dc-${k}`,
        section: "declutter",
        title: lines.length === 1
          ? w("dt.checkoutOne", `Check out ${lines[0].item_title}`, { item: lines[0].item_title })
          : w("dt.checkoutN", `Check out ${lines.length} items`, { n: lines.length }),
        meta: `${side(false)} · ${by(due)}`,
        // FTUD-359: straight to this checkout (CartHold scrolls to ?checkout=<seller>), not the top of Buying.
        to: checkoutLinkFor(lines[0].seller_id),
        action: w("dt.checkout", "Check out"),
        money: priced.length === 1 ? formatCents(checkoutAmounts(priced).totalCents) : undefined,
      },
    });
  }
  const orders = new Map<string, CartLine>();
  for (const l of cart) {
    if (l.status !== "paid" || !l.order_id || l.order_status !== "paid" || l.handover === "delivery") continue;
    if (!orders.has(l.order_id)) orders.set(l.order_id, l);
  }
  for (const [id, l] of orders) {
    if (ordersWithRow.has(id)) continue;
    const seller = l.my_side === "seller";
    // DEC-475: a paid pickup with no time booked yet. The buyer's move is choosing the time (by book_by); the seller can
    // do nothing until then, so it is not their to-do (their sale card still shows it). Unknown (null or an older
    // server) keeps the rows below.
    if (l.pickup_booked === false) {
      if (seller) continue;
      const bookBy = l.book_by ? Date.parse(l.book_by) : NaN;
      const bookDue = Number.isFinite(bookBy) && bookBy >= now ? bookBy : null;
      out.push({
        due: bookDue,
        waiting: true,
        item: {
          id: `dh-${id}`,
          section: "declutter",
          title: w("dt.bookTime", `Choose a pickup time for ${l.item_title}`, { item: l.item_title }),
          meta: bookDue !== null ? w("dt.paidBy", `Buying · paid · ${by(bookDue)}`, { by: by(bookDue) }) : w("dt.paid", "Buying · paid"),
          to: `/declutter?tab=buying&order=${id}`,
          action: w("dt.bookTimeAction", "Choose time"),
        },
      });
      continue;
    }
    // FTU-1150: the buyer's row is there only while the order waits on them. An older server (no facts) keeps the old row.
    if (!seller && l.buyer_state) {
      const move = buyerMove(l, l.buyer_state, now);
      if (move) {
        out.push({ due: null, waiting: true, item: {
          id: `dh-${id}`, section: "declutter", title: move.title, meta: w("dt.paid", "Buying · paid"),
          to: `/declutter?tab=buying&order=${id}`, action: move.action,
        } });
      }
      continue;
    }
    // SELL-01: the seller's row is there only while the sale waits on them (the order card's rule), and a buyer's "they
    // didn't show" asks for an answer, never "Hand over".
    const move = seller ? sellerMove(l) : null;
    if (seller && !move) continue;
    if (move === "answer") {
      const answerBy = l.seller_state?.no_show_answer_by ? Date.parse(l.seller_state.no_show_answer_by) : NaN;
      const due = Number.isFinite(answerBy) && answerBy >= now ? answerBy : null;
      out.push({ due, waiting: true, item: {
        id: `dh-${id}`, section: "declutter",
        title: w("dt.noShowSay", `The buyer says you didn't show for ${l.item_title}`, { item: l.item_title }),
        meta: due !== null ? `${side(true)} · ${by(due)}` : side(true),
        to: `/declutter?tab=selling&order=${id}`, action: w("dt.answer", "Answer"),
      } });
      continue;
    }
    // DEC-475: a booked pickup names its time as the "by".
    const slot = l.pickup_booked === true && l.pickup_at ? Date.parse(l.pickup_at) : NaN;
    const slotDue = Number.isFinite(slot) && slot >= now ? slot : null;
    out.push({
      due: slotDue,
      waiting: true,
      item: {
        id: `dh-${id}`,
        section: "declutter",
        title: seller ? w("dt.handOver", `Hand over ${l.item_title}`, { item: l.item_title }) : w("dt.pickUp", `Pick up ${l.item_title}`, { item: l.item_title }),
        meta: slotDue !== null
          ? `${side(seller)} · ${by(slotDue)}`
          : seller ? w("dt.handOverMeta", "Selling · sold, waiting for the handover") : w("dt.pickUpMeta", "You paid · open the order for the pickup time and place"),
        // DEC-466: straight to the order.
        to: `/declutter?tab=${seller ? "selling" : "buying"}&order=${id}`,
        action: seller ? w("dt.openSale", "Open sale") : w("dt.openOrder", "Open order"),
      },
    });
  }
  // A3-81 (b): the free giver picks who gets the item (no deadline: the server sets none).
  for (const f of freeAsks) {
    if (f.asked < 1) continue;
    out.push({
      due: null,
      waiting: true,
      item: {
        id: `df-${f.item_id}`,
        section: "declutter",
        title: w("dt.pickWho", `Pick who gets ${f.title}`, { item: f.title }),
        meta: w("dt.freeAsked", `Free · ${f.asked} asked`, { n: f.asked }),
        to: `/declutter/item/${f.item_id}`,
        action: w("dt.pick", "Pick"),
      },
    });
  }
  // DEC-465: the seller's questions, trade offers, bundle asks and buyer reports, so the Selling dot, the dock badge and
  // Home count what Selling's "To answer" counts. A reported order that already has a row (its refund) stays one row.
  for (const a of sellerAsks) {
    const dueMs = a.due ? Date.parse(a.due) : NaN;
    if (Number.isFinite(dueMs) && dueMs < now) continue;
    const due = Number.isFinite(dueMs) ? dueMs : null;
    const item = a.title || w("dt.yourItem", "your item");
    const when = due !== null ? ` · ${by(due)}` : "";
    if (a.kind === "question" && a.item_id) {
      out.push({ due, waiting: true, item: {
        id: `dq-${a.id}`, section: "declutter",
        title: w("dt.question", `Answer a question about ${item}`, { item }),
        meta: `${side(true)} · ${item}`,
        to: `/declutter/item/${a.item_id}#declutter-questions`,
        action: w("dt.answer", "Answer"),
      } });
    } else if (a.kind === "trade") {
      out.push({ due, waiting: true, item: {
        id: `dt-${a.id}`, section: "declutter",
        title: w("dt.trade", `Answer a trade offer for ${item}`, { item }),
        meta: `${side(true)}${when}`,
        to: "/declutter?tab=selling&status=offers",
        action: w("dt.answerOffer", "Answer offer"),
      } });
    } else if (a.kind === "bundle") {
      out.push({ due, waiting: true, item: {
        id: `db-${a.id}`, section: "declutter",
        title: w("dt.bundle", `Answer a bundle request (${a.n} items)`, { n: a.n }),
        meta: `${side(true)}${when}`,
        to: "/declutter?tab=selling&status=offers",
        action: w("dt.answerReq", "Answer request"),
      } });
    } else if (a.kind === "report" && a.order_id && !ordersWithRow.has(a.order_id)) {
      ordersWithRow.add(a.order_id);
      out.push({ due, waiting: true, item: {
        id: `dp-${a.order_id}`, section: "declutter",
        title: w("dt.reportSide", `Add your side: the buyer reported a problem with ${item}`, { item }),
        meta: w("dt.reportMeta", "Selling · the buyer reported a problem"),
        to: `/declutter?tab=selling&order=${a.order_id}`,
        action: w("dt.addSide", "Add your side"),
      } });
    }
  }
  return out;
}

export function declutterBuyingTodos(
  cart: readonly CartLine[], offers: readonly MyOffer[], refunds: readonly MyRefundTodo[], now: number = Date.now(),
  problems: readonly TodoProblem[] = [],
): TodoItem[] {
  return declutterTodos(cart, offers, now, refunds, [], problems).map((x) => x.item).filter(isDeclutterBuyingTodo);
}
