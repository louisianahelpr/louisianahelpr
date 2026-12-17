import type { MineFaceAction } from "@/components/job-card/MineJobFace";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

/** The payment states in which a hired Helpr's pay is held for them (HelperMoneyNotices reads the same set). */
export const PAY_HELD = new Set(["escrow", "payout_pending"]);

/**
 * FTU-0333: the collapsed hired card (how Working opens) said "You're scheduled" and nothing about the held pay or the
 * ID check; both lived only inside the open card. The face carries one quiet note now, the same facts the open card's
 * notices state (HelperMoneyNotices only="setup", HelperTrackerPanel's ID line), and nothing when neither is owed.
 */
export function heldFaceNote(s: { payoutOwed: boolean; idOwed: boolean; amountLabel: string }): string | null {
  const parts: string[] = [];
  if (s.payoutOwed) parts.push(wordInLang("jw.face.payHeld", `Your ${s.amountLabel} is held until you add your bank.`, { amount: s.amountLabel }));
  if (s.idOwed) parts.push(wordInLang("jw.face.verifyId", "Verify your ID before the job day."));
  return parts.length ? parts.join(" ") : null;
}

/** The face's own note wins (a greyed button's reason); otherwise the held note rides under the button. */
export function withHeldNote(action: MineFaceAction | null, note: string | null): MineFaceAction | null {
  if (!action || !note || action.note) return action;
  return { ...action, note };
}
