import type { CartLine, FreeAskToPick, MyOffer } from "@/lib/declutter/api";
import { openCheckouts } from "@/lib/declutter/tabs";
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
 * DEC-465: what a buyer asked the seller that is still waiting on the seller (the same three things Selling's "To answer"
 * chip counts besides offers and free asks): a question, an open trade offer, an open bundle request, and a buyer's
 * report on a sale (kind "report", or "noshow" for a no-show report: id = the order id, which the row opens).
 */
export interface SellerAsk {
  kind: "question" | "trade" | "bundle" | "report" | "noshow";
  id: string;
  /** The listing's title (a bundle has none: its item count is in `count`). */
  title: string | null;
  /** The answer-by (respond_by) when it has one; a question has none. */
  due: string | null;
  count?: number;
  /** A question opens its listing. */
  itemId?: string;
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
  asks: readonly SellerAsk[] = [],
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
          to: "/declutter?tab=buying",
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
        to: "/declutter?tab=buying",
        action: w("dt.checkout", "Check out"),
        money: priced.length === 1 ? formatCents(checkoutAmounts(priced).totalCents) : undefined,
      },
    });
  }
  // DEC-465 + F363: a buyer's report on a sale is that ORDER's one row, so it goes before the handover loop (the report
  // row replaces the order's "Hand over" row) and never doubles a refund row already on the order.
  const reportAsks = new Map<string, SellerAsk>();
  for (const a of asks) {
    if (a.kind !== "report" && a.kind !== "noshow") continue;
    if (ordersWithRow.has(a.id)) continue;
    ordersWithRow.add(a.id);
    reportAsks.set(a.id, a);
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
  // DEC-465: a buyer's question, trade offer or bundle request waiting on the seller (Selling's "To answer" counts them,
  // so the Selling dot, the dock badge and Home's To-do do too).
  for (const a of asks) {
    if ((a.kind === "report" || a.kind === "noshow") && reportAsks.get(a.id) !== a) continue;
    const at = a.due ? Date.parse(a.due) : NaN;
    if (Number.isFinite(at) && at < now) continue;
    const due = Number.isFinite(at) ? at : null;
    const title = a.title ?? w("dt.yourItem", "your item");
    const n = a.count ?? 0;
    const row = a.kind === "question"
      ? { title: w("dt.askQuestion", `Answer a question about ${title}`, { item: title }), to: `/declutter/item/${a.itemId ?? a.id}`, action: w("dt.askQuestionAction", "Answer") }
      : a.kind === "noshow"
        ? { title: w("dt.askNoShow", `Answer a no-show report on ${title}`, { item: title }), to: `/declutter?tab=selling&order=${a.id}`, action: w("dt.askNoShowAction", "Answer report") }
      : a.kind === "report"
        ? { title: w("dt.askReport", `Answer a problem report on ${title}`, { item: title }), to: `/declutter?tab=selling&order=${a.id}`, action: w("dt.askReportAction", "Answer report") }
      : a.kind === "trade"
        ? { title: w("dt.askTrade", `Answer a trade offer for ${title}`, { item: title }), to: "/declutter?tab=selling", action: w("dt.askTradeAction", "Answer offer") }
        : { title: w("dt.askBundle", `Answer a bundle request for ${n} items`, { n }), to: "/declutter?tab=selling", action: w("dt.askBundleAction", "Answer request") };
    out.push({
      due,
      waiting: true,
      item: { id: `da-${a.kind}-${a.id}`, section: "declutter", title: row.title, meta: due !== null ? `${side(true)} · ${by(due)}` : side(true), to: row.to, action: row.action },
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
  return out;
}

export function declutterBuyingTodos(
  cart: readonly CartLine[], offers: readonly MyOffer[], refunds: readonly MyRefundTodo[], now: number = Date.now(),
  problems: readonly TodoProblem[] = [],
): TodoItem[] {
  return declutterTodos(cart, offers, now, refunds, [], problems).map((x) => x.item).filter(isDeclutterBuyingTodo);
}
