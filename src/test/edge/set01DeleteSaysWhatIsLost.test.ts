/**
 * SET-01 (settings audit 12-27): deleting an account closed unspent gift cards for good and nothing said so. Run through
 * the real handlers in the edge harness: the read-only check answers what the account holds, and the delete refuses
 * (409 money_lost, nothing erased) until the person agrees to lose at least that much.
 *
 * Owner 2026-12-30 (question 1): gift card money goes back to whoever bought the card (departedGiftRefunds.test.ts), so it
 * is answered and never blocks. The agreement is for the referral bonus, which really is lost.
 *
 * Red before (origin/main 06372e872f): the check answered { ok: true } and the delete went straight to the purge.
 *
 * @mutate supabase/functions/delete-own-account/index.ts |     if (!lossAccepted(holding.holdings, body.accepted_loss_cents)) { |     if (false) {
 * @mutate supabase/functions/admin-delete-user/index.ts |     if (!lossAccepted(holding.holdings, acceptedLoss)) { |     if (false) {
 * @mutate supabase/functions/delete-own-account/index.ts |     if (!holding.ok) { |     if (false) {
 * @mutate supabase/functions/_shared/accountHoldings.ts | && accepted >= lost); | );
 * @mutate supabase/functions/_shared/accountHoldings.ts | => h.referral_cents; | => h.gift_cents + h.referral_cents;
 * @mutate supabase/functions/_shared/accountHoldings.ts | .eq("payment_status", "paid").in("status", UNSPENT_GIFT_STATUSES) | .in("status", UNSPENT_GIFT_STATUSES)
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";

function token(): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ sub: ME, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] })}.sig`;
}

async function call(body: Record<string, unknown>, name = "delete-own-account") {
  const fn = await loadEdgeFunction(name);
  const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${token()}` }, body }));
  return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
const del = (more: Record<string, unknown> = {}) => call({ confirmation: "DELETE MY ACCOUNT", ...more });
/** The purge started: reading the member's own message attachments is its first step after the checks. */
const purged = () => scenario.readQueries.some((q) => q.table === "messages");

beforeEach(() => {
  resetEnv();
  resetSupabaseMock();
  resetSharedMocks();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service" });
  scenario.authUser = { id: ME, email: "member@example.com" };
});

describe("SET-01: delete-own-account says what is lost and waits for a yes", () => {
  it("the read-only check answers the exact money, posts, listings and boosts", async () => {
    scenario.reads.gift_cards = { rows: [{ id: "g1", amount: "40.10" }, { id: "g2", amount: 15.2 }] };
    scenario.reads.referral_credits = { rows: [{ id: "r1", amount: 5 }] };
    const later = new Date(Date.now() + 3_600_000).toISOString();
    scenario.reads.jobs = { rows: [], selectOverrides: [{ includes: "boost_expires_at", result: { rows: [{ id: "j1", boost_expires_at: later }, { id: "j2", boost_expires_at: null }] } }] };
    scenario.reads.declutter_items = { rows: [{ id: "i1", bumped_until: "2020-01-01T00:00:00Z" }] };
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, holdings: { gift_cents: 5530, referral_cents: 500, open_posts: 2, live_listings: 1, boosts: 1 } });
    const q = scenario.readQueries.find((r) => r.table === "gift_cards");
    expect(q?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "recipient_id", value: ME }),
      expect.objectContaining({ op: "eq", column: "payment_status", value: "paid" }),
    ]));
  });

  it("gift card money never blocks: it goes back to its buyer", async () => {
    scenario.reads.gift_cards = { rows: [{ id: "g1", amount: 1656.08 }] };
    expect((await del()).body.code).not.toBe("money_lost");
    expect(purged()).toBe(true);
  });

  it("a delete with a referral bonus and no yes is refused with the amount, and nothing is erased", async () => {
    scenario.reads.gift_cards = { rows: [{ id: "g1", amount: 40 }] };
    scenario.reads.referral_credits = { rows: [{ id: "r1", amount: 1656.08 }] };
    const { res, body } = await del();
    expect(res.status).toBe(409);
    expect(body.code).toBe("money_lost");
    expect(body.error).toContain("$1,656.08 in referral bonuses");
    expect(body.error).not.toContain("gift");
    expect(body.holdings).toMatchObject({ gift_cents: 4000, referral_cents: 165608 });
    expect(purged()).toBe(false);
  });

  it("a yes to less than is there now (a bonus earned since) asks again; a yes to all of it goes on to the purge", async () => {
    scenario.reads.referral_credits = { rows: [{ id: "r1", amount: 40 }] };
    expect((await del({ accepted_loss_cents: 3999 })).body.code).toBe("money_lost");
    expect((await del({ accepted_loss_cents: "4000" })).body.code).toBe("money_lost");
    expect(purged()).toBe(false);
    expect((await del({ accepted_loss_cents: 4000 })).body.code).not.toBe("money_lost");
    expect(purged()).toBe(true);
  });

  it("no money: the delete goes on as before", async () => {
    expect((await del()).body.code).not.toBe("money_lost");
    expect(purged()).toBe(true);
  });

  it.each(["gift_cards", "referral_credits"])("a failed %s read fails closed", async (table) => {
    scenario.reads[table] = { error: { code: "57014", message: "statement timeout" } };
    const { res, body } = await del({ accepted_loss_cents: 999999 });
    expect(res.status).toBe(500);
    expect(body.error).toBe("Couldn't verify account state. Please try again.");
    expect(purged()).toBe(false);
  });
});

describe("SET-01: an admin deleting a member is asked the same way", () => {
  it("refuses with the amount, then goes on once it is agreed to", async () => {
    scenario.rpc.has_role = true;
    scenario.reads.profiles = { rows: [{ full_name: "Test Member", email: "member@example.com", ban_status: null }] };
    scenario.reads.gift_cards = { rows: [{ id: "g1", amount: 70 }] };
    scenario.reads.referral_credits = { rows: [{ id: "r1", amount: 25 }] };
    const first = await call({ userId: THEM, reason: "asked us to" }, "admin-delete-user");
    expect(first.res.status).toBe(409);
    expect(first.body).toMatchObject({ code: "money_lost", lost_cents: 2500 });
    expect(purged()).toBe(false);
    await call({ userId: THEM, reason: "asked us to", accepted_loss_cents: 2500 }, "admin-delete-user");
    expect(purged()).toBe(true);
  });
});
