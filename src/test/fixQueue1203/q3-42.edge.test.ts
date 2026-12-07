/**
 * Fix queue 1203, packet Q3-42 (edge half). DEC-270 / FTU-0815: the refund email said "Your Declutter refund" with only
 * the amounts and a button "Open your Declutter cart", so a buyer with two orders could not tell which one it was, and
 * the refund is on a purchase, not in the cart. It now names the item ("Your refund for Oak dresser") from
 * declutter_order_items_named, in subject and title, and "See your order" opens that order. Unreadable names keep the
 * old title. Runs the REAL declutter-money source through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/declutter-money/index.ts |       subject: title, |       subject: es ? "Su reembolso de Declutter" : "Your Declutter refund",
 * @mutate supabase/functions/declutter-money/index.ts |       actionLabel: es ? "Ver su pedido" : "See your order", |       actionLabel: es ? "Abrir Comprando" : "Open your Declutter cart",
 * @mutate supabase/functions/declutter-money/index.ts | await tellBuyerRefunded(admin, r.buyer_id, cardCents, giftCents, r.order_id); | await tellBuyerRefunded(admin, r.buyer_id, cardCents, giftCents);
 * @mutate supabase/functions/declutter-money/index.ts |   if (!es) return items; |   return items;
 * @mutate supabase/functions/declutter-money/index.ts | .replace(/^(".*") and (".*")$/, "$1 y $2"); | ;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { emailRenders, queuedEmails, resetEmailMocks } from "../edge/mocks/email";

type Rendered = { type: { name: string }; props: Record<string, string> };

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

async function runMoney(lang: string | null, names: unknown) {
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
  if (names !== undefined) scenario.rpc.declutter_order_items_named = names;
  const fn = await loadEdgeFunction("declutter-money");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
  expect(res.status).toBe(200);
}

const refundEmail = () => {
  const sent = queuedEmails.filter((e: any) => e.templateName === "declutter_refund") as Array<Record<string, string>>;
  const r = (emailRenders as Rendered[]).find((e) => e.props.title === sent[0]?.subject);
  return { sent, r };
};

describe("DEC-270 / FTU-0815: the refund email names the item and opens the order", () => {
  it("DEC-270 FTU-0815: subject and title name the item; the button is See your order and opens that order", async () => {
    await runMoney(null, "Oak dresser");
    const { sent, r } = refundEmail();
    expect(sent.map((e) => e.subject)).toEqual(["Your refund for Oak dresser"]);
    expect(r?.props.title).toBe("Your refund for Oak dresser");
    expect(r?.props.actionLabel).toBe("See your order");
    expect(r?.props.actionUrl).toMatch(new RegExp(`/declutter\\?tab=buying&order=${ORDER}$`));
    expect(r?.props.actionLabel).not.toMatch(/cart/i);
  });

  it("DEC-270 FTU-0815: in Spanish the whole subject is Spanish, joining words included", async () => {
    await runMoney("es", '"Oak dresser" and 2 more items');
    const { sent, r } = refundEmail();
    expect(sent.map((e) => e.subject)).toEqual(['Su reembolso por "Oak dresser" y 2 artículos más']);
    expect(r?.props.title).toBe('Su reembolso por "Oak dresser" y 2 artículos más');
    expect(sent[0]?.subject).not.toMatch(/\b(and|more|items?)\b/);
    expect(r?.props.actionLabel).toBe("Ver su pedido");
  });

  it("DEC-270 FTU-0815: two names in Spanish join with y; one more item is singular", async () => {
    await runMoney("es", '"Oak dresser" and "Lamp"');
    expect(refundEmail().sent.map((e) => e.subject)).toEqual(['Su reembolso por "Oak dresser" y "Lamp"']);
    resetEmailMocks();
    await runMoney("es", '"Oak dresser" and 1 more item');
    expect(refundEmail().sent.map((e) => e.subject)).toEqual(['Su reembolso por "Oak dresser" y 1 artículo más']);
  });

  it("DEC-270 FTU-0815: the SQL's no-items answer (your item) is not a name, so the plain title stays", async () => {
    await runMoney("es", "your item");
    expect(refundEmail().sent.map((e) => e.subject)).toEqual(["Su reembolso de Declutter"]);
  });

  it("DEC-270: English keeps the names as the SQL gives them", async () => {
    await runMoney(null, '"Oak dresser" and 2 more items');
    expect(refundEmail().sent.map((e) => e.subject)).toEqual(['Your refund for "Oak dresser" and 2 more items']);
  });

  it("DEC-270: names it can't read keep the old title, still opening the order", async () => {
    await runMoney(null, undefined);
    const { sent, r } = refundEmail();
    expect(sent.map((e) => e.subject)).toEqual(["Your Declutter refund"]);
    expect(r?.props.actionUrl).toMatch(new RegExp(`&order=${ORDER}$`));
  });
});
