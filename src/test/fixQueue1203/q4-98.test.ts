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
 *   DEC-465  a buyer's question, an open trade offer and a bundle request waiting on the seller are to-do rows (so the Selling
 *            dot, the dock badge and Home count them), read on the tab's own keys in useNeedsYouTodos.
 *
 * @mutate src/lib/declutter/declutterTodos.ts |   for (const a of asks) { |   for (const a of []) {
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts | i.declutterProblems ?? [], i.declutterAsks ?? [] | i.declutterProblems ?? [], []
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | declutterAsks: askRows, | declutterAsks: EMPTY_ASKS,
 * @mutate src/lib/declutter/declutterTodos.ts | a.kind === "report" | a.kind === "none"
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | for (const id of dReports.data ?? []) | for (const id of [])
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | if (declutterOn) sections.push("cart", "offers", "free_asks", "seller_asks"); | if (declutterOn) sections.push("cart", "offers", "free_asks");
 * @mutate supabase/migrations/20261211190000_q4_98_badge_reads_seller_asks.sql | AND q.answer IS NULL AND q.removed_at IS NULL | AND q.removed_at IS NULL
 * @mutate supabase/functions/_shared/smsPolicy.ts | "/declutter?tab=buying", "/declutter?tab=selling"]); | ]);
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { declutterTodos, type SellerAsk } from "@/lib/declutter/declutterTodos";
import { isDeclutterBuyingTodo } from "@/lib/declutter/buyingTodo";
import type { CartLine, MyOffer } from "@/lib/declutter/api";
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

describe("Q4-98 DEC-465: the seller's questions, trade offers and bundle requests are to-dos", () => {
  const ask = (over: Partial<SellerAsk>): SellerAsk => ({ kind: "question", id: "q1", itemId: "i1", title: "Brass lamp", due: null, ...over });
  const withAsks = (asks: SellerAsk[]) => declutterTodos([], [], NOW, [], [], [], asks);
  it("DEC-465 a question opens its listing, on the selling side, with no deadline", () => {
    const [r] = withAsks([ask({})]);
    expect(r.item.title).toBe("Answer a question about Brass lamp");
    expect(r.item.to).toBe("/declutter/item/i1");
    expect(r.item.to).not.toContain("tab=buying");
    expect(r.due).toBeNull();
  });
  it("DEC-465 a trade offer and a bundle request carry their answer-by and open Selling", () => {
    const [t, b] = withAsks([ask({ kind: "trade", id: "t1", due: inHours(40) }), ask({ kind: "bundle", id: "b1", title: null, count: 3, due: inHours(30) })]);
    expect(t.item.title).toBe("Answer a trade offer for Brass lamp");
    expect(t.item.to).toBe("/declutter?tab=selling");
    expect(t.item.meta).toMatch(/^Selling · by /);
    expect(t.due).toBe(NOW + 40 * 3_600_000);
    expect(b.item.title).toBe("Answer a bundle request for 3 items");
    expect(b.item.id).toBe("da-bundle-b1");
  });
  it("DEC-465 an ask past its answer-by is not a to-do, and no asks means no rows", () => {
    expect(withAsks([ask({ kind: "trade", due: inHours(-1) })])).toEqual([]);
    expect(withAsks([])).toEqual([]);
  });
  it("DEC-465 the hook takes the asks from the badge's one read; the old reads are the fallback only", () => {
    const hook = readFileSync("src/pages/home/homeDashboard/useNeedsYouTodos.ts", "utf8");
    expect(hook).toContain('sections.push("cart", "offers", "free_asks", "seller_asks")');
    expect(hook).toContain('enabled: !!uid && declutterOn && fallback("seller_asks")');
    expect(hook).toContain('...how("seller_asks")');
    // A buyer's report on a sale is read on the sale cards' own keys and becomes a "report" row.
    expect(hook).toContain("for (const r of dReports.data ?? []) out.push({ kind: r.kind === \"noshow\" ? \"noshow\" : \"report\"");
    expect(hook).toContain("m.fetchSellerReportOrderIds(queryClient, sellerPaid, refundsOn)");
    expect(hook).not.toContain("fetchMyTrades");
    expect(hook).not.toContain("fetchUnansweredQuestions");
    expect(readFileSync("src/lib/badgeReads.ts", "utf8")).toContain('["declutter", "seller-asks", uid]');
    expect(readFileSync("src/pages/home/homeDashboard/needsYouTodos.ts", "utf8")).toContain("i.declutterAsks ?? []");
  });
  it("DEC-465 the newest my_badge_reads returns seller_asks: questions on live or paused listings, open trades and bundle requests before respond_by", () => {
    const sql = readFileSync(MIG + newest(/FUNCTION\s+public\.my_badge_reads/), "utf8");
    expect(sql).toContain("'seller_asks' = ANY (p_keys)");
    expect(sql).toMatch(/i\.status IN \('live', 'paused'\) AND q\.answer IS NULL AND q\.removed_at IS NULL/);
    expect(sql).toMatch(/t\.status = 'open' AND t\.respond_by > now\(\)/);
    expect(sql).toMatch(/b\.status = 'open' AND b\.respond_by > now\(\)/);
  });
  it("DEC-465 the Selling count equals the To answer chip for one question, one trade, one bundle and one buyer report", () => {
    const asks = [
      ask({}),
      ask({ kind: "trade", id: "t1", due: inHours(40) }),
      ask({ kind: "bundle", id: "b1", title: null, count: 3, due: inHours(30) }),
      ask({ kind: "report", id: "o9", itemId: undefined, title: "Brass lamp" }),
    ];
    const rows = withAsks(asks).map((r) => r.item);
    // NeedsYouBridge: declutterSelling = declutter - the buying-tab ones. The chip: questions + trades + bundles + reports.
    const selling = rows.length - rows.filter(isDeclutterBuyingTodo).length;
    const chip = { questions: 1, trades: 1, bundles: 1, reports: 1 };
    expect(selling).toBe(chip.questions + chip.trades + chip.bundles + chip.reports);
    const report = rows.find((r) => r.id === "da-report-o9");
    expect(report?.title).toBe("Answer a problem report on Brass lamp");
    expect(report?.to).toBe("/declutter?tab=selling&order=o9");
  });
  it("DEC-465 one row per order: a report on an order with a refund row adds no row, and a report replaces the handover", () => {
    const withRefund = declutterTodos([line({ my_side: "seller" })], [], NOW, [refund({})], [], [], [ask({ kind: "report", id: ORDER, itemId: undefined })]);
    expect(withRefund).toHaveLength(1);
    expect(withRefund[0].item.title).toBe("Answer a refund request");
    const noShow = declutterTodos([line({ my_side: "seller" })], [], NOW, [], [], [], [ask({ kind: "noshow", id: ORDER, itemId: undefined })]);
    expect(noShow).toHaveLength(1);
    expect(noShow[0].item.id).toBe(`da-noshow-${ORDER}`);
    expect(noShow[0].item.title).toBe("Answer a no-show report on Brass lamp");
    const handoverOnly = declutterTodos([line({ my_side: "seller" })], [], NOW);
    expect(handoverOnly).toHaveLength(1);
    expect(handoverOnly[0].item.id).toBe(`dh-${ORDER}`);
  });
  it("DEC-465 the badge read no longer turns refund requests into report rows", () => {
    const src = readFileSync("src/components/declutter/useSellerReportsToAnswer.ts", "utf8");
    const fn = src.slice(src.indexOf("export async function fetchSellerReportOrderIds"));
    expect(fn).not.toContain("fetchRefundRequestView");
    expect(fn).not.toContain("refundAwaitsSeller");
  });
  it("DEC-465 every new row string exists in English and Spanish", () => {
    const en = readFileSync("src/lib/i18n/enDeclTodos.ts", "utf8");
    const es = readFileSync("src/lib/i18n/esDeclTodos.ts", "utf8");
    for (const k of ["dt.yourItem", "dt.askQuestion", "dt.askQuestionAction", "dt.askTrade", "dt.askTradeAction", "dt.askBundle", "dt.askBundleAction", "dt.askReport", "dt.askReportAction", "dt.askNoShow", "dt.askNoShowAction"]) {
      expect(en).toContain(`"${k}"`);
      expect(es).toContain(`"${k}"`);
    }
  });
});

const MIG = "supabase/migrations/";
const newest = (re: RegExp) => readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort().filter((f) => re.test(readFileSync(MIG + f, "utf8"))).pop() as string;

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
