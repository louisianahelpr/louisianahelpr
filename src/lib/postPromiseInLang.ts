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

/** JOB-099: what a gift card leaves to pay, said on the price step and on Review. `held`: the card hold is on. */
export function giftRestInLang(held: boolean, bank = false): string {
  if (!held) return wordInLang("postJob.m.giftRest", CARD_HOLD_COPY.giftRest);
  if (bank) return wordInLang("postJob.m.giftRestHeldBank", CARD_HOLD_COPY.giftRestHeldBank);
  return wordInLang("postJob.m.giftRestHeld", CARD_HOLD_COPY.giftRestHeld);
}

/** Review's line: when you're charged, without the hold (its card or pay button says that once). */
export function postPromiseChargeInLang(bank = false): string {
  if (bank) return wordInLang("postJob.m.postPromiseChargeBank", CARD_HOLD_COPY.postPromiseChargeBank);
  return wordInLang("postJob.m.postPromiseCharge", CARD_HOLD_COPY.postPromiseCharge);
}

/** The cancel toast of a held job whose gift was only set aside (JOB-099): the hold is let go and the gift goes back. */
export function heldGiftBackInLang(): string {
  return wordInLang("jw.cx.heldGiftBack", "Job cancelled. Your card was not charged, and the hold on it is let go within about 10 minutes. The gift you set aside goes back to your gift balance within the hour.");
}
