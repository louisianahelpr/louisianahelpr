import { getLang } from "@/lib/i18n/language";
import { STANDARD_PAYOUT_WINDOW_DAYS } from "@/lib/payoutTiming";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { useFeature } from "@/hooks/useFeature";

/** Board 87, "Where should we send your money?": what adding a bank involves, said before the tap. */
// Audit 12-1 #45: each line has its Spanish twin (enMoneyPages/esMoneyPages "mny.ps.pt*"). Lives here, beside the
// card's other line, to keep PayoutSetupForm.tsx under the 600-line component ratchet.
export const PAYOUT_START_POINTS = [
  ["mny.ps.pt1", "Your bank login or routing and account number"],
  ["mny.ps.pt2", "Handled by our payments partner. Helpr never sees your login"],
  ["mny.ps.pt3", "Paid {days} days after the job is approved. Your bank shows it within {window} business days."],
] as const;

/**
 * JOB-341: the real two steps, from the one source of each number: the pay reaches the Stripe balance
 * STANDARD_PAYOUT_DAYS_AFTER_APPROVAL days after approval (escrowTiming), then the bank within
 * STANDARD_PAYOUT_WINDOW_DAYS business days (payoutTiming). Filled into mny.ps.pt3 and mny.ps.autoRun.
 */
export const PAYOUT_TIMING_VARS = { days: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL, window: STANDARD_PAYOUT_WINDOW_DAYS } as const;

/**
 * "Add a bank once. Every payout from ... goes there." names only the sections
 * that pay THIS viewer (audit 2026-10-28 P4-1): the line used to name Jobs,
 * Declutter and your shop for everyone, while Declutter and Shops were still
 * behind their hidden switches. Jobs always pays out; Declutter and the shop
 * join the list only while their switch is on for the viewer.
 */
function payoutSourcesLine({ declutter, shops }: { declutter: boolean; shops: boolean }): string {
  const names = ["Jobs"];
  if (declutter) names.push("Declutter");
  if (shops) names.push("your shop");
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  // Audit 12-1 #45: Spanish names the same sections in its own words.
  if (getLang() === "es") {
    const esNames = names.map((n) => (n === "Jobs" ? "Trabajos" : n === "your shop" ? "su tienda" : n));
    const esList = esNames.length === 1 ? esNames[0] : `${esNames.slice(0, -1).join(", ")} y ${esNames[esNames.length - 1]}`;
    return `Agregue un banco una vez. Cada pago de ${esList} llega ahí.`;
  }
  return `Add a bank once. Every payout from ${list} goes there.`;
}

/**
 * The Jobs-only line, as a constant. The loading skeleton draws this: a skeleton
 * fetches nothing and reads no switch (skeletonsReadAsLoading renders it with no
 * QueryClient), and Jobs is the one section that pays every member.
 */
export const JOBS_ONLY_PAYOUT_LINE = payoutSourcesLine({ declutter: false, shops: false });

/** The line for the signed-in viewer. Both switches read false while loading, so it never names a hidden section. */
export function usePayoutSourcesLine(): string {
  const declutter = useFeature("declutter");
  const shops = useFeature("shops");
  return payoutSourcesLine({ declutter, shops });
}
