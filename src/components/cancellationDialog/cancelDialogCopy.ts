/**
 * Fix queue 1203, Q4-60: the cancel sheet's button and reason-box words, kept out of CancellationDialog.tsx so that
 * file stays under the component-size threshold. English here; Spanish under the same keys in esJobWorking.ts.
 */
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";
import { formatPriceExact } from "@/lib/format";

/** The Helpr's first name, or null when the page passed none or only the "the Helpr" fallback. */
function cancelHelprFirstName(helperName: string | undefined): string | null {
  const first = (helperName ?? "").trim().split(/\s+/)[0] ?? "";
  if (!first || /^the$/i.test(first)) return null;
  return first;
}

/**
 * JOB-432: the confirm button. A late cancel keeps part of what the poster already paid for the Helpr, so it says
 * where that part goes, never "pay", which read like a new charge on top.
 * JWO-29 (12-28): "$30 to Eli" was not what Eli gets (his own page says $26.30), so it says "kept for", the words the
 * cancelled job uses after ("$30 was kept for Eli's time"); the line above it says his pay comes out of that amount.
 */
export function cancelButtonLabel(o: {
  cancelling: boolean;
  fee: number;
  backToYouCents: number | null;
  crew: boolean;
  helperName: string | undefined;
}): string {
  if (o.cancelling) return wordInLang("jw.cx.cancelling", "Cancelling…");
  if (o.fee > 0) {
    const fee = `$${formatPriceExact(o.fee)}`;
    if (o.crew) return wordInLang("jw.cx.feeToCrew", `Cancel job · ${fee} kept for your crew`, { fee });
    const name = cancelHelprFirstName(o.helperName);
    return name
      ? wordInLang("jw.cx.feeToName", `Cancel job · ${fee} kept for ${name}`, { fee, name })
      : wordInLang("jw.cx.feeToHelpr", `Cancel job · ${fee} kept for your Helpr`, { fee });
  }
  if (o.backToYouCents !== null && o.backToYouCents > 0) {
    const amount = `$${formatPriceExact(o.backToYouCents / 100)}`;
    return wordInLang("jw.cx.refund", `Cancel · refund ${amount}`, { amount });
  }
  return wordInLang("jw.cx.cancelJob", "Cancel job");
}

/** JOB-427: the reason box says who reads it (poster_cancel_job stores it; the Helpr and applicants see it). */
export function cancelReasonLabel(hasHelper: boolean, helperName: string | undefined): string {
  if (!hasHelper) {
    return wordInLang("jw.cx.reasonApplicants", "Why are you cancelling? (optional) People who applied will see this.");
  }
  const name = cancelHelprFirstName(helperName);
  return name
    ? wordInLang("jw.cx.reasonToName", `Tell ${name} why (optional). They'll see this.`, { name })
    : wordInLang("jw.cx.reasonToHelpr", "Tell your Helpr why (optional). They'll see this.");
}

export const cancelReasonPlaceholder = (): string =>
  wordInLang("jw.cx.reasonPlaceholder", "Something came up and I don't need it done anymore.");
