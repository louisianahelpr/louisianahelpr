/**
 * Fix queue 1203, packet Q2-04, FTU-0609 (with SHO-478): the delete dialog asks delete-own-account first, read-only,
 * when step 1 opens (`{ check: true }`), so a member who can't delete learns it before typing DELETE and proving who
 * they are. Run through the real handler in the edge harness:
 *   - the check needs no confirmation phrase and no fresh sign-in, and answers the same 409 { error, code, side };
 *   - it writes nothing (no unpaid page closed, nothing purged, no auth row deleted) and answers 200 { ok: true }
 *     when nothing blocks;
 *   - it does not count unpaid Shops pages ('awaiting_hold'), which the delete closes first;
 *   - it has its own rate-limit bucket, so opening the dialog never spends the three deletes;
 *   - the delete path is unchanged: the phrase and the fresh sign-in are still required.
 * Q2-04 review: a shop still owed a payout answers its own code, 'shop_payout'.
 *
 * Red before (this branch at 969524fd2b): the check was a delete without a phrase (400 "Invalid confirmation"), and
 * the payout answered code 'shops' with no side.
 *
 * @mutate supabase/functions/delete-own-account/index.ts |     if (checkOnly) {\n      return new Response(JSON.stringify({ ok: true, holdings: holding.holdings }), { |     if (false) {\n      return new Response(JSON.stringify({ ok: true, holdings: holding.holdings }), {
 * @mutate supabase/functions/delete-own-account/index.ts |     if (!checkOnly && confirmation !== "DELETE MY ACCOUNT") { |     if (confirmation !== "DELETE MY ACCOUNT") {
 * @mutate supabase/functions/delete-own-account/index.ts |     const pages = checkOnly ? { ok: true } : await closeUnpaidShopPages(supabaseAdmin, user.id); |     const pages = await closeUnpaidShopPages(supabaseAdmin, user.id);
 * @mutate supabase/functions/delete-own-account/index.ts | { countUnpaidShopPages: !checkOnly } | { countUnpaidShopPages: true }
 * @mutate supabase/functions/delete-own-account/index.ts |     ? { windowMs: 300_000, maxRequests: 20, keyPrefix: "delete-own-account-check" } |     ? { windowMs: 300_000, maxRequests: 3, keyPrefix: "delete-own-account" }
 * @mutate supabase/functions/_shared/accountPurge.ts | detail: `shop payout ${owed.data[0].id}`, reason: "shop_payout" }; | detail: `shop payout ${owed.data[0].id}`, reason: "shops" };
 *
 * Q2-04 review round 2 (FTU-0609): every job, series and held Declutter refusal says the member's side, so the dialog
 * opens Posted or Working, Buying or Selling. Red on 092373d645 (body.side was undefined for each), measured by
 * running this file there.
 * @mutate supabase/functions/_shared/accountPurge.ts | reason: "job", side: direct.data[0].customer_id === userId ? "poster" : "worker" }; | reason: "job" };
 * @mutate supabase/functions/_shared/accountPurge.ts | reason: "job", side: "worker" }; | reason: "job" };
 * @mutate supabase/functions/_shared/accountPurge.ts | reason: "series", side: "worker" }; | reason: "series" };
 * @mutate supabase/functions/_shared/accountPurge.ts | side: held.buyer_id === userId ? "buyer" : "seller", | side: "buyer",
 * @mutate supabase/functions/delete-own-account/index.ts |           ...(active.side ? { side: active.side } : {}), |           ...{},
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { rateLimitCalls, resetSharedMocks } from "./mocks/shared";

const ME = "11111111-1111-4111-8111-111111111111";

/** A token whose newest proof of identity is `age` seconds old. */
function token(age: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256" })}.${b64({ sub: ME, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - age }] })}.sig`;
}

async function call(body: Record<string, unknown>, age = 3600) {
  const fn = await loadEdgeFunction("delete-own-account");
  const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${token(age)}` }, body }));
  return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

const shopOrderReads = () => scenario.readQueries.filter((q) => q.table === "shop_orders");

describe("FTU-0609: delete-own-account { check: true } is a read-only refusal check", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    rateLimitCalls.length = 0;
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service" });
    scenario.authUser = { id: ME, email: "member@example.com" };
  });

  it("FTU-0609: an open job refuses with the same 409 and code, with no phrase and a sign-in an hour old", async () => {
    scenario.reads.jobs = { rows: [{ id: "j1" }] };
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(409);
    expect(body.code).toBe("job");
    expect(typeof body.error).toBe("string");
    expect(scenario.writes).toEqual([]);
  });

  it("FTU-0609: a shop order in progress answers code 'shops' and the member's side", async () => {
    scenario.reads.shop_orders = { rows: [{ id: "o1", seller_id: ME }] };
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(409);
    expect(body).toMatchObject({ code: "shops", side: "seller" });
  });

  it("Q2-04 review (SHO-478): a shop still owed a payout answers its own code, 'shop_payout', with its own sentence", async () => {
    scenario.reads.shop_payouts = { rows: [{ id: "p1" }] };
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(409);
    expect(body.code).toBe("shop_payout");
    expect(body.error).toBe("Your shop is still owed a payout for an order. Set up or fix payouts in Settings so we can send it, or contact support if it's being looked at. You can delete your account once it's paid.");
  });

  it("FTU-0609 (review 2): an open job says the member's side: poster when they posted it, worker when they are its Helpr", async () => {
    scenario.reads.jobs = { rows: [{ id: "j1", customer_id: ME }] };
    expect((await call({ check: true })).body).toMatchObject({ code: "job", side: "poster" });
    resetSupabaseMock();
    scenario.authUser = { id: ME, email: "member@example.com" };
    scenario.reads.jobs = { rows: [{ id: "j1", customer_id: "22222222-2222-4222-8222-222222222222" }] };
    expect((await call({ check: true })).body).toMatchObject({ code: "job", side: "worker" });
  });

  it("FTU-0609 (review 2): a Helpr on a group job's roster, and a Helpr holding dates on a series, are workers", async () => {
    // The direct read (id, customer_id), the posted-series read and the chargeback reads find nothing.
    const onlyLive = (id: string) => ({
      rows: [{ id }],
      selectOverrides: [{ includes: "customer_id", result: { rows: [] } }, { includes: "recurrence_days", result: { rows: [] } }],
      eqOverrides: [{ column: "payment_status", value: "chargeback", result: { rows: [] } }],
    });
    scenario.reads.jobs = onlyLive("g1");
    scenario.reads.group_job_helpers = { rows: [{ job_id: "g1" }], selectOverrides: [{ includes: "jobs!inner", result: { rows: [] } }] };
    expect((await call({ check: true })).body).toMatchObject({ code: "job", side: "worker" });
    resetSupabaseMock();
    scenario.authUser = { id: ME, email: "member@example.com" };
    scenario.reads.jobs = onlyLive("s1");
    scenario.reads.series_visit_holds = { rows: [{ parent_job_id: "s1" }] };
    expect((await call({ check: true })).body).toMatchObject({ code: "series", side: "worker" });
  });

  it("FTU-0609 (review 2): Declutter money held says buyer or seller", async () => {
    const held = (buyer: string) => ({ rows: [], selectOverrides: [{ includes: "declutter_orders!inner(status)", result: { rows: [{ id: "c1", buyer_id: buyer }] } }] });
    scenario.reads.declutter_cart_items = held(ME);
    expect((await call({ check: true })).body).toMatchObject({ code: "declutter_held", side: "buyer" });
    resetSupabaseMock();
    scenario.authUser = { id: ME, email: "member@example.com" };
    scenario.reads.declutter_cart_items = held("22222222-2222-4222-8222-222222222222");
    expect((await call({ check: true })).body).toMatchObject({ code: "declutter_held", side: "seller" });
  });

  it("FTU-0609: nothing blocks: 200 { ok: true }, and nothing is written, closed, purged or deleted", async () => {
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(200);
    // SET-01: with what the account holds, none here.
    expect(body).toEqual({ ok: true, holdings: { gift_cents: 0, referral_cents: 0, open_posts: 0, live_listings: 0, boosts: 0 } });
    expect(scenario.writes).toEqual([]);
    expect((scenario.rpcCalls ?? []).map((c) => c.name)).not.toContain("purge_account");
  });

  it("FTU-0609: the check skips unpaid Shops pages ('awaiting_hold'); the delete still closes them first and counts every open status", async () => {
    await call({ check: true });
    const checkRead = shopOrderReads().find((q) => q.filters.some((f) => f.op === "in" && f.column === "status"));
    const checkStatuses = checkRead?.filters.find((f) => f.op === "in" && f.column === "status")?.value;
    expect(checkStatuses).toEqual(["held", "accepted"]);

    resetSupabaseMock();
    scenario.authUser = { id: ME, email: "member@example.com" };
    await call({ confirmation: "DELETE MY ACCOUNT" }, 5);
    expect(scenario.writes.filter((w) => w.table === "shop_orders" && w.op === "update")).toHaveLength(1);
    const deleteRead = shopOrderReads().find((q) => q.filters.some((f) => f.op === "in" && f.column === "status"));
    expect(deleteRead?.filters.find((f) => f.op === "in" && f.column === "status")?.value).toEqual(["awaiting_hold", "held", "accepted"]);
  });

  it("FTU-0609: the check has its own rate-limit bucket; the delete keeps three per five minutes", async () => {
    await call({ check: true });
    expect(rateLimitCalls[rateLimitCalls.length - 1]).toMatchObject({ keyPrefix: "delete-own-account-check", maxRequests: 20, windowMs: 300_000 });
    await call({ confirmation: "DELETE MY ACCOUNT" }, 5);
    expect(rateLimitCalls[rateLimitCalls.length - 1]).toMatchObject({ keyPrefix: "delete-own-account", maxRequests: 3, windowMs: 300_000 });
  });

  it("FTU-0609: the delete itself still needs the phrase and a fresh sign-in", async () => {
    const noPhrase = await call({}, 5);
    expect(noPhrase.res.status).toBe(400);
    const stale = await call({ confirmation: "DELETE MY ACCOUNT" }, 3600);
    expect(stale.res.status).toBe(403);
    expect(stale.body.code).toBe("reauth_required");
    // `check` must be exactly true: a truthy string is a delete request, held to the same rules.
    const truthy = await call({ check: "yes", confirmation: "DELETE MY ACCOUNT" }, 3600);
    expect(truthy.res.status).toBe(403);
  });
});
