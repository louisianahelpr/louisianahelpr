/**
 * CARD_HOLD_COPY.postPromise (supabase/functions/_shared/cardHoldCopy.ts, shared with the edge functions) in the reader's
 * language (audit 12-1 High #4). English is the shared constant itself, so the two can never drift; Spanish reads
 * postJob.m.postPromise. Translation only: what is charged and when is unchanged.
 */
import "@/lib/i18n/enPostJob";
import { wordInLang } from "@/lib/i18n/inLang";
import { CARD_HOLD_COPY } from "../../supabase/functions/_shared/cardHoldCopy";

/** `bank`: the payment page shows bank (bankPayShown, JOB-112), so the line says when a bank payment is charged too. */
export function postPromiseInLang(bank = false): string {
  if (bank) return wordInLang("postJob.m.postPromiseBank", CARD_HOLD_COPY.postPromiseBank);
  return wordInLang("postJob.m.postPromise", CARD_HOLD_COPY.postPromise);
}

/** Review's line: when you're charged, without the hold (its card or pay button says that once). */
export function postPromiseChargeInLang(bank = false): string {
  if (bank) return wordInLang("postJob.m.postPromiseChargeBank", CARD_HOLD_COPY.postPromiseChargeBank);
  return wordInLang("postJob.m.postPromiseCharge", CARD_HOLD_COPY.postPromiseCharge);
}
