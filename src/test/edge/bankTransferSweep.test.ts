/**
 * OWN-8: the hourly side of "free at $100 or more" (_shared/bankTransferSweep.ts).
 *   - switch off for everyone and nothing ever changed: no Stripe call at all;
 *   - switch on: the account moves to manual payouts (recorded first), and a
 *     balance of $100 or more is sent free; under $100 nothing moves;
 *   - a frozen (held) account's schedule is left alone and nothing is sent;
 *   - switch off again: only the accounts this module changed go back to daily.
 */
// @mutate supabase/functions/_shared/bankTransferSweep.ts |   if (audience === "off" && changedBy.size === 0) return out; |
// @mutate supabase/functions/_shared/bankTransferSweep.ts |         onlyIfFree: true, |         onlyIfFree: false,
// @mutate supabase/functions/_shared/bankTransferSweep.ts |       if (!wasChanged && !frozenNow) { |       if (!wasChanged) {
import { describe, it, expect, vi } from "vitest";
// Loaded at run time, not by the app's typecheck: the module pulls in Deno-only edge files (slack alerts, Stripe from
// esm.sh) that the app project cannot type. Vitest resolves it as the other edge tests do.
const SWEEP = "../../../supabase/functions/_shared/bankTransferSweep";
const { sweepBankTransfers } = (await import(/* @vite-ignore */ SWEEP)) as {
  sweepBankTransfers: (db: never, clientFor: (helperId: string) => Promise<{ stripe: never; seed: boolean }>) => Promise<{ sent: number; setManual: number; setDaily: number; defects: string[]; seedDefects: string[] }>;
};

type Row = Record<string, unknown>;

function fakeDb(state: { audience: string; changed: Row[]; profiles: Row[]; frozen: Row[]; on: Set<string>; holds?: Row[] }) {
  const writes: Array<{ table: string; op: string; payload?: unknown }> = [];
  const db = {
    writes,
    rpc: vi.fn(async (fn: string, args: Record<string, string>) => {
      if (fn === "feature_enabled_for_user") return { data: state.on.has(args.p_user_id), error: null };
      if (fn === "payout_waits_on_identity") return { data: false, error: null };
      return { data: null, error: null };
    }),
    from(table: string) {
      let op = "select";
      let payload: unknown;
      const rowsFor = (): Row[] =>
        table === "feature_switches" ? [{ audience: state.audience }]
        : table === "bank_transfer_schedules" ? state.changed
        : table === "profiles" ? state.profiles
        : table === "payout_schedule_freezes" ? state.frozen
        : table === "payout_holds" ? (state.holds ?? [])
        : table === "instant_payouts" && op === "insert" ? [{ id: "bt-9", created_at: "2026-12-11T20:00:00Z" }]
        : [];
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, not: chain, in: chain, neq: chain, is: chain, order: chain, limit: chain,
        insert: (p: unknown) => { op = "insert"; payload = p; writes.push({ table, op, payload }); return q; },
        update: (p: unknown) => { op = "update"; payload = p; writes.push({ table, op, payload }); return q; },
        upsert: (p: unknown) => { op = "upsert"; payload = p; writes.push({ table, op, payload }); return q; },
        delete: () => { op = "delete"; writes.push({ table, op }); return q; },
        maybeSingle: async () => ({ data: rowsFor()[0] ?? null, error: null }),
        single: async () => ({ data: rowsFor()[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: op === "select" || op === "insert" ? rowsFor() : [{ id: "x" }], error: null }).then(ok),
      });
      return q;
    },
  };
  return db;
}

function fakeStripe(balanceCents: number) {
  return {
    accounts: { update: vi.fn(async () => ({})), retrieve: vi.fn(async (id?: string) => (id ? { id, payouts_enabled: true } : { id: "acct_platform" })) },
    balance: { retrieve: vi.fn(async () => ({ available: [{ currency: "usd", amount: balanceCents }] })) },
    transfers: { create: vi.fn(async () => ({ id: "tr_fee" })) },
    payouts: { create: vi.fn(async () => ({ id: "po_9", arrival_date: 1 })) },
  };
}

const member = { user_id: "m-1", stripe_account_id: "acct_m1" };

describe("the hourly bank transfer sweep", () => {
  it("off for everyone, nothing ever changed: not one Stripe call", async () => {
    const db = fakeDb({ audience: "off", changed: [], profiles: [member], frozen: [], on: new Set() });
    const stripe = fakeStripe(50_000);
    const out = await sweepBankTransfers(db as never, async () => ({ stripe: stripe as never, seed: false }));
    expect(out).toMatchObject({ sent: 0, setManual: 0, setDaily: 0, defects: [] });
    expect(stripe.accounts.update).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("on, $100 or more: manual payouts recorded then set, and the balance sent free", async () => {
    const db = fakeDb({ audience: "testers", changed: [], profiles: [member], frozen: [], on: new Set(["m-1"]) });
    const stripe = fakeStripe(15_000);
    const out = await sweepBankTransfers(db as never, async () => ({ stripe: stripe as never, seed: false }));
    expect(out.setManual).toBe(1);
    expect((stripe.accounts.update.mock.calls[0] as unknown[])[1]).toEqual({ settings: { payouts: { schedule: { interval: "manual" } } } });
    expect(db.writes.find((w) => w.table === "bank_transfer_schedules")?.op).toBe("upsert");
    expect(out.sent).toBe(1);
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect((stripe.payouts.create.mock.calls[0] as unknown[])[0]).toMatchObject({ amount: 15_000, method: "standard" });
  });

  it("on, under $100: it waits; nothing is sent and no fee is taken", async () => {
    const db = fakeDb({ audience: "everyone", changed: [{ user_id: "m-1", stripe_account_id: "acct_m1" }], profiles: [member], frozen: [], on: new Set(["m-1"]) });
    const stripe = fakeStripe(9_999);
    const out = await sweepBankTransfers(db as never, async () => ({ stripe: stripe as never, seed: false }));
    expect(out).toMatchObject({ sent: 0, setManual: 0, defects: [] });
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });

  it("a frozen (held) account: its schedule is the hold's, and nothing is sent", async () => {
    const db = fakeDb({
      audience: "everyone", changed: [], profiles: [member], frozen: [{ helper_id: "m-1" }], on: new Set(["m-1"]),
      holds: [{ helper_id: "m-1", reason: "review", held_at: "2026-12-11T00:00:00Z", denied_at: null }],
    });
    const stripe = fakeStripe(50_000);
    const out = await sweepBankTransfers(db as never, async () => ({ stripe: stripe as never, seed: false }));
    expect(stripe.payouts.create).not.toHaveBeenCalled();
    expect(stripe.accounts.update).not.toHaveBeenCalled();
    expect(out.setManual).toBe(0);
  });

  it("switch off again: only an account this sweep changed goes back to daily", async () => {
    const db = fakeDb({ audience: "off", changed: [{ user_id: "m-1", stripe_account_id: "acct_m1" }], profiles: [member, { user_id: "m-2", stripe_account_id: "acct_m2" }], frozen: [], on: new Set() });
    const stripe = fakeStripe(50_000);
    const out = await sweepBankTransfers(db as never, async () => ({ stripe: stripe as never, seed: false }));
    expect(out.setDaily).toBe(1);
    expect(stripe.accounts.update).toHaveBeenCalledTimes(1);
    expect((stripe.accounts.update.mock.calls[0] as unknown[])[0]).toBe("acct_m1");
    expect((stripe.accounts.update.mock.calls[0] as unknown[])[1]).toEqual({ settings: { payouts: { schedule: { interval: "daily" } } } });
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });
});
