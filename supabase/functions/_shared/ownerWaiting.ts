// ownerWaiting: what is waiting on the owner, in the daily email's words (ADM-06, audit 2026-12-27).
//
// The numbers are the admin home's: owner_waiting_counts() answers admin_queue_counts(), one number per queue, or null
// for a queue it could not read. Every key it answers has a line here (src/test/audit1227/ownerWaiting.test.ts).
//
// Zero imports on purpose: the edge harness and vitest load the real module.

/** queue -> [one, many, the admin screen that lists it] */
export const OWNER_WAITING_LINES: Record<string, readonly [string, string, string]> = {
  disputes: ["job dispute to decide", "job disputes to decide", "disputes"],
  payouts: ["payment on hold", "payments on hold", "payouts"],
  stalled: ["stuck job with money held", "stuck jobs with money held", "stalled"],
  declutter_problems: ["Declutter order with a problem", "Declutter orders with a problem", "declutter"],
  declutter_flagged: ["flagged Declutter sale", "flagged Declutter sales", "declutter"],
  declutter_held: ["Declutter listing to check", "Declutter listings to check", "declutter"],
  declutter_ship_claims: ["shipping claim to pay", "shipping claims to pay", "declutter"],
  shops: ["Shops order or item to look at", "Shops orders or items to look at", "shops"],
  reports: ["report from a member", "reports from members", "reports"],
  support: ["support message", "support messages", "support"],
  fraud: ["account flagged for fraud", "accounts flagged for fraud", "fraud"],
  banreview: ["ban to review", "bans to review", "banreview"],
  idvreview: ["photo ID to check", "photo IDs to check", "idvreview"],
  credentials: ["license or insurance to check", "licenses or insurance to check", "credentials"],
  exceptions: ["ID exception to decide", "ID exceptions to decide", "exceptions"],
  jobs: ["job post flagged to look at", "job posts flagged to look at", "jobs"],
};

export interface OwnerWaiting {
  /** One line for each queue with something in it, most urgent first. */
  lines: Array<{ text: string; url: string }>;
  /** Everything waiting, added up. */
  total: number;
  /** Some queue could not be counted, so "nothing" is not a promise. */
  incomplete: boolean;
}

/** null: nothing could be read at all. */
export function ownerWaiting(counts: unknown, adminUrl: string): OwnerWaiting | null {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return null;
  const c = counts as Record<string, unknown>;
  const out: OwnerWaiting = { lines: [], total: 0, incomplete: false };
  for (const [key, [one, many, view]] of Object.entries(OWNER_WAITING_LINES)) {
    const n = c[key];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) { out.incomplete = true; continue; }
    if (n === 0) continue;
    out.total += n;
    out.lines.push({ text: `${n} ${n === 1 ? one : many}`, url: `${adminUrl}?view=${view}` });
  }
  return out;
}
