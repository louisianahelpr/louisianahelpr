import { TAXABLE_CATEGORIES } from "@/lib/salesTax";
import { wordInLang } from "@/lib/i18n/inLang";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";

/** The poster's Q2083 answer as the work it names (jobs.tax_kind; item_repair reads "Fixing an item"). */
const TAXED_KIND_WORK: Record<string, string> = {
  fabric_cleaning: "Cleaning carpet, rugs or furniture",
  clothes_cleaning: "Washing or cleaning clothes",
  clothing_alterations: "Altering clothes",
};

/**
 * What the checkout's tax note says is taxed: a taxed category names itself
 * ("Auto Repair is taxable labor"); otherwise the poster's tax_kind answer does.
 * `byCategory` picks the ZIP-pending note's subject ("This category" or "This job", dictionary words since JOB-094).
 *
 * Moved from CheckoutStep: the note was hardcoded to "Assembly" until
 * 2026-09-04, though TAXABLE_CATEGORIES covered more than assembly, so a
 * Handyman checkout told the poster "Assembly is taxable labor", a category
 * their job wasn't (caught live posting a Handyman job). It names the job's
 * own category, or since Q2083 the poster's own answer.
 */
export function taxedWork(category: string, categoryLabel: string, taxKind: string | null) {
  const byCategory = TAXABLE_CATEGORIES.has(category);
  return {
    byCategory,
    /** The tax_kind the work words come from ("item_repair" when the answer names none); null for a taxed category. */
    kind: byCategory ? null : taxKind && Object.prototype.hasOwnProperty.call(TAXED_KIND_WORK, taxKind) ? taxKind : "item_repair",
    work: byCategory ? categoryLabel : TAXED_KIND_WORK[taxKind ?? ""] ?? "Fixing an item",
  };
}

/**
 * JOB-094 (audit 12-03): the checkout tax note's words, as dictionary words so a Spanish reader gets them in Spanish:
 * what is taxed (the budget, the urgent bonus, the service fee, at `amount`, the SAME taxed amount the quote is asked
 * for), the ZIP-pending note's subject, and the taxed work's name. Moved from CheckoutStep (size ratchet) 2026-12-03.
 */
export function taxNoteWords(taxed: ReturnType<typeof taxedWork>, category: string, taxedUrgent: number, taxedFee: number,
  feeShown: boolean, amount: string) {
  const taxedWhat = t(taxedUrgent > 0
    ? (taxedFee > 0 ? "postJob.tax.whatUrgentFee" : "postJob.tax.whatUrgent")
    : (feeShown ? "postJob.tax.whatFee" : "postJob.tax.whatBudget"), { amount });
  const taxedSubject = t(taxed.byCategory ? "postJob.tax.subjectCategory" : "postJob.tax.subjectJob");
  const taxedWorkWords = wordInLang(taxed.kind === null ? `jc.${category}` : `postJob.tax.kind.${taxed.kind}`, taxed.work);
  return { taxedWhat, taxedSubject, taxedWorkWords };
}
