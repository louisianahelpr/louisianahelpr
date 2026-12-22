/**
 * Words for Admin > Shops orders (AdminShopsOrders.tsx), kept here so the screen stays under the component size line.
 * SHO-464: every reason, status and wait reads as words, never the database key or an id fragment.
 */
import { REFUND_MAX_TRIES } from "./shopsQueueNeeds";
import type { AdminRefundReason } from "@/lib/shops/orders";

export const REFUND_REASONS: { value: AdminRefundReason; label: string; detail: string }[] = [
  { value: "problem_shop_fault", label: "The shop's fault", detail: "Full refund. The shop pays the card fee and gets a Shops strike." },
  // SHO-471: says who keeps what. "Shop removed" is not offered on one order: hiding a shop applies it on its own.
  { value: "problem_no_fault", label: "Nobody's fault", detail: "The buyer gets the price and its tax back. The card-processing cost isn't refunded. No strike." },
  { value: "problem_our_mistake", label: "Our mistake", detail: "Full refund. Louisiana Helpr carries the card fee." },
];

/** SHO-464: refund reasons, payout and refund statuses and strike reasons in words, never the database key. */
export const REFUND_REASON_WORDS: Record<string, string> = {
  problem_shop_fault: "Shop's fault", problem_no_fault: "Nobody's fault", problem_our_mistake: "Our mistake",
  shop_removed: "Shop removed", shop_cancelled: "Shop cancelled",
  // SHO-298: every other reason shop_refunds takes (20261112220952), so no row shows a database key.
  buyer_cancelled: "Buyer cancelled in time", no_ready_photo: "Left out with no photo",
  unpaid_close_tax: "Tax back on an order the buyer closed", preorder_goal_missed: "Preorder didn't reach its goal",
  preorder_shop_late: "Preorder not ready in time", preorder_date_moved: "Shop moved the preorder date",
  preorder_buyer_cancelled: "Buyer cancelled a preorder",
};
export const STATUS_WORDS: Record<string, string> = {
  pending: "Waiting for Stripe", failed: "Failed, trying again", held_for_review: "Held for review",
};
export const STRIKE_REASON_WORDS: Record<string, string> = {
  buyer_cancelled_late: "Cancelled too late", buyer_no_show: "Didn't pick up", no_ready_photo: "Left out with no photo",
  problem_shop_fault: "Refunded as the shop's fault", shop_cancelled: "Shop cancelled an accepted order", admin_strike: "Given by an admin",
};
export const words = (map: Record<string, string>, key: string) => map[key] ?? key.replace(/_/g, " ");
/** " (2 tries)", or nothing before the first try. */
export const tries = (n: number) => (n > 0 ? ` (${n === 1 ? "1 try" : `${n} tries`})` : "");
export const dollars = (cents: number) => `$${Math.floor(cents / 100).toLocaleString("en-US")}`;

/**
 * SHO-464: why a shop payout waits on the owner's Stripe setup (payout_payee_waits.category, shops_admin_queue since
 * 20261205191413). Categories the owner can fix say "Waiting"; the rest say "Stuck".
 */
const WAIT_WORDS: Record<string, string> = {
  no_account: "Waiting: the owner hasn't set up payouts",
  setup_unfinished: "Waiting: payout setup not finished",
  under_review: "Waiting: Stripe is checking their account",
  identity: "Waiting: Stripe needs their ID",
  transient: "Waiting: Stripe had a hiccup, trying again",
  rejected: "Stuck: Stripe turned their account down",
  unusable: "Stuck: their payout account can't take money",
  payee_deleted: "Stuck: the owner deleted their account",
  banned: "Stuck: the owner is banned",
  suspended: "Stuck: the owner is suspended",
};

/** " · Waiting: payout setup not finished (since Dec 1)", or nothing when the payout is not waiting. */
export function payoutWait(category: string | null | undefined, since: string | null | undefined): string {
  if (!category) return "";
  const d = since ? new Date(since) : null;
  const when = d && !Number.isNaN(d.getTime()) ? ` (since ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })})` : "";
  return ` · ${WAIT_WORDS[category] ?? `Waiting: ${category.replace(/_/g, " ")}`}${when}`;
}

/**
 * SHO-464: "Cajun Sweets (shop)" or "Tom Hebert (buyer)". shop_strikes.user_id cascades on account delete
 * (20261018164444), so a strike with no name is a live member who never filled in their name, not a deleted one.
 */
export function strikeWho(s: { offender_side: "buyer" | "shop"; member_name?: string | null; shop_name?: string | null }): string {
  const name = s.offender_side === "shop" ? s.shop_name || s.member_name : s.member_name;
  return `${name?.trim() || "A member with no name"} (${s.offender_side === "shop" ? "shop" : "buyer"})`;
}

/** SHO-464: the keys shop payouts are held for review under (review_reason is "key: detail"), in words. */
const REVIEW_WORDS: Record<string, string> = {
  refunded_by_hand: "Refunded by hand in Stripe",
  gave_up: "Stopped after 12 failed tries",
  two_charges: "The order was paid twice",
};

/** "Refunded by hand in Stripe (re_abc)" for "refunded_by_hand: re_abc"; a reason with no known key shows as written. */
export function reviewWhy(reason: string): string {
  const m = /^([a-z_]+):\s*([\s\S]*)$/.exec(reason.trim());
  if (m && REVIEW_WORDS[m[1]]) return m[2] ? `${REVIEW_WORDS[m[1]]} (${m[2]})` : REVIEW_WORDS[m[1]];
  return REVIEW_WORDS[reason.trim()] ?? reason;
}

/** "Fri, Dec 5" for a ready_date ("2026-12-05"), read as a calendar day. */
export function readyDay(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "12.34" or "$12.34" -> 1234 cents; anything else -> null. */
export function parseDollarsToCents(text: string): number | null {
  const m = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

export const HAND_OUTCOME: Record<string, string> = {
  closed_refunded: "Recorded. The order is closed as refunded and the shop is not paid for it.",
  closed_partially_refunded: "Recorded. The order is closed as partly refunded; any shop payout is held for review.",
  recorded_refund_held: "Recorded. The order's own refund is held (never sent on top): settle or release it in Payout batches > Held for review.",
  recorded_other_order: "That refund is already recorded on a different order. Nothing changed.",
  recorded_not_charged: "Recorded. The order was never recorded as charged, so it is held: check it.",
  recorded_row_already_settled: "Recorded. The app's own refund had already gone out: the buyer may have been refunded twice.",
  recorded_after_payout: "Recorded. The shop had already been paid, so what it was paid comes out of its next pay.",
  already: "This refund was already recorded.",
};

/** SHO-445 (20261206203140): one line of a problem order, as shops_admin_queue returns it. */
export interface ProblemLine { title: string; quantity: number; kind?: string | null; at_buyer?: boolean | null }

/** SHO-445: how the order was handed over, in words (it said "Left out / In person" for every order). */
export function problemHandoverWords(p: { fulfillment?: string | null; handover_mode: string; is_digital?: boolean | null; lines?: ProblemLine[] | null }): string {
  if (p.is_digital) return "Download";
  if ((p.lines ?? []).some((l) => l.kind === "service" || l.at_buyer)) return "Service";
  if (p.fulfillment === "shop_delivers") return "Shop delivered it";
  if (p.fulfillment === "helpr_delivers") return "Helpr delivered it";
  return p.handover_mode === "porch" ? "Left out for pickup" : "Pickup in person";
}

/** SHO-445: "Bought by Tom Hebert: 2 × Pralines, King cake", or what is known of it. */
export function problemWhoAndWhat(p: { buyer_name?: string | null; lines?: ProblemLine[] | null }): string {
  const items = (p.lines ?? []).map((l) => (l.quantity > 1 ? `${l.quantity} × ${l.title}` : l.title)).join(", ");
  const who = `Bought by ${p.buyer_name?.trim() || "a member with no name"}`;
  return items ? `${who}: ${items}` : who;
}

/** SHO-444 (20261207121604): a shop's state in Find a shop or order. */
export const SHOP_STATE_WORDS: Record<string, string> = {
  open: "Open", paused: "Paused by the owner", closed: "Closed by the owner", hidden: "Hidden by an admin",
};

/** SHO-444: an order's status for an admin, in words (Recent orders and order search). */
const ADMIN_ORDER_WORDS: Record<string, string> = {
  awaiting_hold: "Payment page not finished", held: "Waiting for the shop to answer (card held)",
  declined: "Declined by the shop", expired: "Closed, nothing charged", cancelled: "Cancelled",
  superseded: "Replaced by a newer order", handed_over: "Handed over", refunded: "Refunded",
  partially_refunded: "Partly refunded",
};
export function adminOrderStatusWords(o: { status: string; captured_at?: string | null; is_digital?: boolean | null }): string {
  if (o.status === "accepted") return o.captured_at ? (o.is_digital ? "Sold, paid" : "Accepted and paid") : "Accepted, card being charged";
  if (o.status === "handed_over" && o.is_digital) return "Sold and paid out";
  return ADMIN_ORDER_WORDS[o.status] ?? o.status.replace(/_/g, " ");
}

/** SHO-444: "Tue, Dec 9, 4:10 PM" for a timestamp, or the raw value when it can't be read. */
export function whenWords(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? at
    : d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** SHO-453 (20261208005306): who opened a problem, as shops_admin_queue says it. Older servers send none (= buyer). */
export type ProblemSource = "buyer" | "helpr_answer" | "no_confirm_60d" | "download" | "helpr_cant_finish" | "helpr_pickup_no_show";

/** The Helpr's answer note opens with the app's own words (shop_helpr_answer_no_show); only the rest is the Helpr's. */
const HELPR_ANSWER_PREFIX = "The Helpr answers the shop's \"didn't come\" report: ";

/**
 * SHO-453: the problem's second line. `lead` says who opened it and when; `quote` is only words a person wrote, never
 * the app's own sentence (the 60-day sweep's note read as if the buyer wrote it).
 */
export function problemSourceWords(p: { problem_source?: ProblemSource | null; problem_note: string; problem_at: string }): { lead: string; quote: string | null } {
  const when = whenWords(p.problem_at);
  if (p.problem_source === "no_confirm_60d") return { lead: "Opened by the app: nobody confirmed this order for 60 days.", quote: null };
  if (p.problem_source === "helpr_answer") {
    const note = p.problem_note.startsWith(HELPR_ANSWER_PREFIX) ? p.problem_note.slice(HELPR_ANSWER_PREFIX.length) : p.problem_note;
    return { lead: `A Helpr answered the shop's "didn't come" report ${when}:`, quote: note };
  }
  // SHO-255 (20261209061500): the Helpr's own problems on a Helpr delivery. The note is the app's sentence with the
  // Helpr's reason (and their words, after "can't finish"), so it shows under who opened it.
  if (p.problem_source === "helpr_cant_finish") return { lead: `The Helpr said they can't finish the delivery ${when}:`, quote: p.problem_note };
  if (p.problem_source === "helpr_pickup_no_show") return { lead: `The Helpr said the shop wasn't there for the pickup ${when}:`, quote: p.problem_note };
  if (p.problem_source === "download") return { lead: `The buyer reported a download problem ${when}:`, quote: p.problem_note };
  return { lead: `The buyer reported ${when}:`, quote: p.problem_note };
}

/** SHO-453: " · waiting 3 days" since the problem opened, or " · opened today". */
export function waitingWords(since: string, now: number = Date.now()): string {
  const t = new Date(since).getTime();
  if (Number.isNaN(t)) return "";
  const days = Math.floor((now - t) / 86_400_000);
  if (days < 1) return " · opened today";
  return days === 1 ? " · waiting 1 day" : ` · waiting ${days} days`;
}

/** SHO-447: what an unfinished refund is doing and what to do about it. The money job stops after 12 tries. */
export function refundStateWords(r: { status: string; attempts: number; next_attempt_at?: string | null }): string {
  if (r.status === "held_for_review") return "Held: decide it in";
  if (r.attempts >= REFUND_MAX_TRIES) return "Stopped: refund it in Stripe, then use Record a refund made in Stripe below.";
  const tried = r.attempts === 0 ? "not tried yet" : r.attempts === 1 ? "tried once" : `tried ${r.attempts} times`;
  const next = r.next_attempt_at ? `, next try ${whenWords(r.next_attempt_at)}` : "";
  return `Stripe hasn't confirmed it; ${tried}${next}.`;
}

/** SHO-447: "Fig Shop · Tom Hebert" for a refund row, or what is known of it. */
export function refundWho(r: { shop_name?: string | null; buyer_name?: string | null }): string {
  return `${r.shop_name?.trim() || "A shop"} · ${r.buyer_name?.trim() || "a member with no name"}`;
}
