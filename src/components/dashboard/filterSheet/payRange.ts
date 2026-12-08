import "@/lib/i18n/enJobsHelpr";
import { t } from "@/lib/i18n/language";

/**
 * The price filter's words ("$50 – $150", "$50+", "Any price"), apart from the slider so the page's "filters on" row
 * (JobActiveFilters, on the first screen) can word a price pill without loading the lazy filter sheet (JOB-015).
 */
export const TOP = 300;

export function toNumber(raw: string, fallback: number): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function payRangeLabel(minBudget: string, maxBudget: string): string {
  if (!minBudget && !maxBudget) return t("jh.f.anyPrice");
  const lo = `$${toNumber(minBudget, 0)}`;
  if (!maxBudget) return `${lo}+`;
  return `${lo} – $${toNumber(maxBudget, TOP)}`;
}
