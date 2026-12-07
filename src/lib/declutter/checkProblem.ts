/**
 * DEC-569 review: the opening words of the note declutter_admin_flagged_sale_to_problem (20261207102543) writes when an
 * admin sends a sold listing that failed its check to Problems. The other 'system' problem is the 60-day held sale.
 */
export const CHECK_PROBLEM_NOTE_START = "Louisiana Helpr is taking a second look at this item";

/** A 'system' problem opened after the listing's check, not the 60-day one. No note (an older read) is the 60-day one. */
export function isCheckProblem(p: { reporter_side: string; note?: string | null }): boolean {
  return p.reporter_side === "system" && (p.note ?? "").startsWith(CHECK_PROBLEM_NOTE_START);
}
