/**
 * DEC-296 (owner Q21 pick A, 2026-12-15): a member who only sells on Declutter or Shops, with no Helpr work, gets a
 * `currently_due` Account Link (what Stripe needs now). Anyone with Helpr work, anyone with no selling rows, and any
 * doubtful read keep the owner's 2026-10-05 rule: everything up front (`eventually_due` + future requirements).
 *
 * Runs the REAL stripe-connect source through the edge harness (Stripe and Supabase are doubled).
 *
 * @mutate supabase/functions/_shared/connectCollection.ts | return sells === true ? SELLER_ONLY_COLLECTION : FULL_COLLECTION; | return SELLER_ONLY_COLLECTION;
 * @mutate supabase/functions/_shared/connectCollection.ts | if (helprWork !== false) return FULL_COLLECTION; | if (helprWork === true) return FULL_COLLECTION;
 * @mutate supabase/functions/_shared/connectCollection.ts | if (r.error \|\| !Array.isArray(r.data)) return null; | if (!Array.isArray(r.data)) continue;
 * @mutate supabase/functions/stripe-connect/index.ts | const collectionOptions = (_collect?: string) => connectCollectionFor(supabaseAdmin, user.id); | const collectionOptions = (_collect?: string) => Promise.resolve({ fields: "currently_due" as const });
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { FULL_COLLECTION, HELPR_WORK_SOURCES, SELLER_ONLY_COLLECTION, SELLER_SOURCES } from "../../../supabase/functions/_shared/connectCollection";

const REAL = { id: "55555555-5555-4555-8555-555555555555", email: "seller@example.test" };
const ACCT = "acct_seller_only";
const RETURN_URL = "https://louisianahelpr.com/profile";

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-connect");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body }));
}
const linkOptions = () => stripeMock.accountLinks.create.mock.calls.map((c) => (c[0] as { collection_options?: unknown }).collection_options);
const FULL = { fields: "eventually_due", future_requirements: "include" };

describe("DEC-296 stripe-connect asks a seller-only member for what Stripe needs now", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_real_money",
      STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
    });
    scenario.authUser = REAL;
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.error_logs = { rows: [], count: 0 };
    scenario.reads.profiles = { rows: [{ stripe_account_id: ACCT, full_name: "Sam Seller", phone: "5045550101" }] };
    for (const s of HELPR_WORK_SOURCES) scenario.reads[s.table] = { rows: [] };
    scenario.reads.declutter_items = { rows: [] };
    scenario.reads.shops = { rows: [] };
    stripeMock.accounts.retrieve.mockResolvedValue({ id: ACCT });
    stripeMock.accountLinks.create.mockResolvedValue({ url: "https://connect.stripe.test/onboard" });
  });
  afterEach(() => resetEnv());

  it("inventory floor: every Helpr-work source is a real table name", () => {
    expect(HELPR_WORK_SOURCES.length).toBeGreaterThan(3);
  });

  it("the two answers are the ones Stripe is sent, and selling is a listing or a shop", () => {
    expect(FULL_COLLECTION).toEqual(FULL);
    expect(SELLER_ONLY_COLLECTION).toEqual({ fields: "currently_due" });
    expect(SELLER_SOURCES.map((s) => `${s.table}.${s.member}`)).toEqual(["declutter_items.seller_id", "shops.owner_id"]);
  });

  it.each([["a Declutter listing", "declutter_items", { seller_id: REAL.id }], ["a shop", "shops", { owner_id: REAL.id }]])(
    "a member with %s and no Helpr work gets currently_due",
    async (_l, table, row) => {
      scenario.reads[table] = { rows: [row] };
      for (const action of ["onboard", "update_onboarding"]) {
        const res = await call({ action, return_url: RETURN_URL });
        expect(res.status, action).toBe(200);
      }
      expect(linkOptions()).toEqual([{ fields: "currently_due" }, { fields: "currently_due" }]);
    },
  );

  it.each(HELPR_WORK_SOURCES.map((s) => [s.table, s.member] as const))(
    "a seller who also has a %s row keeps everything up front",
    async (table, member) => {
      scenario.reads.declutter_items = { rows: [{ seller_id: REAL.id }] };
      scenario.reads[table] = { rows: [{ [member]: REAL.id }] };
      const res = await call({ action: "onboard", return_url: RETURN_URL });
      expect(res.status).toBe(200);
      expect(linkOptions()).toEqual([FULL]);
    },
  );

  it("a member with no selling rows keeps everything up front", async () => {
    const res = await call({ action: "onboard", return_url: RETURN_URL });
    expect(res.status).toBe(200);
    expect(linkOptions()).toEqual([FULL]);
  });

  it("a failed Helpr-work read counts as Helpr work (fails closed to everything)", async () => {
    scenario.reads.declutter_items = { rows: [{ seller_id: REAL.id }] };
    scenario.reads.applications = { error: { message: "boom" } };
    const res = await call({ action: "onboard", return_url: RETURN_URL });
    expect(res.status).toBe(200);
    expect(linkOptions()).toEqual([FULL]);
  });
});
