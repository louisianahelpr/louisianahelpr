import { caughtMessage } from "./caughtMessage.ts";

/**
 * What a failed send means for the message (BDQ-05).
 *
 *   refused      the sender said no to THIS message (a bad address, a body it will not take). The same message fails
 *                the same way every time, so it counts, and after MAX_REFUSALS it goes to the dead pile.
 *   already_sent the sender knows this message's idempotency key and took it before; only our own note was lost.
 *   sender_down  everything else: no answer, a timeout, a 5xx, a rejected key, a used-up quota. Nothing is wrong with
 *                the message, so nothing counts against it and it waits.
 *
 * An unknown answer is 'sender_down' on purpose: waiting costs minutes, a wrong 'refused' costs the email.
 */
export type SendFailure = "refused" | "already_sent" | "sender_down";

export function classifySendFailure(error: unknown): SendFailure {
  const status = error && typeof error === "object" && "status" in error ? Number((error as { status: unknown }).status) : 0;
  const text = caughtMessage(error);
  if (status === 409 && text.includes("invalid_idempotent_request")) return "already_sent";
  // Resend answers a dead API key with 400 "API key is invalid" (its errors page, read 2026-12-28): that is every email's
  // trouble, never this one's.
  if (/api key/i.test(text)) return "sender_down";
  if (status === 400 || status === 413 || status === 422) return "refused";
  return "sender_down";
}
