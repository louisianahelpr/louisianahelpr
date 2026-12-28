/**
 * Stripe mails receipts to the address on the member's customer, and that address was only ever set when the customer
 * was made (stripeCustomer.ts). A confirmed email change now lists the member in public.stripe_email_updates
 * (20261228060000, trigger sync_profile_email) and this tells Stripe, from the recheck-pending-accepts run.
 *
 * Best effort: the change is long done. A row stays until Stripe has the address, so an outage is tried again on the
 * next run; a definite "no" from Stripe is reported once and dropped. The address is read from the login at that
 * moment, never stored in the list. Never throws.
 *
 * Guard: src/test/stripeReceiptEmailFollows.test.ts.
 */
import { caughtMessage } from "./caughtMessage.ts";
import { isDefinitiveStripeRefusal } from "./stripeRefusal.ts";
import type { StripeMode } from "./stripeMode.ts";

interface EmailUpdater {
  customers: { update(id: string, params: { email: string }): Promise<unknown> };
}
export interface StripeEmailDeps {
  // deno-lint-ignore no-explicit-any
  db: any;
  /** The client for a mode (createStripeModeResolver's clientFor). */
  clientFor(mode: StripeMode): EmailUpdater;
  /** The mode a member's own membership runs in, for a customer stored without one. */
  modeFor(userId: string): Promise<StripeMode>;
}
export interface StripeEmailResult {
  waiting: number;
  told: number;
  defects: string[];
}

/** Members per run. A change is rare; the rest wait 15 minutes. */
const BATCH = 25;
/** An outage this long is worth a report. */
const OVERDUE_MS = 24 * 60 * 60 * 1000;

/** Deleted in the Stripe dashboard: nothing there can receive a receipt. */
const isGone = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === "resource_missing";

export async function drainStripeEmailUpdates(deps: StripeEmailDeps, now: () => number = Date.now): Promise<StripeEmailResult> {
  const out: StripeEmailResult = { waiting: 0, told: 0, defects: [] };
  try {
    const { data, error } = await deps.db.from("stripe_email_updates").select("user_id, asked_at").order("asked_at", { ascending: true }).limit(BATCH);
    // Before db-deploy adds the table there is nobody in it.
    if (error && /stripe_email_updates/.test(error.message) && /does not exist|schema cache/i.test(error.message)) return out;
    if (error) throw new Error(`stripe_email_updates unreadable: ${error.message}`);
    const rows = (data ?? []) as { user_id: string; asked_at: string }[];
    out.waiting = rows.length;
    for (const row of rows) {
      try {
        await tellStripe(deps, row.user_id);
      } catch (e) {
        // Not swallowed: refused or overdue becomes a defect of the run, anything else keeps its row for the next one.
        const refused = isDefinitiveStripeRefusal(e);
        if (refused || now() - Date.parse(row.asked_at) > OVERDUE_MS) {
          out.defects.push(`receipt email of member ${row.user_id} not updated at Stripe${refused ? " (refused, not tried again)" : ""}: ${reason(e)}`);
        }
        if (!refused) continue;
      }
      // Only this request: a second change made meanwhile has a newer asked_at and keeps its row.
      const gone = await deps.db.from("stripe_email_updates").delete().eq("user_id", row.user_id).eq("asked_at", row.asked_at);
      if (gone.error) out.defects.push(`receipt email of member ${row.user_id} still listed: ${gone.error.message}`);
      else out.told++;
    }
  } catch (e) {
    // Not swallowed: the caller reports every defect here.
    out.defects.push(caughtMessage(e));
  }
  return out;
}

/** Stripe repeats a bad address back in its message; the code says enough. */
function reason(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : isDefinitiveStripeRefusal(e) ? "refused" : caughtMessage(e);
}

async function tellStripe(deps: StripeEmailDeps, userId: string): Promise<void> {
  const [login, wallets, profile] = await Promise.all([
    deps.db.auth.admin.getUserById(userId),
    deps.db.from("stripe_customers").select("wallet_mode, stripe_customer_id").eq("user_id", userId),
    deps.db.from("profiles").select("stripe_customer_id").eq("user_id", userId).maybeSingle(),
  ]);
  for (const r of [login, wallets, profile]) if (r.error) throw new Error(`could not read the member: ${r.error.message}`);
  const email = login.data?.user?.email;
  if (!email) return;
  const customers = new Map<string, StripeMode>();
  for (const w of (wallets.data ?? []) as { wallet_mode: StripeMode; stripe_customer_id: string }[]) customers.set(w.stripe_customer_id, w.wallet_mode);
  const membership = (profile.data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
  if (membership && !customers.has(membership)) customers.set(membership, await deps.modeFor(userId));
  for (const [id, mode] of customers) {
    try {
      await deps.clientFor(mode).customers.update(id, { email });
    } catch (e) {
      if (!isGone(e)) throw e;
    }
  }
}
