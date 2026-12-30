/**
 * Owner 2026-12-30 (question 1): a deleted account's leftover gift card money goes back to whoever bought it: the same
 * payment, once, only the unspent part; when the bank no longer takes a refund, the team is told.
 *
 * Run through the real void-cancelled-payments and stripe-webhook handlers. Which cards, how much and which payment is the
 * database's answer (claim_departed_gift_refunds), proven in src/test/pglite/departedGiftMoneyGoesBack.pglite.mjs.
 *
 * Red before (origin/main bba84dbeee): the cron asked for nothing, and the webhook paged about a part refund it was sent.
 *
 * @mutate supabase/functions/void-cancelled-payments/index.ts |     const departedGifts = await sendDepartedGiftRefunds(supabaseAdmin, stripes.clientFor); |     const departedGifts = { sent: 0, needsTeam: 0, problems: [] as string[] };
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |         amount: row.amount_cents,\n |
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts | { idempotencyKey: `departed-gift-refund-${row.id}` } | {}
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |   let refund = before.find(alive) ?? before[0]; |   let refund = undefined as Stripe.Refund \| undefined;
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |       if (!isDefinitiveStripeRefusal(e) \|\| status === 401 \|\| status === 403) throw e; |       if (status === 1) throw e;
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |   if (!row.payment_intent_id \|\| !mode) { |   if (false) {
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |   if (!alive(refund)) { |   if (false) {
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |       if (row.tries >= TELL_AFTER_TRIES) { |       if (false) {
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |   if (row.buyer_id) { |   if (false) {
 * @mutate supabase/functions/_shared/departedGiftRefunds.ts |     if (told.status === "failed") throw |     if (false) throw
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | allRefunds.every((r) => (r?.metadata as Record<string, string> \| null)?.kind === DEPARTED_GIFT_REFUND_KIND) | false
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefundUpdated.ts |   if (meta.kind === DEPARTED_GIFT_REFUND_KIND && meta.departed_gift_refund_id) { |   if (false) {
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { resetEnv, setEnv } from "./mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetSupabaseMock, scenario } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";

const ROW = { id: "row-1", gift_card_id: "gift-1", amount_cents: 2000, payment_intent_id: "pi_gift", checkout_session_id: "cs_test_1", buyer_id: null as string | null, tries: 1 };
const alerts = () => slackAlerts as Array<{ severity?: string; title: string; message: string; seed?: boolean; oncePerDayKey?: string }>;
const finishes = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "finish_departed_gift_refund").map((c) => c.args as Record<string, unknown>);
const refusal = (statusCode: number, type: string, message: string) => Object.assign(new Error(message), { statusCode, type });

beforeEach(() => {
  resetEnv(); resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_TEST_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", CRON_SECRET: "cron" });
  scenario.rpc.finish_departed_gift_refund = (args?: unknown) => (args as { p_outcome: string }).p_outcome;
  stripeMock.refunds.create.mockResolvedValue({ id: "re_new", status: "succeeded" });
});

async function run(rows: unknown = [ROW]) {
  scenario.rpc.claim_departed_gift_refunds = rows as never;
  const fn = await loadEdgeFunction("void-cancelled-payments");
  const res = await fn.fetch(new Request("https://x/functions/v1/void-cancelled-payments", { method: "POST", headers: { Authorization: "Bearer cron" } }));
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

describe("the hourly run sends a deleted account's gift card money back", () => {
  it("refunds the unspent part, on the payment that bought the card, under a fixed key, and records it", async () => {
    const { body } = await run();
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
    const [params, opts] = stripeMock.refunds.create.mock.calls[0];
    expect(params).toMatchObject({ payment_intent: "pi_gift", amount: 2000, metadata: { kind: "departed_gift_refund", departed_gift_refund_id: "row-1" } });
    expect(Object.values(opts as Record<string, string>)).toEqual([`departed-gift-refund-${ROW.id}`]);
    expect(finishes()).toEqual([{ p_id: "row-1", p_outcome: "sent", p_stripe_refund_id: "re_new", p_note: null }]);
    expect(body).toMatchObject({ departed_gifts_refunded: 1, departed_gifts_for_team: 0 });
    expect(alerts()).toEqual([]);
  });

  it("a run that died after Stripe answered is finished, never sent twice", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_other", status: "succeeded", metadata: { departed_gift_refund_id: "row-9" } },
      { id: "re_before", status: "succeeded", metadata: { departed_gift_refund_id: "row-1" } },
    ] });
    await run([{ ...ROW, tries: 2 }]);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(finishes()).toEqual([{ p_id: "row-1", p_outcome: "sent", p_stripe_refund_id: "re_before", p_note: null }]);
  });

  const BUYER = "33333333-3333-4333-8333-333333333333";
  const testBuyer = () => {
    scenario.reads.test_accounts = { rows: [{ user_id: BUYER }] };
    scenario.reads.profiles = { rows: [], selectOverrides: [{ includes: "user_id, is_seed", result: { rows: [{ user_id: BUYER, is_seed: true }] } }] };
  };
  const notices = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => (Array.isArray(w.payload) ? w.payload[0] : w.payload) as Record<string, unknown>);

  it("the buyer is told once: the amount and that it was left on a card they bought, never whose or why", async () => {
    scenario.writeSelectRows.refund_notices = [{ notice_key: "refund:re_new" }];
    scenario.writeSelectRows.notifications = [{ id: "n-1" }];
    testBuyer();
    await run([{ ...ROW, buyer_id: BUYER }]);
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toMatchObject({ user_id: BUYER, title: "Refund issued: $20", link: "/profile?tab=gift_card" });
    expect(String(notices()[0].message)).toContain("It was left unused on a gift card you bought.");
    expect(String(notices()[0].message)).not.toMatch(/delet|closed|account/i);
    expect(finishes()).toHaveLength(1);
  });

  it("a notice that could not be written keeps the row, so the next run tells them; the money is not sent again", async () => {
    scenario.writeErrors.refund_notices = { message: "statement timeout", code: "57014" };
    testBuyer();
    await run([{ ...ROW, buyer_id: BUYER }]);
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
    expect(finishes()).toEqual([]);
  });

  it("another card's refund on the same payment is not this one's", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_other", status: "succeeded", metadata: { departed_gift_refund_id: "row-9" } }] });
    await run();
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
  });

  it("the bank no longer takes it: the team is told with the amount, and the row is theirs", async () => {
    stripeMock.refunds.create.mockRejectedValue(refusal(400, "StripeInvalidRequestError", "This charge is too old to be refunded."));
    const { body } = await run();
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatchObject({ severity: "critical", seed: true, oncePerDayKey: "departed-gift-refund:row-1" });
    expect(alerts()[0].message).toContain("$20.00");
    expect(alerts()[0].message).toContain("too old to be refunded");
    expect(finishes()).toEqual([expect.objectContaining({ p_id: "row-1", p_outcome: "needs_team" })]);
    expect(body).toMatchObject({ departed_gifts_refunded: 0, departed_gifts_for_team: 1 });
  });

  it("a refund Stripe made and the bank failed at once goes to the team too", async () => {
    stripeMock.refunds.create.mockResolvedValue({ id: "re_bad", status: "failed", failure_reason: "expired_or_canceled_card" });
    await run();
    expect(finishes()).toEqual([expect.objectContaining({ p_outcome: "needs_team", p_stripe_refund_id: "re_bad" })]);
    expect(alerts()[0].message).toContain("expired_or_canceled_card");
  });

  it.each([
    ["a timeout", refusal(0, "StripeConnectionError", "timeout")],
    ["a rate limit", refusal(429, "StripeRateLimitError", "slow down")],
    ["a bad key", refusal(401, "StripeAuthenticationError", "invalid key")],
  ])("%s is not a no: nothing is recorded, nobody is paged, the next run asks again", async (_what, e) => {
    stripeMock.refunds.create.mockRejectedValue(e);
    await run();
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
    expect(finishes()).toEqual([]);
    expect(alerts().filter((a) => /gift card/.test(a.title))).toEqual([]);
  });

  it("after five tries with no answer the team hears that it is waiting", async () => {
    stripeMock.refunds.create.mockRejectedValue(refusal(0, "StripeConnectionError", "timeout"));
    await run([{ ...ROW, tries: 5 }]);
    expect(alerts().map((a) => a.title)).toContain("A deleted account's gift card refund has no answer yet");
    expect(finishes()).toEqual([]);
  });

  it("an unreadable refund list sends nothing", async () => {
    stripeMock.refunds.list.mockRejectedValue(new Error("boom"));
    await run();
    expect(stripeMock.refunds.list).toHaveBeenCalledTimes(1);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(finishes()).toEqual([]);
  });

  it.each([["no payment", { payment_intent_id: null }], ["no checkout to say which Stripe it was", { checkout_session_id: null }]])("an old card with %s: never guessed, the team is told", async (_w, over) => {
    await run([{ ...ROW, ...over }]);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(finishes()).toEqual([expect.objectContaining({ p_outcome: "needs_team" })]);
  });

  it("one card's trouble does not stop the next", async () => {
    stripeMock.refunds.create.mockRejectedValueOnce(refusal(0, "StripeConnectionError", "timeout")).mockResolvedValue({ id: "re_2", status: "pending" });
    await run([ROW, { ...ROW, id: "row-2", gift_card_id: "gift-2" }]);
    expect(finishes()).toEqual([expect.objectContaining({ p_id: "row-2", p_outcome: "sent", p_stripe_refund_id: "re_2" })]);
  });

  it("before its migration is there, the rest of the run goes on", async () => {
    const { status } = await run({ __rpcError: { message: "Could not find the function", code: "PGRST202" } });
    expect(status).toBe(200);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });
});

describe("the webhook knows these refunds", () => {
  const send = async (event: Record<string, unknown>) => {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({ livemode: false, ...event });
    const fn = await loadEdgeFunction("stripe-webhook");
    return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  };
  const OURS = { id: "re_new", amount: 2000, status: "succeeded", metadata: { kind: "departed_gift_refund", departed_gift_refund_id: "row-1", gift_card_id: "gift-1" } };
  const charge = { id: "ch_gift", payment_intent: "pi_gift", amount: 10300, amount_refunded: 2000 };
  const giftReads = () => { scenario.reads.gift_cards = { rows: [{ id: "gift-0", amount: 100, status: "redeemed", payment_status: "paid", donor_id: null }] }; };

  it("its own refund: no revoke, no 'decide by hand' page", async () => {
    giftReads();
    stripeMock.refunds.list.mockResolvedValue({ data: [OURS] });
    expect((await send({ id: "evt_1", type: "charge.refunded", data: { object: charge } })).status).toBe(200);
    expect((scenario.rpcCalls ?? []).some((c) => c.name === "revoke_gift_card_for_refund")).toBe(false);
    expect(alerts()).toEqual([]);
  });

  it("a refund made by hand beside it still pages", async () => {
    giftReads();
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_hand", amount: 500, status: "succeeded", metadata: {} }, OURS] });
    await send({ id: "evt_2", type: "charge.refunded", data: { object: { ...charge, amount_refunded: 2500 } } });
    expect(alerts().some((a) => /PARTIALLY refunded/.test(a.title))).toBe(true);
  });

  it("the bank refuses it days later: the team is told and the row is theirs", async () => {
    const res = await send({ id: "evt_3", type: "charge.refund.updated", data: { object: { ...OURS, status: "failed", failure_reason: "lost_or_stolen_card", payment_intent: "pi_gift", charge: "ch_gift" } } });
    expect(res.status).toBe(200);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatchObject({ severity: "critical", seed: true });
    expect(alerts()[0].message).toContain("lost_or_stolen_card");
    expect(finishes()).toEqual([expect.objectContaining({ p_id: "row-1", p_outcome: "needs_team", p_stripe_refund_id: "re_new" })]);
    expect(scenario.writes.some((w) => w.table === "payment_refunds")).toBe(false);
  });
});
