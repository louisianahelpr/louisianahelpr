/**
 * CARD_HOLD_COPY.postPromise (supabase/functions/_shared/cardHoldCopy.ts, shared with the edge functions) in the reader's
 * language (audit 12-1 High #4). English is the shared constant itself, so the two can never drift; Spanish reads
 * postJob.m.postPromise. Translation only: what is charged and when is unchanged.
 */
import "@/lib/i18n/enPostJob";
import { wordInLang } from "@/lib/i18n/inLang";

export function postPromiseInLang(english: string): string {
  return wordInLang("postJob.m.postPromise", english);
}
