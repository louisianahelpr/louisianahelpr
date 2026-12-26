/**
 * VD-10 Bump (owner OK 2026-12-11, "$1 a day or $5 for 7 days"): the seller pays to move a live listing to the top of
 * Browse and search until bumped_until. The two choices below are what the screen shows; the price charged is decided
 * in SQL from the days (declutter_bump_price_cents, 20261212044505), never sent by the app. The page is opened by
 * declutter-checkout (action bump); the Stripe webhook marks it paid and sets bumped_until.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { invokeDeclutter } from "@/lib/declutter/api";
import { checkoutPageFrom, type CheckoutPage } from "@/lib/payments/checkoutPage";
import { runtimePlatform } from "@/lib/storePurchasePause";
import { getLang } from "@/lib/i18n/language";

export type BumpDays = 1 | 7;
export const BUMP_CHOICES: ReadonlyArray<{ days: BumpDays; cents: number }> = [
  { days: 1, cents: 100 },
  { days: 7, cents: 500 },
];

/** True while the listing's bump is still running. A missing or bad time is "not bumped". */
export function isBumped(item: { bumped_until?: string | null }, now: Date = new Date()): boolean {
  if (!item.bumped_until) return false;
  const at = new Date(item.bumped_until).getTime();
  return Number.isFinite(at) && at > now.getTime();
}

/** "Fri, Dec 18, 3:05 PM" in Louisiana time, in the member's language. */
export function bumpUntilText(untilIso: string): string {
  const at = new Date(untilIso);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleString(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

/** Open the bump's payment page (website only: declutter-checkout refuses `platform` "ios"). `attemptId` is one per tap of a choice: a retry of it is the same page. */
export async function startBump(itemId: string, days: BumpDays, attemptId: string, embedded = false): Promise<CheckoutPage> {
  const data = await invokeDeclutter("declutter-checkout", { action: "bump", item_id: itemId, days, bump_attempt_id: attemptId, platform: runtimePlatform(),
    ...(embedded ? { embedded: true } : {}) });
  const page = checkoutPageFrom(data);
  if (!page) throw new Error("payment_unavailable");
  return page;
}

/**
 * The running bumps (item id -> bumped_until): every live listing bumped past `now`, or only `itemId`'s. Its own small
 * read, so the Browse lists and their server answers keep their columns. Before 20261212044505 is on prod (42703, no
 * column) the answer is "none bumped"; any other refusal throws (the caller shows the list unbumped, never empty).
 */
export async function fetchBumpedUntil(opts: { itemId?: string; now?: Date } = {}): Promise<Map<string, string>> {
  let q = supabase.from("declutter_items").select("id, bumped_until").gt("bumped_until", (opts.now ?? new Date()).toISOString());
  q = opts.itemId ? q.eq("id", opts.itemId) : q.eq("status", "live").limit(500);
  const res = await q;
  if (res.error?.code === "42703") return new Map();
  const rows = (unwrap(res) ?? []) as { id: string; bumped_until: string | null }[];
  return new Map(rows.filter((r) => r.bumped_until).map((r) => [r.id, r.bumped_until as string]));
}

/** The rows with each running bump filled in (the list reads leave bumped_until out). */
export function withBumps<T extends { id: string }>(items: T[], bumps: Map<string, string> | undefined): (T & { bumped_until?: string | null })[] {
  if (!bumps || bumps.size === 0) return items;
  return items.map((i) => (bumps.has(i.id) ? { ...i, bumped_until: bumps.get(i.id) } : i));
}
