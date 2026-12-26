import "@/lib/i18n/enJobsHelpr";
import { t } from "@/lib/i18n/language";

/** The price range in words, apart from the slider so Browse's "filters on" chips (JOB-015) do not load it. */
export const PAY_RANGE_TOP = 300;

export function toNumber(raw: string, fallback: number): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function payRangeLabel(minBudget: string, maxBudget: string): string {
  if (!minBudget && !maxBudget) return t("jh.f.anyPrice");
  const lo = `$${toNumber(minBudget, 0)}`;
  if (!maxBudget) return `${lo}+`;
  return `${lo} – $${toNumber(maxBudget, PAY_RANGE_TOP)}`;
}
