/**
 * HOM-32 (owner yes 2026-12-30): a landlord with a tenant's deposit that has no statement yet can't delete the account,
 * and each tenant's own copy of the rent and deposit record is written before anything is removed. What the database does
 * (who has a deposit to settle, the copy, the three years) is src/test/pglite/homesLaw1230.pglite.mjs, HOM-32.
 *
 * @mutate supabase/functions/_shared/accountPurge.ts |   if (!deposit.ok \|\| deposit.active) return deposit; |   void deposit;
 * @mutate supabase/functions/_shared/accountPurge.ts |     console.error(`[accountPurge] home deposit check failed for ${userId}:`, res.error.message);\n    return { ok: false, |     return { ok: true,
 * @mutate supabase/functions/_shared/accountPurge.ts | !homeRecordsKept \|\| !banRetained | !banRetained
 * @mutate supabase/functions/delete-own-account/index.ts |             : active.reason === "home_deposit"\n            ? HOME_DEPOSIT_BLOCKS_DELETION_MESSAGE\n | \n
 * @mutate src/lib/deleteRefusal.ts | action: { label: "deleteRefusal.openHomes", to: "/rentals?tab=own" } | action: null
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { deleteRefusalView, readDeleteRefusal } from "@/lib/deleteRefusal";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

type Work = { ok: boolean; active: boolean; reason?: string; detail?: string };
type Outcome = { ok: boolean; steps: { step: string; ok: boolean; detail: string }[] };
const PURGE = new URL("../../supabase/functions/_shared/accountPurge.ts", import.meta.url).pathname;
const { findActiveWork, purgeAccount } = (await import(/* @vite-ignore */ PURGE)) as {
  findActiveWork: (admin: unknown, userId: string) => Promise<Work>;
  purgeAccount: (admin: unknown, userId: string) => Promise<Outcome>;
};
vi.stubGlobal("Deno", { env: { get: () => undefined } });
const LANDLORD = "11111111-1111-4111-8111-111111111111";
type Answer = { data: unknown; error: { code: string; message: string } | null };

const BUCKETS = ["job-photos", "shop-photos-held", "avatars", "user-documents", "application-attachments", "shop-digital"];
/** What a finished deletion answers. */
const DONE = { purge_user_data: { data: {}, error: null }, declutter_scrub_member: { data: {}, error: null }, shop_digital_sold_paths: { data: [], error: null } };

/** Every table is empty; each function answers what the test says. */
function admin(rpcs: Record<string, Answer>, calls: string[] = []) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "is", "not", "gte", "gt", "in", "or", "order", "range", "limit", "update", "insert", "upsert", "delete", "like"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  q.single = q.maybeSingle;
  q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(res);
  return {
    from: () => q,
    rpc: (fn: string) => {
      calls.push(fn);
      return Promise.resolve(rpcs[fn] ?? { data: null, error: null });
    },
    storage: { from: () => ({ list: () => Promise.resolve({ data: [], error: null }), remove: () => Promise.resolve({ data: [], error: null }) }), listBuckets: () => Promise.resolve({ data: BUCKETS.map((name) => ({ id: name, name })), error: null }) },
  };
}

describe("a tenant's unsettled deposit holds the landlord's account deletion", () => {
  it("blocks while there is one, and not once it is settled", async () => {
    const held = await findActiveWork(admin({ rentals_deposit_to_settle: { data: "t-1", error: null } }), LANDLORD);
    expect(held).toMatchObject({ ok: true, active: true, reason: "home_deposit" });
    expect(await findActiveWork(admin({}), LANDLORD)).toMatchObject({ ok: true, active: false });
  });

  it("before the function is deployed nothing blocks; any other error fails closed", async () => {
    const absent = await findActiveWork(admin({ rentals_deposit_to_settle: { data: null, error: { code: "PGRST202", message: "not found" } } }), LANDLORD);
    expect(absent).toMatchObject({ ok: true, active: false });
    const down = await findActiveWork(admin({ rentals_deposit_to_settle: { data: null, error: { code: "08006", message: "connection reset" } } }), LANDLORD);
    expect(down.ok).toBe(false);
  });

  it("the member and the admin are told why, and the member gets a button to Homes", () => {
    const own = blankComments(readFileSync(resolve(process.cwd(), "supabase/functions/delete-own-account/index.ts"), "utf8"));
    expect(own).toMatch(/active\.reason === "home_deposit"\s*\? HOME_DEPOSIT_BLOCKS_DELETION_MESSAGE/);
    const staff = blankComments(readFileSync(resolve(process.cwd(), "supabase/functions/admin-delete-user/index.ts"), "utf8"));
    expect(staff).toContain('active.reason === "home_deposit"');
    const refusal = readDeleteRefusal({ status: 409 }, { code: "home_deposit" }, "x");
    expect(refusal?.code).toBe("home_deposit");
    const view = deleteRefusalView(refusal!);
    expect(view).toEqual({ body: "deleteRefusal.homeDeposit", action: { label: "deleteRefusal.openHomes", to: "/rentals?tab=own" } });
    expect(en["deleteRefusal.homeDeposit"]).toContain("for 3 years");
    expect(es["deleteRefusal.homeDeposit"]).toContain("por 3 años");
  });
});

describe("the tenants' copies come first", () => {
  it("they are written before any other step, and a failure stops the deletion", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls: string[] = [];
    const good = await purgeAccount(admin({ rentals_keep_records: { data: 2, error: null }, ...DONE }, calls), LANDLORD);
    expect(calls[0]).toBe("rentals_keep_records");
    expect(good.steps[0]).toEqual({ step: "home_records", ok: true, detail: "2 kept for tenants" });
    const bad = await purgeAccount(admin({ rentals_keep_records: { data: null, error: { code: "08006", message: "down" } }, ...DONE }), LANDLORD);
    expect(bad.steps[0]).toMatchObject({ step: "home_records", ok: false });
    expect(bad.ok).toBe(false);
    // Everything else went the same way, so the copy is what stopped it.
    expect(bad.steps.slice(1).filter((s) => !s.ok)).toEqual(good.steps.slice(1).filter((s) => !s.ok));
    expect(good.steps.filter((x) => !x.ok)).toEqual([]);
    expect(good.ok).toBe(true);
  });
});
