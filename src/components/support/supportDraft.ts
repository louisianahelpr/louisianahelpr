// What the support form holds and checks before it sends, out of SupportForm.tsx to keep that under the component size cap.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { findSupportTopic, type SupportTopicKey } from "@/lib/supportTopics";

// Kept in lockstep with the server-side bounds in
// supabase/functions/contact-support/index.ts. The server is the enforcer;
// these exist so the visitor is told what's wrong BEFORE a round trip.
const NAME_MIN = 2;
export const NAME_MAX = 100;
export const EMAIL_MAX = 254;
export const SUBJECT_MAX = 120;
const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 5000;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type FieldKey = "name" | "email" | "topic" | "subject" | "message";

export interface Draft {
  name: string;
  email: string;
  topic: SupportTopicKey | "";
  subject: string;
  message: string;
}

/** V-645 (Q3-17 review): a blank Subject sends the topic's English name ("Payments or payouts"), never a blank line. */
export function ticketSubject(draft: Pick<Draft, "topic" | "subject">): string {
  return draft.subject.trim() || (findSupportTopic(draft.topic)?.label ?? "");
}

/**
 * Field-by-field validation. `identified` is true when the sender is signed in
 * — their name and email come from their profile server-side, so the form
 * never asks for them and never validates them.
 */
export function validate(draft: Draft, identified: boolean): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};

  if (!identified) {
    const name = draft.name.trim();
    if (!name) errors.name = wl("fd.sup.err.name", "Please tell us your name.");
    else if (name.length < NAME_MIN) errors.name = wl("fd.sup.err.nameShort", "That name looks too short.");

    const email = draft.email.trim();
    if (!email) errors.email = wl("fd.sup.err.email", "We need an email address to reply to.");
    else if (!EMAIL_RE.test(email)) errors.email = wl("fd.sup.err.emailBad", "That doesn’t look like a valid email address.");
  }

  if (!draft.topic) errors.topic = wl("fd.sup.err.topic", "Choose what your message is about.");

  // V-645 (Q3-17 review): Subject is optional. "What's this about?" already asks that, so a second required box was
  // the same question twice. The owner made it required because tickets arrived with a blank subject line; a blank one
  // now sends the chosen topic's name instead (ticketSubject), so no ticket reaches the team without one.

  const message = draft.message.trim();
  if (!message) errors.message = wl("fd.sup.err.message", "Tell us what's going on.");
  else if (message.length < MESSAGE_MIN) {
    errors.message = wl("fd.sup.err.messageShort", `Please write at least ${MESSAGE_MIN} characters so we can help.`, { n: MESSAGE_MIN });
  }

  return errors;
}

/** GRO-12: the support form, aimed at someone who wants help posting a job (TellUsNeed.tsx). The words are not in it. */
export const NEED_SUPPORT_PATH = "/support?topic=job&subject=Help%20me%20post%20a%20job";

/**
 * GRO-12: what "Tell us what you need" typed, for the form to show before anything is sent. It arrives in router state,
 * never in the address (a link is no place for a phone number). An email also fills the guest's email box; a phone stays
 * in the message, where the team reads it. Null when the state is not ours.
 */
export function needDraft(state: unknown): { message: string; email: string } | null {
  const need = (state as { need?: Record<string, unknown> } | null)?.need;
  if (!need || typeof need !== "object") return null;
  const word = (k: string, max: number) => (typeof need[k] === "string" ? (need[k] as string).trim().slice(0, max) : "");
  const what = word("what", 500);
  const contact = word("contact", EMAIL_MAX);
  if (!what) return null;
  return { message: `${what}\n\nTown: ${word("town", 60)}\nReach me at: ${contact}`, email: EMAIL_RE.test(contact) ? contact : "" };
}

/** V-646: the support inbox, the same address the Terms name (TermsSection). Shown as text: mailto does nothing in the app. */
export const SUPPORT_EMAIL = "admin@louisianahelpr.com";
