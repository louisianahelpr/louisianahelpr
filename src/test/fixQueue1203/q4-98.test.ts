/**
 * Fix queue 12-03, packet Q4-98 (Declutter: notices, texts, badges).
 *
 *   DEC-466  Home's Declutter to-dos open the offer or order (&offer= / &order=), not the bare tab.
 *   DEC-474  a free claim or a trade in the cart reads "Choose a pickup for ...", never "Check out" or "$0".
 *   DEC-475  a paid pickup with no time booked: the buyer's row is "Choose a pickup time" due by book_by; the seller has
 *            no row until the buyer books; a booked pickup carries its time. declutter_my_cart carries the state
 *            (20261211030100; PGlite: node src/test/pglite/fixQueueQ498MyCart.pglite.mjs, ALL PASS; SKIP: 6 FAILED).
 *   DEC-456  the checkout reminders (stored as 'declutter_sales') reach the SMS trigger and are needs-you texts; a paid
 *            cart drops the text as step_done (20261211030000; PGlite: node src/test/pglite/fixQueueQ498Sms.pglite.mjs,
 *            13/13; SKIP: 5/13).
 *   DEC-457  a Declutter needs-you text opens the member's Buying or Selling tab, not Browse (smsLinkPath + the claim).
 *
 * @mutate src/lib/declutter/declutterTodos.ts |         to: `/declutter?tab=${seller ? "selling" : "buying"}&offer=${o.offer_id}`, |         to: `/declutter?tab=${seller ? "selling" : "buying"}`,
 * @mutate src/lib/declutter/declutterTodos.ts |     if (priced.length === 0) { |     if (priced.length === -1) {
 * @mutate src/lib/declutter/declutterTodos.ts |     if (l.pickup_booked === false) { |     if (l.pickup_booked === null) {
 * @mutate supabase/functions/_shared/smsPolicy.ts | "/declutter?tab=buying", "/declutter?tab=selling"]); | ]);
 *   FTU-1150 a booked, paid order is the buyer's to-do only while it waits on them (buyer_state, 20261221204001; PGlite:
 *            node src/test/pglite/ftu1150BuyerState.pglite.mjs).
 *
 * @mutate src/lib/declutter/declutterTodos.ts |     if (!seller && l.buyer_state) { |     if (!seller && l.buyer_state && false) {
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { declutterTodos } from "@/lib/declutter/declutterTodos";
import type { BuyerState, CartLine, MyOffer } from "@/lib/declutter/api";
import type { MyRefundTodo } from "@/lib/declutter/refundRequests";
import { buildSmsBody, smsLinkPath } from "../../../supabase/functions/_shared/smsPolicy";
import { blankSqlComments } from "../helpers/blankNonCode";

const NOW = Date.UTC(2026, 11, 7, 18, 0, 0);
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const ORDER = "0a0a0a0a-0000-4000-8000-000000000001";
const OFFER = "0b0b0b0b-0000-4000-8000-000000000002";

const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l1", item_id: "i1", item_title: "Brass lamp", my_side: "buyer", seller_id: "s1", price_cents: 800, status: "paid",
  checkout_by: inHours(20), order_id: ORDER, order_status: "paid", handover: "pickup_home", premium_cents: null, total_cents: 800,
  porch_ok: true, ...over,
}) as CartLine;
const cartLine = (over: Partial<CartLine>): CartLine => line({ status: "in_cart", order_id: null, order_status: null, handover: null, total_cents: null, ...over });
const offer = (over: Partial<MyOffer>): MyOffer => ({
  offer_id: OFFER, item_id: "i1", item_title: "Brass lamp", my_side: "seller", amount_cents: 3000, awaiting: "seller", status: "open",
  respond_by: inHours(10), counter_count: 0, current_price_cents: 4000, floor_price_cents: null, updated_at: inHours(-1), ...over,
});
const refund = (over: Partial<MyRefundTodo>): MyRefundTodo => ({
  request_id: "r1", order_id: ORDER, my_side: "seller", status: "open", due_at: inHours(10), title: "Brass lamp", item_count: 1, ...over,
});
const rows = (...a: Parameters<typeof declutterTodos>) => declutterTodos(...a);

describe("Q4-98 DEC-466: to-dos open the offer or order", () => {
  it("DEC-466 an offer row opens that offer on the member's own tab", () => {
    const [r] = rows([], [offer({})], NOW);
    expect(r.item.to).toBe(`/declutter?tab=selling&offer=${OFFER}`);
    const [b] = rows([], [offer({ my_side: "buyer", awaiting: "buyer", counter_count: 1 })], NOW);
    expect(b.item.to).toBe(`/declutter?tab=buying&offer=${OFFER}`);
  });
  it("DEC-466 refund, handover and problem rows open the order", () => {
    expect(rows([], [], NOW, [refund({})])[0].item.to).toBe(`/declutter?tab=selling&order=${ORDER}`);
    expect(rows([line({})], [], NOW)[0].item.to).toBe(`/declutter?tab=buying&order=${ORDER}`);
    expect(rows([line({ my_side: "seller" })], [], NOW)[0].item.to).toBe(`/declutter?tab=selling&order=${ORDER}`);
    const p = rows([line({})], [], NOW, [], [], [{ order_id: ORDER, reporter_side: "seller", awaits_buyer: true }]);
    expect(p[0].item.id).toBe(`dp-${ORDER}`);
    expect(p[0].item.to).toBe(`/declutter?tab=buying&order=${ORDER}`);
  });
});

describe("Q4-98 DEC-474: free claims and trades are not a checkout", () => {
  it("DEC-474 a free claim reads 'Choose a pickup for ...', with no money and the word free", () => {
    const [r] = rows([cartLine({ price_cents: 0, source: "buy" })], [], NOW);
    expect(r.item.title).toBe("Choose a pickup for Brass lamp");
    expect(r.item.action).toBe("Choose pickup");
    expect(r.item.money).toBeUndefined();
    expect(r.item.meta).toMatch(/^Buying · free · by /);
    expect(JSON.stringify(r.item)).not.toMatch(/Check out|\$0/);
  });
  it("DEC-474 a trade reads 'Choose a pickup for your trade: ...'", () => {
    const [r] = rows([cartLine({ price_cents: 0, source: "swap" })], [], NOW);
    expect(r.item.title).toBe("Choose a pickup for your trade: Brass lamp");
    expect(r.item.money).toBeUndefined();
  });
  it("DEC-474 a priced line is still a checkout with its total", () => {
    const [r] = rows([cartLine({ price_cents: 3000 })], [], NOW);
    expect(r.item.title).toBe("Check out Brass lamp");
    expect(r.item.money).toBeTruthy();
  });
});

describe("Q4-98 DEC-475: a paid pickup with no time booked", () => {
  it("DEC-475 the buyer's row is choosing the time, due by book_by", () => {
    const [r] = rows([line({ pickup_booked: false, book_by: inHours(30) })], [], NOW);
    expect(r.item.title).toBe("Choose a pickup time for Brass lamp");
    expect(r.item.action).toBe("Choose time");
    expect(r.item.meta).toMatch(/^Buying · paid · by /);
    expect(r.due).toBe(NOW + 30 * 3_600_000);
  });
  it("DEC-475 the seller has no to-do until the buyer books", () => {
    expect(rows([line({ pickup_booked: false, book_by: inHours(30) })], [], NOW)).toHaveLength(1);
    expect(rows([line({ my_side: "seller", pickup_booked: false, book_by: inHours(30) })], [], NOW)).toEqual([]);
  });
  it("DEC-475 a booked pickup keeps Pick up / Hand over with the booked time as its by", () => {
    const [b] = rows([line({ pickup_booked: true, pickup_at: inHours(5) })], [], NOW);
    expect(b.item.title).toBe("Pick up Brass lamp");
    expect(b.due).toBe(NOW + 5 * 3_600_000);
    expect(b.item.meta).toMatch(/^Buying · by /);
    const [s] = rows([line({ my_side: "seller", pickup_booked: true, pickup_at: inHours(5) })], [], NOW);
    expect(s.item.title).toBe("Hand over Brass lamp");
    expect(s.item.meta).toMatch(/^Selling · by /);
  });
  it("DEC-475 an older server (no booking state) keeps the old rows", () => {
    const [r] = rows([line({})], [], NOW);
    expect(r.item.title).toBe("Pick up Brass lamp");
    expect(r.due).toBeNull();
  });
});

const MIG = "supabase/migrations/";
const newest = (re: RegExp) => readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().filter((f) => re.test(readFileSync(MIG + f, "utf8"))).pop() as string;

describe("FTU-1150: a booked, paid order asks the buyer only when it is their move", () => {
  const none: BuyerState = { set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: null, no_show_reported_at: null, buyer_no_show_answer_by: null, needs_time: false, move_asked: false, delivered_at: null, late_from: null };
  const title = (over: Partial<CartLine>, s: Partial<BuyerState> = {}) =>
    rows([line({ pickup_booked: true, pickup_at: inHours(20), ...over, buyer_state: { ...none, ...s } })], [], NOW)[0]?.item.title ?? null;
  it("porch: only once it is set out, until it is picked up", () => {
    expect(title({ handover: "porch" })).toBeNull();
    expect(title({ handover: "porch" }, { set_out_at: inHours(-1) })).toBe("Pick up Brass lamp from the porch");
    expect(title({ handover: "porch" }, { set_out_at: inHours(-1), picked_up_at: inHours(-0.5) })).toBeNull();
  });
  it("home and meetup: from an hour before the time, or once the seller confirmed", () => {
    expect(title({})).toBeNull();
    expect(title({ handover: "meetup", pickup_at: inHours(0.9) })).toBe('Tap "I got it" for Brass lamp');
    expect(title({}, { seller_confirmed_at: inHours(-1) })).toBe('Tap "I got it" for Brass lamp');
    expect(title({ pickup_at: inHours(-1) }, { confirmed_at: inHours(-0.5) })).toBeNull();
    expect(title({ pickup_at: inHours(-1) }, { no_show_reported_at: inHours(-0.5) })).toBeNull();
  });
  it("the seller's own delivery: a time to pick, a new time, late, dropped off", () => {
    const sd = { handover: "seller_delivery" as const, pickup_booked: null, pickup_at: null };
    expect(title(sd)).toBeNull();
    expect(title(sd, { needs_time: true })).toBe("Pick a delivery time for Brass lamp");
    expect(title(sd, { move_asked: true })).toBe("The seller asked for a new delivery time for Brass lamp");
    expect(title(sd, { late_from: inHours(1) })).toBeNull();
    expect(title(sd, { late_from: inHours(-1) })).toBe("Did Brass lamp arrive?");
    expect(title(sd, { delivered_at: inHours(-1) })).toBe('Tap "I got it" for Brass lamp');
  });
  it("shipping never asks the buyer; a missed-pickup report does, while they can answer", () => {
    expect(title({ handover: "ship", pickup_booked: null, pickup_at: null })).toBeNull();
    expect(title({}, { buyer_no_show_answer_by: inHours(5) })).toBe("The seller says you missed the pickup for Brass lamp");
    expect(title({}, { buyer_no_show_answer_by: inHours(-5) })).toBeNull();
  });
});

describe("Q4-98 DEC-456 / DEC-457: Declutter texts", () => {
  it("DEC-456 the newest sms_kind_for files the declutter_sales checkout reminders as needs-you, and the trigger takes declutter_sales", () => {
    const f = newest(/CREATE OR REPLACE FUNCTION public\.sms_kind_for\(/);
    const sql = blankSqlComments(readFileSync(MIG + f, "utf8"));
    expect(sql).toMatch(/WHEN p_type IN \('payment', 'declutter_sales'\) AND p_title IN \('Check out within 24 hours', '2 hours left to check out',\s*'Choose a pickup within 24 hours', '2 hours left to choose a pickup'\) THEN 'needs_you'/);
    const t = newest(/CREATE TRIGGER notifications_fan_out_to_sms/);
    const trig = blankSqlComments(readFileSync(MIG + t, "utf8")).split("CREATE TRIGGER notifications_fan_out_to_sms")[1].split(";")[0];
    expect(trig).toContain("'declutter_sales'");
  });
  it("DEC-457 a Declutter needs-you text opens the member's Buying or Selling tab, never Browse or a raw link", () => {
    expect(smsLinkPath("needs_you", null, "/declutter?tab=buying")).toBe("/declutter?tab=buying");
    expect(smsLinkPath("needs_you", null, "/declutter?tab=selling")).toBe("/declutter?tab=selling");
    // Anything else in the claim's link is ignored (privacy rule): the old fallback.
    expect(smsLinkPath("needs_you", null, `/declutter?tab=selling&offer=${OFFER}`)).toBe("/declutter");
    expect(smsLinkPath("needs_you", null, "https://evil.example/x")).toBe("/declutter");
    const body = buildSmsBody({ kind: "needs_you", link: "/declutter?tab=selling", firstText: false, appUrl: "https://www.louisianahelpr.com" });
    expect(body).toContain("https://www.louisianahelpr.com/declutter?tab=selling ");
    expect(body.length).toBeLessThanOrEqual(160);
    const f = newest(/CREATE OR REPLACE FUNCTION public\.sms_claim_due\(/);
    const sql = blankSqlComments(readFileSync(MIG + f, "utf8"));
    expect(sql).toContain("THEN '/declutter?tab=selling'");
    expect(sql).toContain("THEN '/declutter?tab=buying'");
  });
});
