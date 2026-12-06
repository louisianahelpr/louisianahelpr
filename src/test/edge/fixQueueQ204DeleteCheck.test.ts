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
 * @mutate supabase/functions/delete-own-account/index.ts |     if (checkOnly) {\n      return new Response(JSON.stringify({ ok: true }), { |     if (false) {\n      return new Response(JSON.stringify({ ok: true }), {
 * @mutate supabase/functions/delete-own-account/index.ts |     if (!checkOnly && confirmation !== "DELETE MY ACCOUNT") { |     if (confirmation !== "DELETE MY ACCOUNT") {
 * @mutate supabase/functions/delete-own-account/index.ts |     const pages = checkOnly ? { ok: true } : await closeUnpaidShopPages(supabaseAdmin, user.id); |     const pages = await closeUnpaidShopPages(supabaseAdmin, user.id);
 * @mutate supabase/functions/delete-own-account/index.ts | { countUnpaidShopPages: !checkOnly } | { countUnpaidShopPages: true }
 * @mutate supabase/functions/delete-own-account/index.ts |     ? { windowMs: 300_000, maxRequests: 20, keyPrefix: "delete-own-account-check" } |     ? { windowMs: 300_000, maxRequests: 3, keyPrefix: "delete-own-account" }
 * @mutate supabase/functions/_shared/accountPurge.ts | detail: `shop payout ${owed.data[0].id}`, reason: "shop_payout" }; | detail: `shop payout ${owed.data[0].id}`, reason: "shops" };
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
    expect(body.error).toBe("Your shop is still owed a payout for an order. You can delete your account once it's paid.");
  });

  it("FTU-0609: nothing blocks: 200 { ok: true }, and nothing is written, closed, purged or deleted", async () => {
    const { res, body } = await call({ check: true });
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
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
    expect(rateLimitCalls.at(-1)).toMatchObject({ keyPrefix: "delete-own-account-check", maxRequests: 20, windowMs: 300_000 });
    await call({ confirmation: "DELETE MY ACCOUNT" }, 5);
    expect(rateLimitCalls.at(-1)).toMatchObject({ keyPrefix: "delete-own-account", maxRequests: 3, windowMs: 300_000 });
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
