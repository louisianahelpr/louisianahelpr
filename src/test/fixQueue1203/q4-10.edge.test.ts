/**
 * Fix queue 1203, packet Q4-10 (edge half): the buyer's Declutter money emails.
 *
 * DEC-134: the receipt promised "The money is held until you have your items; then the seller is paid." (the app
 * dropped that promise: the seller is paid without the buyer's tap after a while) and gave fixed next steps that were
 * stale (meetup "book a time in the app"). It now says the app's own rule (dbuy.co.paidPickup / paidSd /
 * paidOnDelivery) and takes its "Next" line from declutter_paid_next_step, with no next line on a read error.
 * DEC-468: the receipt (stripe-webhook) and the refund email (declutter-money tellBuyerRefunded) were English for a
 * buyer who picked Spanish; both now read profiles.language, as the seller's emails do.
 * DEC-295: the seller's "Your payout is on its way" email says a first payout can take longer (proved in
 * src/test/edge/declutter-money.test.ts, whose expected words this packet changed).
 *
 * Runs the REAL function sources through the edge harness; Stripe and Supabase are doubled (nothing reaches Stripe).
 *
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |       }. ${whenPaid.en}${next}`, |       }. The money is held until you have your items; then the seller is paid.${next}`,
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |     const next = !nextErr && typeof nextStep === "string" && nextStep.trim() ? ` ${nextStep.trim()}` : ""; |     const next = " Next: pick up your items at the time you chose.";
 * @mutate supabase/functions/stripe-webhook/handlers/declutterCheckout.ts |     const say = (w: MoneyWords) => (typeof w === "string" ? w : w[lang]); |     const say = (w: MoneyWords) => (typeof w === "string" ? w : w.en);
 * @mutate supabase/functions/declutter-money/index.ts |     const es = lang === "es"; |     const es = false;
 * DEC-135: the seller's "You sold" email tells a porch seller the set-out photo is how they get paid.
 *
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |     const photo = h === "porch" ? " Once it's out, post a photo of it from the sale. That photo is how you get paid." : ""; |     const photo = "";
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, queuedEmails, resetEmailMocks } from "../edge/mocks/email";

type Rendered = { type: { name: string }; props: Record<string, string> };
const rendered = (title: string): Rendered | undefined => (emailRenders as Rendered[]).find((e) => e.props.title === title);

const BUYER = "0000000a-0000-4000-8000-000000000001";
const SELLER = "0000000a-0000-4000-8000-000000000002";
const ORDER = "0000000a-0000-4000-8000-0000000000aa";
const REFUND = "0000000b-0000-4000-8000-0000000000dd";

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  scenario.rpc.declutter_delivery_raise_hand_refund = "not_raise";
});

async function deliverPaid(opts: { handover?: string; lang?: string | null; nextStep?: unknown } = {}) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter",
    STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
    STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: "evt_q410", type: "checkout.session.completed", livemode: true, created: 1_760_000_000,
    data: { object: {
      id: "cs_live_q410", mode: "payment", payment_status: "paid", payment_intent: "pi_q410", amount_total: 4600,
      client_reference_id: ORDER,
      metadata: { kind: "declutter_order", order_id: ORDER, buyer_id: BUYER, payer_id: BUYER, seller_id: SELLER },
    } },
  });
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_q410", latest_charge: { created: 1_760_000_000, balance_transaction: { fee: 163 } } });
  scenario.rpc.declutter_mark_order_paid = { result: "paid" };
  if (opts.nextStep !== undefined) scenario.rpc.declutter_paid_next_step = opts.nextStep;
  scenario.reads.profiles = { rows: [{ email: "buyer@test.dev", user_id: BUYER, full_name: "Bea Buyer", language: opts.lang ?? null }] };
  scenario.reads.declutter_orders = { rows: [{ buyer_id: BUYER, seller_id: SELLER, handover: opts.handover ?? "pickup_home" }] };
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
  expect(res.status).toBe(200);
}

describe("DEC-134: the receipt says the app's own rule and the bell's next step", () => {
  it("DEC-134: a pickup receipt never promises the money is held until the buyer has it, and gives the paid next step", async () => {
    await deliverPaid({ handover: "meetup", nextStep: "Meet Thu 12/4, 3:00 PM at Lafayette Police HQ." });
    const msg = rendered("Your Declutter receipt")?.props.message ?? "";
    expect(msg).toMatch(/^You paid \$46\.00 for your Declutter order\. /);
    expect(msg).not.toMatch(/held until you have your items/);
    expect(msg).not.toMatch(/book a time in the app/);
    expect(msg).toContain("After you tap I got it, you have 24 hours to report a problem. Then the seller is paid. If you don't tap it, they're paid about 48 hours after the seller says you have it.");
    expect(msg).toMatch(/ Meet Thu 12\/4, 3:00 PM at Lafayette Police HQ\.$/);
    const call = (scenario.rpcCalls ?? []).find((c) => c.name === "declutter_paid_next_step");
    expect(call?.args).toEqual({ p_order_id: ORDER });
  });
  it("DEC-134: seller delivery and Helpr delivery use their own rule", async () => {
    await deliverPaid({ handover: "seller_delivery", nextStep: "Next: the seller delivers at the time you chose." });
    expect(rendered("Your Declutter receipt")?.props.message).toContain("after they mark it delivered.");
    resetEmailMocks();
    await deliverPaid({ handover: "delivery", nextStep: "Next: we're finding a Helpr to bring it to your door." });
    expect(rendered("Your Declutter receipt")?.props.message).toContain("It's paid to the seller once the delivery is done.");
  });
  it("DEC-134: a failed next-step read leaves the next line out instead of guessing", async () => {
    scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), declutter_paid_next_step: { message: "boom" } };
    await deliverPaid({ handover: "pickup_home" });
    const msg = rendered("Your Declutter receipt")?.props.message ?? "";
    expect(msg).toMatch(/after the seller says you have it\.$/);
    expect(msg).not.toMatch(/Next:/);
  });
});

describe("DEC-468: the buyer's money emails follow profiles.language", () => {
  it("DEC-468: a Spanish buyer's receipt is in Spanish", async () => {
    await deliverPaid({ lang: "es", nextStep: "Pickup Thu 12/4, 3–5 PM · at the door." });
    const sent = queuedEmails.filter((e: any) => e.templateName === "declutter_receipt") as Array<Record<string, string>>;
    expect(sent.map((e) => e.subject)).toEqual(["Su recibo de Declutter"]);
    const r = rendered("Su recibo de Declutter");
    expect(r?.props.lang).toBe("es");
    expect(r?.props.actionLabel).toBe("Abrir Comprando");
    expect(r?.props.message).toMatch(/^Pagó \$46\.00 por su pedido de Declutter\. Después de tocar Lo recibí/);
  });
  it("DEC-468: an English buyer still gets English", async () => {
    await deliverPaid({ nextStep: "Pickup Thu 12/4, 3–5 PM · at the door." });
    const r = rendered("Your Declutter receipt");
    expect(r?.props.lang).toBe("en");
    expect(r?.props.actionLabel).toBe("Open Buying");
  });

  async function runMoney(lang: string | null) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_declutter",
      STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
    });
    scenario.reads.ban_settlement_queue = { rows: [] };
    scenario.reads.payout_holds = { rows: [] };
    scenario.reads.profiles = { rows: [{ user_id: BUYER, email: "buyer@example.test", language: lang }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount_refunded: 0, disputed: false } });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_new1", status: "succeeded" });
    scenario.rpc.declutter_payouts_due = [];
    scenario.rpc.helpr_task_payouts_due = [];
    scenario.rpc.declutter_delivery_refunds_due = [];
    scenario.rpc.declutter_refunds_due = [{ refund_id: REFUND, reason: "seller_no_show", order_id: ORDER, buyer_id: BUYER, seller_id: SELLER,
      payment_intent_id: "pi_order1", refund_cents: 4000, attempts: 1 }];
    scenario.rpc.declutter_refund_executed = (a: { p_succeeded?: boolean }) => (a?.p_succeeded ? "succeeded" : "failed");
    const fn = await loadEdgeFunction("declutter-money");
    const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
    expect(res.status).toBe(200);
  }
  it("DEC-468: a Spanish buyer's refund email (declutter-money) is in Spanish", async () => {
    await runMoney("es");
    const sent = queuedEmails.filter((e: any) => e.templateName === "declutter_refund") as Array<Record<string, string>>;
    expect(sent.map((e) => e.subject)).toEqual(["Su reembolso de Declutter"]);
    const r = rendered("Su reembolso de Declutter");
    expect(r?.props.lang).toBe("es");
    expect(r?.props.message).toBe("$40.00 va de regreso a su tarjeta. Los reembolsos a tarjeta suelen aparecer en 5 a 10 días hábiles.");
  });
  it("DEC-468: an English buyer's refund email stays English", async () => {
    await runMoney(null);
    const sent = queuedEmails.filter((e: any) => e.templateName === "declutter_refund") as Array<Record<string, string>>;
    expect(sent.map((e) => e.subject)).toEqual(["Your Declutter refund"]);
  });
});

describe("DEC-135: the seller's You sold email names the porch photo", () => {
  async function sold(order: Record<string, unknown>, lang: string | null = null) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_declutter", STRIPE_TEST_SECRET_KEY: "sk_test_declutter", STRIPE_WEBHOOK_SECRET: "whsec_live",
    });
    const fn = await loadEdgeFunction("stripe-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_q410s", type: "checkout.session.completed", livemode: true, created: 1_760_000_000,
      data: { object: {
        id: "cs_live_q410s", mode: "payment", payment_status: "paid", payment_intent: "pi_q410s", amount_total: 4600,
        client_reference_id: ORDER,
        metadata: { kind: "declutter_order", order_id: ORDER, buyer_id: BUYER, payer_id: BUYER, seller_id: SELLER },
      } },
    });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_q410s", latest_charge: { created: 1_760_000_000, balance_transaction: { fee: 163 } } });
    scenario.rpc.declutter_mark_order_paid = { result: "paid" };
    scenario.rpc.declutter_order_items_named = '"Lamp"';
    scenario.reads.profiles = {
      rows: [{ email: "buyer@test.dev", user_id: BUYER }],
      eqOverrides: [{ column: "user_id", value: SELLER, result: { rows: [{ email: "seller@test.dev", user_id: SELLER, full_name: "Sam Seller", language: lang,
        stripe_account_id: "acct_ready", stripe_payouts_enabled: true }] } }],
    };
    scenario.reads.declutter_orders = { rows: [{ buyer_id: BUYER, seller_id: SELLER, items_cents: 2400, ...order }] };
    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
    expect(res.status).toBe(200);
    return (emailRenders as Rendered[]).find((e) => /^(You sold|Vendió) /.test(e.props.title))?.props.message ?? "";
  }
  const SLOT = { pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" };
  // Q3-38 FTU-0572 review: the email names only a slot still ahead, so the clock sits before SLOT (Date only).
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-04T12:00:00Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it("DEC-135: a booked porch pickup says the photo is how the seller gets paid, English and Spanish", async () => {
    expect(await sold({ handover: "porch", ...SLOT })).toMatch(/Pickup: Sat, Dec 5 from 9:00 AM to 11:00 AM Central\. Once it's out, post a photo of it from the sale\. That photo is how you get paid\. You're paid 24 hours/);
    resetEmailMocks();
    expect(await sold({ handover: "porch", ...SLOT }, "es")).toMatch(/Cuando lo deje afuera, suba una foto desde la venta\. Esa foto es la que le permite cobrar\./);
  });

  it("DEC-135: a door pickup and a meetup are not told about a porch photo", async () => {
    expect(await sold({ handover: "pickup_home", ...SLOT })).not.toMatch(/photo/);
    resetEmailMocks();
    expect(await sold({ handover: "meetup", ...SLOT })).not.toMatch(/photo/);
  });
});
