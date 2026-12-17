import { confirmConsequential } from "@/lib/toastPolicy";
import { formatPriceExact } from "@/lib/format";

/**
 * JOB-586: payout and hold actions on Admin > Payouts said nothing when they worked; only failures toasted. These are
 * the success lines, said only after the server confirmed the change (usePayoutHolds' writes resolve true, a payout's
 * releaseBatchJobs reports what actually moved). Shops' screen keeps its own toasts, so the hook stays silent.
 */
const who = (name: string | null | undefined) => name?.trim() || "this Helpr";
const dollarsText = (dollars: number) => "$" + formatPriceExact(dollars);

export const toastPayoutSent = (name: string | null | undefined, dollars: number, jobs: number) =>
  confirmConsequential(`Sent ${dollarsText(dollars)} to ${who(name)} (${jobs} ${jobs === 1 ? "job" : "jobs"}).`);

export const toastBulkPayoutSent = (people: number, dollars: number) => {
  if (people > 0) confirmConsequential(`Sent ${dollarsText(dollars)} to ${people} ${people === 1 ? "Helpr" : "Helprs"}.`);
};

/** The three hold writes, each toasting once it went through (they already toast their own failure). */
export function withHoldFeedback(
  writes: {
    addHold: (helperId: string, reason: string) => Promise<boolean>;
    releaseHold: (helperId: string) => Promise<boolean>;
    denyHold: (helperId: string, reason: string) => Promise<boolean>;
  },
  nameOf: (helperId: string) => string | null | undefined,
) {
  return {
    addHold: async (helperId: string, reason: string) => {
      const ok = await writes.addHold(helperId, reason);
      if (ok) confirmConsequential(`Payouts to ${who(nameOf(helperId))} are on hold.`);
      return ok;
    },
    releaseHold: async (helperId: string) => {
      const ok = await writes.releaseHold(helperId);
      if (ok) confirmConsequential(`Hold released. Payouts to ${who(nameOf(helperId))} start again at the next run.`);
      return ok;
    },
    denyHold: async (helperId: string, reason: string) => {
      const ok = await writes.denyHold(helperId, reason);
      if (ok) confirmConsequential(`Denial recorded. Payouts to ${who(nameOf(helperId))} stay held.`);
      return ok;
    },
  };
}
