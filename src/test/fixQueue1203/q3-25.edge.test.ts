/**
 * Fix queue 1203, packet Q3-25 (money), edge half, on the REAL functions through the edge harness.
 *
 * Red before (origin/train/ftux-1203 53907940df):
 *   FTU-1341  create-gift-card-checkout put the recipient's email in the Stripe line item ("... credit for
 *             jane.private@gmail.com ..."), shown on the checkout page and the receipt, even for a member picked by name.
 *   FTU-0663  the pre-registered gift row had no name for a picked member, so the sender's list fell back to the email.
 *   FTU-0417  backing out of the tip page landed on a bare /posts ("Needs you"), never the job. (Its success half,
 *             /posts?tipped=<job>&tip_to=<Helpr> read by useTipReturn, landed earlier as JOB-366.)
 *
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |       ? `A ${exactDollars(amountCents)} Louisiana Helpr gift card for ${recipientLabel}` |       ? `A ${exactDollars(amountCents)} Louisiana Helpr credit for ${recipientEmail}.`
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |         recipient_label: recipientLabel, |         recipient_label: null,
 * @mutate supabase/functions/create-gift-card-checkout/index.ts |         recipient_email_typed: !recipientIdRaw, |         recipient_email_typed: true,
 * @mutate supabase/functions/create-payment/index.ts |           cancel_url: buildRedirectUrl(`/posts?job=${jobId}`, isNative), |           cancel_url: buildRedirectUrl(`/posts`, isNative),
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const BUYER = "33333333-3333-4333-8333-333333333333";
const RECIPIENT = "44444444-4444-4444-8444-444444444444";
const PRIVATE_EMAIL = "jane.private@gmail.com";

function env() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_real_money",
    STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
  });
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
  resetSupabaseMock();
  resetSharedMocks();
});

async function buyGift(body: Record<string, unknown>) {
  env();
  scenario.authUser = { id: BUYER, email: "buyer@example.com" };
  scenario.rpc.feature_enabled_for_user = false;
  scenario.adminUsers = { [RECIPIENT]: { email: PRIVATE_EMAIL, email_confirmed_at: "2026-01-01T00:00:00Z" } };
  scenario.reads.profiles = { rows: [{ user_id: RECIPIENT, full_name: "Jane Doe" }] };
  scenario.reads.gift_cards = { rows: [{ id: "gift_1" }], selectOverrides: [{ includes: "stripe_session_id", result: { rows: [] } }] };
  stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_live_gift1", status: "open", url: "https://checkout.stripe.test/gift1" });
  stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_gift1", status: "open" });
  const fn = await loadEdgeFunction("create-gift-card-checkout");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer jwt" }, body: { amount: 25, ...body } }));
  const params = stripeMock.checkout.sessions.create.mock.calls[0]?.[0] as Record<string, any> | undefined;
  const insert = scenario.writes.find((w) => w.table === "gift_cards" && w.op === "insert")?.payload as Record<string, unknown> | undefined;
  return { status: res.status, params, insert };
}

describe("FTU-1341 / FTU-0663: a member picked by name never shows the sender their email", () => {
  it("FTU-1341: picked by name: the Stripe line item names First L. and never the email", async () => {
    const { status, params } = await buyGift({ recipient_id: RECIPIENT });
    expect(status).toBe(200);
    const description = params?.line_items[0].price_data.product_data.description as string;
    expect(description).toBe("A $25 Louisiana Helpr gift card for Jane D.");
    expect(JSON.stringify(params?.line_items)).not.toContain(PRIVATE_EMAIL);
  });

  it("FTU-0663: picked by name: the gift row carries the label the sender's list shows", async () => {
    const { insert } = await buyGift({ recipient_id: RECIPIENT });
    expect(insert?.recipient_label).toBe("Jane D.");
    // The claim email still has to reach the member, so the row keeps their address for the server.
    expect(insert?.recipient_email).toBe(PRIVATE_EMAIL);
    // Round 2: never marked typed, so get_my_sent_gift_cards hands the sender no address for it.
    expect(insert?.recipient_email_typed).toBe(false);
  });

  it("FTU-1341: a typed email: no address in the line item either, and no label", async () => {
    const { status, params, insert } = await buyGift({ recipient_email: PRIVATE_EMAIL });
    expect(status).toBe(200);
    expect(params?.line_items[0].price_data.product_data.description).toBe("A $25 Louisiana Helpr gift card");
    expect(insert?.recipient_label).toBeNull();
    // Round 2: the one case the sender's list may show the address: the sender typed it.
    expect(insert?.recipient_email_typed).toBe(true);
  });
});

describe("FTU-0417: the tip page always comes back to the job", () => {
  const POSTER = { id: "poster-1", email: "poster@test.com" };
  const HELPER = "helper-1";

  it("FTU-0417: paying returns to the job with the tip named; backing out reopens that job, not Needs you", async () => {
    env();
    scenario.authUser = POSTER;
    stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER, status: "completed", title: "Mow lawn" }] };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
    scenario.reads.tips = { rows: [], selectOverrides: [{ includes: "created_at", result: { rows: [] } }] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_tip", url: "https://checkout.stripe.test/tip" });
    const fn = await loadEdgeFunction("create-payment");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer t" }, body: { action: "tip", jobId: "job-1", amount: 15 } }));
    expect(res.status).toBe(200);
    const args = stripeMock.checkout.sessions.create.mock.calls[0][0] as { success_url: string; cancel_url: string };
    const ok = new URL(args.success_url);
    expect(ok.pathname).toBe("/posts");
    expect(ok.searchParams.get("tipped")).toBe("job-1");
    const back = new URL(args.cancel_url);
    expect(back.pathname).toBe("/posts");
    expect(back.searchParams.get("job")).toBe("job-1");
  });
});
