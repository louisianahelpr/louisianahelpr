/**
 * Security audit 12-27, SEQ-06 follow-up: Stripe set a customer's email once, so receipts kept going to an address the
 * member had left. A confirmed change is now written onto their customer. Everything here runs on a fake Stripe client.
 * PGlite proof of the list: src/test/pglite/profileEmailFollowsLogin.pglite.mjs.
 *
 * @mutate supabase/functions/_shared/stripeCustomerEmail.ts |       await deps.clientFor(mode).customers.update(id, { email }); |       await deps.clientFor("live").customers.update(id, { email });
 * @mutate supabase/functions/_shared/stripeCustomerEmail.ts |         if (!refused) continue; |
 * @mutate supabase/functions/_shared/stripeCustomerEmail.ts |       if (!isGone(e)) throw e; |       throw e;
 * @mutate supabase/functions/_shared/stripeCustomerEmail.ts | .eq("asked_at", row.asked_at); | ;
 * @mutate supabase/functions/_shared/stripeCustomerEmail.ts |   return typeof code === "string" ? code : |   return typeof code === "never" ? code :
 * @mutate supabase/functions/recheck-pending-accepts/index.ts |     const allDefects = [...defects, ...refreshDefects, ...emailDefects]; |     const allDefects = [...defects, ...refreshDefects];
 * @mutate supabase/migrations/20261228060000_profile_email_follows_login_email.sql | INSERT INTO public.stripe_email_updates (user_id) VALUES (NEW.id) | INSERT INTO public.stripe_email_updates (user_id) VALUES (OLD.id)
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { drainStripeEmailUpdates } from "../../supabase/functions/_shared/stripeCustomerEmail";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ASKED = "2026-12-28T12:00:00.123456+00:00";
const NOW = Date.parse("2026-12-28T12:10:00Z");
type Update = (id: string, params: { email: string }) => Promise<unknown>;

function setup(over: { wallets?: { wallet_mode: string; stripe_customer_id: string }[]; membership?: string | null; email?: string | null; update?: Update; asked?: string; readError?: string } = {}) {
  let queue = [{ user_id: "u1", asked_at: over.asked ?? ASKED }];
  const tables: Record<string, unknown> = {
    stripe_customers: over.wallets ?? [{ wallet_mode: "test", stripe_customer_id: "cus_wallet" }],
    profiles: { stripe_customer_id: over.membership ?? null },
  };
  const db = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: over.email === undefined ? "new@example.com" : over.email } }, error: null }) } },
    from: (table: string) => {
      const wants: Record<string, string> = {};
      let deleting = false;
      const q = {
        select: () => q, order: () => q, limit: () => q, maybeSingle: () => q,
        delete: () => { deleting = true; return q; },
        eq: (col: string, v: string) => { wants[col] = v; return q; },
        then: (done: (v: unknown) => unknown) => {
          if (table !== "stripe_email_updates") return done({ data: tables[table], error: null });
          if (over.readError) return done({ data: null, error: { message: over.readError } });
          if (deleting) queue = queue.filter((r) => !Object.entries(wants).every(([k, v]) => r[k as "user_id"] === v));
          return done({ data: [...queue], error: null });
        },
      };
      return q;
    },
  };
  const update = vi.fn<Update>(over.update ?? (async () => ({})));
  const modes: string[] = [];
  const run = () => drainStripeEmailUpdates({
    db, clientFor: (mode) => { modes.push(mode); return { customers: { update } }; }, modeFor: async () => "live",
  }, () => NOW);
  return { run, update, modes, queue: () => queue, askAgain: () => { queue = [{ user_id: "u1", asked_at: "2026-12-28T12:09:00+00:00" }]; } };
}
const stripeError = (statusCode: number, code: string, type = "StripeInvalidRequestError") => Object.assign(new Error("Invalid email address: new@example.com"), { statusCode, code, type });

describe("a confirmed email change reaches the Stripe customer", () => {
  it("the wallet customer gets the login's address, in its own mode, and the member is off the list", async () => {
    const s = setup();
    expect(await s.run()).toEqual({ waiting: 1, told: 1, defects: [] });
    expect(s.update.mock.calls).toEqual([["cus_wallet", { email: "new@example.com" }]]);
    expect(s.modes).toEqual(["test"]);
    expect(s.queue()).toEqual([]);
  });
  it("a membership customer of its own gets it too, once each", async () => {
    const s = setup({ membership: "cus_member" });
    await s.run();
    expect(s.update.mock.calls.map((c) => c[0])).toEqual(["cus_wallet", "cus_member"]);
    expect(s.modes).toEqual(["test", "live"]);
    const same = setup({ membership: "cus_wallet" });
    await same.run();
    expect(same.update).toHaveBeenCalledTimes(1);
  });
  it("an outage keeps the member for the next run, and is reported only after a day", async () => {
    const down: Update = async () => { throw Object.assign(new Error("timeout"), { type: "StripeConnectionError" }); };
    const s = setup({ update: down });
    expect(await s.run()).toEqual({ waiting: 1, told: 0, defects: [] });
    expect(s.queue()).toHaveLength(1);
    const old = setup({ update: down, asked: "2026-12-26T12:00:00+00:00" });
    expect((await old.run()).defects).toHaveLength(1);
    expect(old.queue()).toHaveLength(1);
  });
  it("a definite no is reported once, without the address, and not repeated", async () => {
    const s = setup({ update: async () => { throw stripeError(400, "email_invalid"); } });
    const { defects } = await s.run();
    expect(defects).toEqual(["receipt email of member u1 not updated at Stripe (refused, not tried again): email_invalid"]);
    expect(s.queue()).toEqual([]);
  });
  it("a customer deleted at Stripe is no problem, and the other one is still told", async () => {
    const s = setup({ membership: "cus_member", update: async (id) => { if (id === "cus_wallet") throw stripeError(404, "resource_missing"); return {}; } });
    expect((await s.run()).defects).toEqual([]);
    expect(s.update).toHaveBeenCalledTimes(2);
  });
  it("a second change made meanwhile keeps its place", async () => {
    const s = setup({ update: async () => { s.askAgain(); return {}; } });
    await s.run();
    expect(s.queue()).toHaveLength(1);
  });
  it("a login without an email asks Stripe nothing; an unreadable list is a defect, never a throw", async () => {
    const s = setup({ email: null });
    await s.run();
    expect(s.update).not.toHaveBeenCalled();
    expect((await setup({ readError: "boom" }).run()).defects).toEqual(["stripe_email_updates unreadable: boom"]);
    expect((await setup({ readError: "Could not find the table 'public.stripe_email_updates' in the schema cache" }).run()).defects).toEqual([]);
  });
});

describe("it is wired up", () => {
  it("the run reports its defects, and the trigger lists the member without ever failing the change", () => {
    const fn = blankComments(readFileSync("supabase/functions/recheck-pending-accepts/index.ts", "utf8"));
    expect(fn).toContain("await drainStripeEmailUpdates({");
    expect(fn).toContain("[...defects, ...refreshDefects, ...emailDefects]");
    const sql = blankSqlComments(readFileSync("supabase/migrations/20261228060000_profile_email_follows_login_email.sql", "utf8"));
    expect(sql).toMatch(/INSERT INTO public\.stripe_email_updates \(user_id\) VALUES \(NEW\.id\)[\s\S]*EXCEPTION WHEN OTHERS THEN/);
    expect(sql).toMatch(/REVOKE ALL ON public\.stripe_email_updates FROM PUBLIC, anon, authenticated;/);
  });
});
