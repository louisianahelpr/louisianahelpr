/**
 * DEC-296 (owner Q21 pick A, 2026-12-15 "fix all 35, use your picks"): which requirement set a member's Stripe
 * Account Link collects.
 *
 * - Anyone who does Helpr work (applied to or was hired for a job, took or holds a Helpr delivery, saved a car for
 *   deliveries, or was paid as a provider) gets the owner's 2026-10-05 rule: EVERYTHING up front (`eventually_due`
 *   with future requirements, SSN last 4 included), so a Helpr who finishes setup can accept at once and the identity
 *   verdict (_shared/stripeIdentity.ts) can come true.
 * - A member who only sells (a Declutter listing or a shop) and has no Helpr work gets the lighter set Stripe needs
 *   now (`currently_due`). Stripe asks for more later only if it needs it. That fits the owner's 2026-11-20 rule: no
 *   ID check anywhere in Declutter or Shops. If that member later applies to a job, the next link they open is the
 *   full set again, because this is decided each time a link is made.
 *
 * Fails closed to the full set: any read that errors, throws or answers oddly counts as Helpr work, and a member with
 * no selling rows at all (someone setting up payouts before a first job) also gets the full set.
 * Zero imports: the edge harness and vitest both load the real module.
 */

// deno-lint-ignore no-explicit-any
type Db = any;

/** Rows that mean the member does (or is about to do) Helpr work. */
export const HELPR_WORK_SOURCES: ReadonlyArray<{ table: string; member: string }> = [
  { table: "applications", member: "helper_id" },
  { table: "jobs", member: "helper_id" },
  { table: "helpr_tasks", member: "helpr_id" },
  { table: "helpr_vehicles", member: "user_id" },
  { table: "provider_payouts", member: "payee_user_id" },
];

/** Rows that mean the member sells on Declutter or Shops. */
export const SELLER_SOURCES: ReadonlyArray<{ table: string; member: string }> = [
  { table: "declutter_items", member: "seller_id" },
  { table: "shops", member: "owner_id" },
];

export type ConnectCollectionOptions =
  | { fields: "eventually_due"; future_requirements: "include" }
  | { fields: "currently_due" };

export const FULL_COLLECTION: ConnectCollectionOptions = { fields: "eventually_due", future_requirements: "include" };
export const SELLER_ONLY_COLLECTION: ConnectCollectionOptions = { fields: "currently_due" };

async function anyRow(db: Db, sources: ReadonlyArray<{ table: string; member: string }>, userId: string): Promise<boolean | null> {
  const reads = await Promise.all(sources.map((s) => db.from(s.table).select(s.member).eq(s.member, userId).limit(1)));
  let found = false;
  for (const r of reads as { data: unknown[] | null; error: unknown }[]) {
    if (r.error || !Array.isArray(r.data)) return null;
    if (r.data.length > 0) found = true;
  }
  return found;
}

/** The collection_options for this member's next Account Link. */
export async function connectCollectionFor(db: Db, userId: string): Promise<ConnectCollectionOptions> {
  try {
    const helprWork = await anyRow(db, HELPR_WORK_SOURCES, userId);
    if (helprWork !== false) return FULL_COLLECTION;
    const sells = await anyRow(db, SELLER_SOURCES, userId);
    return sells === true ? SELLER_ONLY_COLLECTION : FULL_COLLECTION;
  } catch (err) {
    console.error(`[stripe-connect] could not tell whether ${userId} only sells; collecting everything:`, err instanceof Error ? err.message : typeof err === "string" ? err : "unknown error");
    return FULL_COLLECTION;
  }
}
