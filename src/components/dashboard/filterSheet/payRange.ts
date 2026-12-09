import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The price filter's words ("$50 – $150", "$50+", "Any price"), apart from the slider so the page's "filters on" row
 * (JobActiveFilters, on the first screen) can word a price pill without loading the lazy filter sheet (JOB-015).
 * No dictionary import here: this file is on the first-paint path, so "Any price" comes from wordInLang (the English
 * given, or the Spanish word once loaded) and the English Jobs dictionary stays in the lazy sheet.
 */
export const TOP = 300;

export function toNumber(raw: string, fallback: number): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function payRangeLabel(minBudget: string, maxBudget: string): string {
  if (!minBudget && !maxBudget) return wordInLang("jh.f.anyPrice", "Any price");
  const lo = `$${toNumber(minBudget, 0)}`;
  if (!maxBudget) return `${lo}+`;
  return `${lo} – $${toNumber(maxBudget, TOP)}`;
}
