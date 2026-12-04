/**
 * Fix queue 1203, packet Q4-27 (edge half): the ID check notices and the payout-setup warning.
 *
 * FTU-0749: "Verification under review" / "We couldn't auto-verify your ID" linked to /profile (no ID status there)
 * and went out on every requires_input. It now uses the sheet's words, opens the ID sheet (/home?verify_id=1), and is
 * sent only when this update moved the member INTO manual_review.
 * FTU-0747: "ID check done" / "You're all set" linked to /home, though a poster's refused offer still had to be sent
 * again. A member with an open posted job and no hire goes to /posts ("send your offer again"); everyone else /jobs.
 * FTU-1445: "Payout account needs attention" fired on any not-enabled account with requirements due, which is every
 * brand-new Express account mid-setup. It now waits for details_submitted, and says what Stripe wants in plain words.
 *
 * Runs the REAL function sources through the edge harness; Stripe and Supabase are doubled.
 *
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |         if (!(status === "manual_review" && wasManualReview)) { |         if (true) {
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |             link: "/home?verify_id=1", |             link: "/profile",
 * @mutate supabase/functions/stripe-idv-webhook/index.ts |           link: next.path, |           link: "/home",
 * @mutate supabase/functions/_shared/idCheckDoneNext.ts |     return (data?.length ?? 0) > 0 ? ID_CHECK_DONE_POSTS : ID_CHECK_DONE_JOBS; |     return ID_CHECK_DONE_JOBS;
 * @mutate supabase/functions/stripe-webhook/handlers/accountUpdated.ts |     account.details_submitted === true && |
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { giftCardEmails, resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";

type Notice = { user_id?: string; title?: string; message?: string; link?: string; type?: string };

const notices = (): Notice[] =>
  scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Notice[]);
const memberNotices = () => notices().filter((n) => n.user_id === "user-1");

async function idvFn(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_IDV_WEBHOOK_SECRET: "whsec_idv",
  });
  return loadEdgeFunction("stripe-idv-webhook");
}

async function deliverIdv(type: string, object: Record<string, unknown>) {
  const fn = await idvFn();
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({ id: `evt_${type}`, type, data: { object } });
  return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
}

describe("Q4-27 edge: ID check notices", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    scenario.writeSelectRows.profiles = [{ user_id: "user-1" }];
  });

  const requiresInput = () =>
    deliverIdv("identity.verification_session.requires_input", {
      id: "vs_rev1",
      metadata: { user_id: "user-1" },
      last_error: { code: "document_unverified_other", reason: "The document was invalid." },
    });

  it("FTU-0749: a member moved into review gets the sheet's words and a link that opens the ID sheet", async () => {
    scenario.reads.profiles = { rows: [{ idv_status: "pending" }] };
    const res = await requiresInput();
    expect(res.status).toBe(200);
    const mine = memberNotices();
    expect(mine, "inventory floor: the member notice was written").toHaveLength(1);
    expect(mine[0].title).toBe("Your ID check is with our team");
    expect(mine[0].message).toBe(
      "Stripe couldn't confirm it on its own, so a person on our team is checking it, usually within 24 hours. You can also try again with Stripe.",
    );
    expect(mine[0].message).not.toMatch(/auto-verify|—/);
    expect(mine[0].link).toBe("/home?verify_id=1");
  });

  it("FTU-0749: a member already with our team is not told again on a repeat requires_input", async () => {
    scenario.reads.profiles = { rows: [{ idv_status: "manual_review" }] };
    const res = await requiresInput();
    expect(res.status).toBe(200);
    // The status write still happens; only the repeat notice is held back.
    const upd = scenario.writes.find((w) => w.table === "profiles" && w.op === "update");
    expect((upd?.payload as { idv_status?: string }).idv_status).toBe("manual_review");
    expect(memberNotices()).toHaveLength(0);
  });

  async function verified() {
    stripeMock.identity.verificationSessions.retrieve.mockResolvedValue({
      id: "vs_ok1",
      verified_outputs: { first_name: "Ann", last_name: "Lee", dob: { year: 1990, month: 1, day: 2 } },
      last_verification_report: { document: {}, selfie: {} },
    });
    scenario.rpc.identity_fingerprint = "a".repeat(64);
    scenario.rpc.enforce_retained_ban = { banned: false };
    scenario.rpc.flag_possible_ban_evasion_by_identity = { flagged: false };
    return deliverIdv("identity.verification_session.verified", { id: "vs_ok1", metadata: { user_id: "user-1" } });
  }

  it("FTU-0747: a poster with an open job and no hire is sent to their posts to send the offer again", async () => {
    scenario.reads.jobs = { rows: [{ id: "job-1" }] };
    const res = await verified();
    expect(res.status).toBe(200);
    const done = memberNotices().find((n) => n.title === "ID check done");
    expect(done, "inventory floor: the verified notice was written").toBeTruthy();
    expect(done?.link).toBe("/posts");
    expect(done?.message).toBe("Your ID check is done. Open your posts to send your offer again.");
  });

  it("FTU-0747: anyone else is sent to their jobs, never /home", async () => {
    scenario.reads.jobs = { rows: [] };
    const res = await verified();
    expect(res.status).toBe(200);
    const done = memberNotices().find((n) => n.title === "ID check done");
    expect(done?.link).toBe("/jobs");
    expect(done?.message).toBe("Your ID check is done. You won't be asked again.");
  });
});

describe("Q4-27 edge: payout setup warning (FTU-1445)", () => {
  const USER_ID = "user-q1445";
  const ACCT = "acct_q1445";
  const NO_REQS = { currently_due: [], eventually_due: [], past_due: [], errors: [] };
  const restricted = (detailsSubmitted: boolean) => ({
    id: ACCT,
    charges_enabled: false,
    payouts_enabled: false,
    details_submitted: detailsSubmitted,
    capabilities: { transfers: "inactive" },
    requirements: { ...NO_REQS, currently_due: ["individual.verification.document"] },
  });

  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    });
    scenario.reads.profiles = {
      rows: [{
        user_id: USER_ID,
        full_name: "Q1445 Helpr",
        email_verified: true,
        stripe_identity_verified: false,
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }],
    };
    scenario.reads.notifications = { rows: [] };
  });

  async function deliver(account: Record<string, unknown>) {
    stripeMock.accounts.retrieve.mockResolvedValue(account);
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({ id: "evt_q1445", type: "account.updated", data: { object: account } });
    const fn = await loadEdgeFunction("stripe-webhook");
    return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  }

  it("FTU-1445: a newcomer still in Stripe's setup (details not submitted) gets no warning", async () => {
    const res = await deliver(restricted(false));
    expect(res.status).toBe(200);
    expect(notices().map((n) => n.title)).not.toContain("Payout account needs attention");
  });

  it("FTU-1445: once details are in and Stripe wants more, one plain warning goes out", async () => {
    const res = await deliver(restricted(true));
    expect(res.status).toBe(200);
    const warn = notices().filter((n) => n.title === "Payout account needs attention");
    expect(warn, "inventory floor: the warning was written").toHaveLength(1);
    expect(warn[0].message).toBe(
      "Stripe needs a few more details before your pay can be sent. Open Money to finish. It takes a few minutes.",
    );
    expect(warn[0].message).not.toMatch(/continue receiving/);
    expect(warn[0].link).toBe("/profile?tab=payment");
  });
});

// FTU-0680: the sender can resend the claim email of a gift nobody has claimed yet.
// @mutate supabase/functions/claim-gift-card/index.ts |       if (!g \|\| g.donor_id !== user.id) return json(404, { error: "We couldn't find that gift." }); |       if (!g) return json(404, { error: "We couldn't find that gift." });
// @mutate supabase/functions/claim-gift-card/index.ts |       if ((recent?.length ?? 0) > 0) { |       if (false) {
// @mutate supabase/functions/claim-gift-card/index.ts |       if (g.recipient_id) return json(409, { error: "This gift was already claimed." }); |
describe("Q4-27 edge: resend a gift's claim email (FTU-0680)", () => {
  const GIFT = {
    id: "gift-1", donor_id: "donor-1", recipient_id: null, recipient_email: "friend@gmail.com", amount: 25,
    status: "sent", payment_status: "paid", message: "Happy birthday", claim_token: "tok-1", expires_at: null,
    occasion: "birthday", design_id: "bday_confetti",
  };

  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      SUPABASE_ANON_KEY: "anon-key",
    });
    scenario.authUser = { id: "donor-1", email: "donor@gmail.com", email_confirmed_at: "2026-11-01T00:00:00Z" };
    scenario.reads.profiles = { rows: [{ full_name: "Paul Broussard" }] };
    scenario.reads.email_send_log = { rows: [] };
  });

  async function resend(gift: Record<string, unknown> | null) {
    scenario.reads.gift_cards = { rows: gift ? [gift] : [] };
    const fn = await loadEdgeFunction("claim-gift-card");
    return fn.fetch(fn.request({
      body: { action: "resend", gift_id: "gift-1" },
      headers: { authorization: "Bearer user-jwt", "content-type": "application/json" },
    }));
  }

  it("FTU-0680: the donor re-sends an unclaimed gift's email, same token and address", async () => {
    const res = await resend(GIFT);
    expect(res.status).toBe(200);
    expect(giftCardEmails, "inventory floor: one email queued").toHaveLength(1);
    expect(giftCardEmails[0]).toMatchObject({
      recipientEmail: "friend@gmail.com", claimToken: "tok-1", amountCents: 2500, donorName: "Paul B.",
      occasion: "birthday", designId: "bday_confetti",
    });
  });

  it("FTU-0680: nobody but the donor can resend it", async () => {
    const res = await resend({ ...GIFT, donor_id: "someone-else" });
    expect(res.status).toBe(404);
    expect(giftCardEmails).toHaveLength(0);
  });

  it("FTU-0680: a claimed gift has nothing to resend", async () => {
    const res = await resend({ ...GIFT, recipient_id: "friend-1" });
    expect(res.status).toBe(409);
    expect(giftCardEmails).toHaveLength(0);
  });

  it("FTU-0680: at most once an hour", async () => {
    scenario.reads.email_send_log = { rows: [{ id: "log-1" }] };
    const res = await resend(GIFT);
    expect(res.status).toBe(429);
    expect(giftCardEmails).toHaveLength(0);
  });
});
