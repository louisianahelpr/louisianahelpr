/**
 * Fix queue 1203, packet Q4-32, DEC-279 (the edge side): after declutter-money sent and RECORDED a manager's share of
 * a sale (declutter_manager_payout_executed), nothing told the manager: no email and no bell notice (the seller is
 * emailed "Your payout is on its way"). Now the manager gets "Your share is on its way" by email (in their language)
 * and a bell notice that opens Money > Earned, where the share is listed. A failed or unrecorded send tells them nothing.
 *
 * Runs the REAL function source through the edge harness; Stripe and Supabase are doubled (Stripe is LIVE on prod:
 * nothing here reaches it).
 *
 * @mutate supabase/functions/declutter-money/index.ts |       await emailSeller(admin, p.manager_id, p.order_id, "manager_share_sent", p.amount_cents, |       void (admin, p.manager_id, p.order_id, "manager_share_sent", p.amount_cents,
 * @mutate supabase/functions/declutter-money/index.ts |        const { error: noticeErr } = await admin.rpc("declutter_notify", { |        const { error: noticeErr } = await admin.rpc("declutter_notify_off", {
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |      title: subject, message: body, path: kind === "manager_share_sent" ? "/profile?tab=earnings" : "/declutter?tab=selling", |      title: subject, message: body, path: "/declutter?tab=selling",
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |        subject: "Su parte va en camino", |        subject: "Your share is on its way",
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { emailRenders, queuedEmails, resetEmailMocks } from "../edge/mocks/email";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";

const BUYER = "0000000f-0000-4000-8000-000000000001";
const SELLER = "0000000f-0000-4000-8000-000000000002";
const MANAGER = "0000000f-0000-4000-8000-000000000003";
const ORDER = "0000000f-0000-4000-8000-0000000000aa";
const MPAYOUT = "0000000f-0000-4000-8000-0000000000dd";

const managerRow = (o: Record<string, unknown> = {}) => ({
  payout_id: MPAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, manager_id: MANAGER, amount_cents: 800,
  stripe_account_id: "acct_manager1", payment_intent_id: "pi_order1", attempts: 0, refunds_recorded_cents: 0, ...o,
});
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const managerEmails = () => queuedEmails.filter((e: any) => e.templateName === "declutter_manager_share_sent") as Array<Record<string, string>>;
type Render = { type: { name: string }; props: Record<string, string> };

async function run(managerPayouts: unknown[], recorded: boolean | "error" = true) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter", STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
  });
  scenario.rpc.declutter_payouts_due = [];
  scenario.rpc.declutter_manager_payouts_due = managerPayouts;
  scenario.rpc.declutter_refunds_due = [];
  scenario.rpc.helpr_task_payouts_due = [];
  scenario.rpc.declutter_delivery_refunds_due = [];
  scenario.rpc.declutter_order_items_named = '"Lamp"';
  scenario.rpc.declutter_manager_payout_executed = (a: { p_succeeded?: boolean }) =>
    (recorded === "error" ? { __rpcError: { message: "db down" } } : a?.p_succeeded ? "succeeded" : "failed");
  const fn = await loadEdgeFunction("declutter-money");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
  return res.status;
}

const managerProfile = (lang: string | null) => ({
  rows: [{ user_id: BUYER, email: "buyer@example.test" }],
  eqOverrides: [{ column: "user_id", value: MANAGER, result: { rows: [{ user_id: MANAGER, email: "manager@example.test", full_name: "Dana Manager", language: lang, ban_status: null, auto_suspended_until: null }] } }],
});

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.ban_settlement_queue = { rows: [] };
  scenario.reads.payout_holds = { rows: [] };
  scenario.reads.profiles = managerProfile(null);
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount_refunded: 0, disputed: false },
  });
  stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: false });
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_mgr1", destination: "acct_manager1" });
  stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_manager1", capabilities: { transfers: "active" }, payouts_enabled: true });
});

describe("DEC-279: the manager is told when their share is sent", () => {
  it("DEC-279: a recorded share emails the MANAGER \"Your share is on its way\" with the amount, opening Money", async () => {
    expect(await run([managerRow()])).toBe(200);
    const sent = managerEmails();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("manager@example.test");
    expect(sent[0].subject).toBe("Your share is on its way");
    const r = (emailRenders as Render[]).find((e) => e.props.title === "Your share is on its way");
    expect(r?.type.name).toBe("NotificationEmail");
    expect(r?.props.message).toMatch(/^Your \$8\.00 for helping sell "Lamp" was sent to your Stripe account\./);
    expect(r?.props.actionUrl).toMatch(/\/profile\?tab=earnings$/);
    expect(r?.props.actionLabel).toBe("Open Money");
    expect(JSON.stringify({ sent: sent[0], message: r?.props.message })).not.toMatch(/fee|%|—/i);
  });

  it("DEC-279: and a bell notice to the manager, type payment, opening Money > Earned, with the seller as the other party", async () => {
    await run([managerRow()]);
    const notices = rpcs("declutter_notify").map((c) => c.args as Record<string, unknown>);
    expect(notices).toEqual([{
      p_user: MANAGER, p_type: "payment", p_title: "Your share was sent",
      p_message: "Your $8.00 share of a sale you helped with was sent to your Stripe account. It shows in Money.",
      p_link: "/profile?tab=earnings", p_other: SELLER,
    }]);
    // The bell and push read it in Spanish for a Spanish member (noticeEs NOTICE_SHAPES).
    expect(noticeInSpanish(String(notices[0].p_title))).toBe("Se envió su parte");
    expect(noticeInSpanish(String(notices[0].p_message))).toBe("Su parte de $8.00 de una venta en la que ayudó se envió a su cuenta de Stripe. Aparece en Dinero.");
  });

  it("DEC-279: a Spanish manager's email is in Spanish", async () => {
    scenario.reads.profiles = managerProfile("es");
    await run([managerRow()]);
    expect(managerEmails().map((e) => e.subject)).toEqual(["Su parte va en camino"]);
    const r = (emailRenders as Render[]).find((e) => e.props.title === "Su parte va en camino");
    expect(r?.props.message).toMatch(/^Enviamos a su cuenta de Stripe sus \$8\.00 por ayudar a vender "Lamp"\./);
    expect(r?.props.actionLabel).toBe("Abrir Dinero");
  });

  it("DEC-279: a failed send, or one that could not be recorded, tells the manager nothing", async () => {
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("card_declined"), { type: "StripeCardError" }));
    await run([managerRow()]);
    expect(managerEmails()).toHaveLength(0);
    expect(rpcs("declutter_notify")).toHaveLength(0);

    resetEmailMocks();
    resetSupabaseMock();
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.ban_settlement_queue = { rows: [] };
    scenario.reads.payout_holds = { rows: [] };
    scenario.reads.profiles = managerProfile(null);
    stripeMock.transfers.create.mockResolvedValue({ id: "tr_mgr1", destination: "acct_manager1" });
    await run([managerRow()], "error");
    expect(managerEmails()).toHaveLength(0);
    expect(rpcs("declutter_notify")).toHaveLength(0);
  });
});
