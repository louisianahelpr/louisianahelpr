import { getLang } from "@/lib/i18n/language";
import { useFeature } from "@/hooks/useFeature";

/** Board 87, "Where should we send your money?": what adding a bank involves, said before the tap.
 * DEC-296: pt1 names what Stripe may ask for (SSN last 4 included), so the question never reads like a scam. */
// Audit 12-1 #45: each line has its Spanish twin (enMoneyPages/esMoneyPages "mny.ps.pt*"). Lives here, beside the
// card's other line, to keep PayoutSetupForm.tsx under the 600-line component ratchet.
export const PAYOUT_START_POINTS = [
  ["mny.ps.pt1", "Stripe may ask for your name, birthday, home address, the last 4 of your Social Security number and your bank, and sometimes a photo of your ID. Banking rules require it for anyone paid online. About 5 minutes."],
  ["mny.ps.pt2", "Handled by Stripe, our payments partner. Louisiana Helpr never sees your bank login"],
  ["mny.ps.pt3", "Paid 3 days after the job is approved. Your bank shows it within 2 business days."],
] as const;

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
