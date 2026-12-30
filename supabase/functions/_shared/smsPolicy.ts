// SMS alerts: the pure parts, shared by send-sms-notification and
// twilio-inbound and unit-tested in src/test/smsPolicy.test.ts.
//
// PRIVACY RULE (owner, 2026-10-20): a text is built ONLY from a fixed phrase
// chosen by `kind`, plus a link made from our own app URL and a job uuid.
// A notification's title or body is never an input here: they carry full
// names, job titles and street addresses, and SMS is not end-to-end private.
//
// ZERO imports, so the edge harness and vitest load the real module.

/**
 * What a text is about: public.sms_kind_for() (20261021193738) decides it from
 * the notification's type and exact title. SMS_KIND_PHRASES lists exactly the
 * kinds that function returns, plus 'confirm' (src/test/smsAlerts.test.ts). There is no nearby-job kind: a
 * job_match notification is never texted (owner 2026-10-23, migration 20261023181442).
 */
export type SmsKind =
  | "message" | "job_offer" | "application" | "starting_soon" | "reschedule"
  | "dispute" | "job_cancelled" | "money_problem" | "payment_problem" | "job_update" | "needs_you" | "confirm_day" | "home_emergency" | "confirm";

export const SMS_KIND_PHRASES: Record<SmsKind, string> = {
  message: "You have a new message.",
  // F498/F499 (audit 11-10): every text now ends with the opt-out line, so each phrase is <=35 characters to keep a
  // job-link text in one 160-character segment.
  job_offer: "New job offer. Answer soon.",
  application: "Someone applied to your job.",
  starting_soon: "Your job starts soon.",
  // F500/F501/F498 (audit 11-10): plain words, and each names what is waiting.
  reschedule: "Someone asked to change a job time.",
  dispute: "A problem was reported on a job.",
  job_cancelled: "One of your jobs was cancelled.",
  money_problem: "A payout or payment needs you.",
  // MSG-10 (audit 12-25): the poster's own payment for a job (sms_kind_for, 20261226052721), never the payout words.
  payment_problem: "Your job payment didn't go through.",
  job_update: "There is an update on your job.",
  // A3-85 (owner 11-01): a step due before a deadline (answer an offer or a refund step, check out, hand over,
  // approve finished work). Migration 20261102002011.
  needs_you: "A reply or approval is due soon.",
  // JOB-632 (audit 12-03): the day-before confirm asks ("Still on for tomorrow?", "Confirm you'll be there", "Please
  // confirm"); a missed confirm reposts the job, so the text says what is due. Migration 20261217110650.
  confirm_day: "Confirm your job is still on.",
  // HOM-03 (audit 12-27): a tenant reported an emergency. Migration 20261228140254.
  home_emergency: "Emergency at your rental.",
  confirm: "",
};
const PHRASES = SMS_KIND_PHRASES;

/**
 * MNO-14 (messages audit 12-27): the same phrases for a member who uses the app in Spanish (profiles.language 'es'). Only
 * letters a plain text can carry (GSM-7 has no a, i, o or u with an accent; one makes it cost three texts), so each is worded
 * without them. The opt-in text stays in English: its words are the ones on file with the phone companies.
 */
export const SMS_KIND_PHRASES_ES: Record<Exclude<SmsKind, "confirm">, string> = {
  message: "Hay un mensaje nuevo para usted.",
  job_offer: "Oferta de trabajo. Responda pronto.",
  application: "Alguien quiere hacer su trabajo.",
  starting_soon: "Su trabajo empieza pronto.",
  reschedule: "Piden cambiar la hora de un trabajo.",
  dispute: "Hay un problema con un trabajo.",
  job_cancelled: "Uno de sus trabajos fue cancelado.",
  money_problem: "Debe revisar un pago.",
  payment_problem: "El pago de su trabajo fue rechazado.",
  job_update: "Hay novedades en su trabajo.",
  needs_you: "Debe responder o aprobar algo pronto.",
  confirm_day: "Confirme que su trabajo sigue en pie.",
  home_emergency: "Emergencia en su propiedad.",
};

/**
 * The double opt-in text, sent once when a member ticks the box. Alerts start
 * only after the phone replies YES with the 4-digit code in THIS text: the
 * code ties the YES to the account the confirmation was sent for, so another
 * account that asked for the same number cannot take the opt-in (lh-authz-rls
 * review of the SMS slice). Carries the CTIA disclosures (program, frequency,
 * rates, HELP, STOP); no link, so it cannot be mistaken for phishing.
 */
export function smsConfirmText(code: string): string {
  if (!/^\d{4}$/.test(code)) throw new Error("a confirmation code is 4 digits");
  // F499 (audit 11-10): one STOP/HELP/rates wording on every text (SMS_STOP_LINE, SMS_RATES_LINE).
  return `Louisiana Helpr: Reply YES ${code} for job and message alerts. Msg frequency varies. ${SMS_RATES_LINE} Reply HELP for help. ${SMS_STOP_LINE}`;
}

/** F499 (audit 11-10): the one opt-out wording; every text Helpr sends ends with it. */
const SMS_STOP_LINE = "Reply STOP to opt out.";
/** The same line in Spanish, as the Spanish opt-in says it (src/lib/smsConsent.ts). */
const SMS_STOP_LINE_ES = "Responda STOP para cancelar.";
/** F499: the one rates wording (spaced "Msg & data", never "Msg&data"). */
const SMS_RATES_LINE = "Msg & data rates may apply.";

/** The reply to a YES without the code (nothing changes). */
export const SMS_CONFIRM_HINT =
  "Louisiana Helpr: to turn on alerts, reply YES and the 4-digit code from our text, like YES 1234. Reply STOP to opt out.";

/** "YES 4821" (or START/OPTIN 4821) -> "4821"; anything else -> null. */
export function parseConfirmCode(body: unknown): string | null {
  if (typeof body !== "string") return null;
  const m = body.trim().replace(/[.!]+$/, "").match(/^(?:YES|START|OPTIN)\s+(\d{4})$/i);
  return m ? m[1] : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSmsKind(v: unknown): v is SmsKind {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(PHRASES, v);
}

/**
 * SHO-474: the fixed screens a claim's `link` may name (sms_claim_due, 20261206172242). Anything else in it is ignored,
 * so a notice's own link text can never reach a text.
 */
const SMS_FIXED_LINKS = new Set(["/shops/dashboard", "/declutter?tab=buying", "/declutter?tab=selling"]);

/** The in-app path a text links to. Only a well-formed uuid or a fixed screen in SMS_FIXED_LINKS is ever embedded. */
export function smsLinkPath(kind: SmsKind, jobId: unknown, link?: unknown): string {
  if (kind === "message") return "/messages";
  if (kind === "money_problem") return "/profile?tab=earnings";
  // HOM-03: the landlord's own list, where the emergency waits first.
  if (kind === "home_emergency") return "/rentals?tab=own";
  // MNO-06 (messages audit 12-27): the job's own page, which works for both sides. /jobs?job= opened the Helpr's Working
  // list first, so a poster looked at an empty page for up to 6 seconds before their job came up.
  // MSG-10: it has the pay button too, and My Posts leaves out a job whose payment failed.
  if (typeof jobId === "string" && UUID_RE.test(jobId)) return `/jobs/${jobId.toLowerCase()}`;
  if (kind === "payment_problem") return "/posts";
  // SHO-474: a shop's "answer the new order" reminder opens the shop's order list. DEC-457: a Declutter reminder opens
  // the member's own Buying or Selling tab, not Browse.
  if (kind === "needs_you" && typeof link === "string" && SMS_FIXED_LINKS.has(link)) return link;
  // A needs-you reminder with no job is a Declutter step (offer, refund, checkout, pickup).
  if (kind === "needs_you") return "/declutter";
  return "/jobs";
}

/**
 * The whole text. Kept under 160 GSM-7 characters so it is billed as one
 * segment (no emoji: one emoji turns the text into UCS-2 and 70-char segments).
 * The first text after an opt-in also says how to stop.
 */
export function buildSmsBody(input: {
  kind: SmsKind;
  jobId?: unknown;
  /** SHO-474: the claim's fixed screen ('/shops/dashboard'), or nothing. */
  link?: unknown;
  firstText: boolean;
  appUrl: string;
  /** The 4-digit code a confirmation text carries (kind 'confirm' only). */
  confirmCode?: unknown;
  /** profiles.language of the member it goes to; anything but 'es' is English. */
  language?: string | null;
}): string {
  if (input.kind === "confirm") return smsConfirmText(String(input.confirmCode ?? ""));
  const base = input.appUrl.replace(/\/+$/, "");
  const spanish = input.language === "es";
  const parts = ["Louisiana Helpr:", spanish ? SMS_KIND_PHRASES_ES[input.kind] : PHRASES[input.kind], `${base}${smsLinkPath(input.kind, input.jobId, input.link)}`];
  // F189 (owner UI audit 11-09): "Reply STOP to opt out." (it read "Reply STOP to stop.").
  // F499 (audit 11-10): EVERY text ends with the opt-out line (the rates line is in the opt-in text; a job link
  // leaves no room for it in one segment). `firstText` no longer changes the words.
  void input.firstText;
  parts.push(spanish ? SMS_STOP_LINE_ES : SMS_STOP_LINE);
  return parts.join(" ");
}

/**
 * The text the owner gets when someone writes to support (owner 10-30). Fixed words and a link, so nothing a member or
 * guest typed ever goes by SMS. The link is the Support inbox; a reply in a Team thread shows only in that thread, so it
 * links there (lead 10-30). Only a well-formed uuid is ever embedded.
 */
export function ownerSupportText(appUrl: string, teamThreadUserId?: unknown): string {
  const path = typeof teamThreadUserId === "string" && UUID_RE.test(teamThreadUserId)
    ? `/messages?teamThread=${teamThreadUserId.toLowerCase()}`
    : "/admin?view=support";
  return `New Helpr support message ${appUrl.replace(/\/+$/, "")}${path}`;
}

/**
 * ADM-05 (audit 2026-12-27): the owner's text for a member report or a new dispute. The same rules as the support text:
 * fixed words and a link to the screen that lists it, one segment. null = not one of these (a support message).
 */
export function ownerAlertText(appUrl: string, alert: unknown, jobId?: unknown, caseIn?: unknown): string | null {
  // Q2919: a danger said outside a report or dispute comes as 'safety' and names its page beside it (notify_ops_case_safety).
  const kind = alert === "safety" && (caseIn === "jobs" || caseIn === "declutter" || caseIn === "shops") ? `safety_${caseIn}` : alert;
  const [words, view] = kind === "report" ? ["A member sent a report", "?view=reports"]
    : kind === "safety" ? ["A member reported a safety problem", "?view=reports"]
    // The same danger, said in a job dispute: the case is on the Disputes page, not under Reports.
    : kind === "safety_dispute" ? ["A member reported a safety problem", "?view=disputes"]
    // Or in the note about a return that didn't happen: that case is under Stuck jobs.
    : kind === "safety_stalled" ? ["A member reported a safety problem", "?view=stalled"]
    // Q2919: said while leaving, cancelling or asking about a job (the job itself opens: there is no list of these), or in a
    // Declutter or Shops problem (their problems are at the top of those pages).
    : kind === "safety_jobs" ? ["A member reported a safety problem", `?view=jobs${typeof jobId === "string" && UUID_RE.test(jobId) ? `&job=${jobId.toLowerCase()}` : ""}`]
    : kind === "safety_declutter" ? ["A member reported a safety problem", "?view=declutter"]
    : kind === "safety_shops" ? ["A member reported a safety problem", "?view=shops"]
    : kind === "dispute" ?["New job dispute", "?view=disputes"]
    // The ordinary reports that came in between 9 PM and 8 AM, in one text at 8 AM (owner_texts_flush).
    : kind === "overnight" ? ["New reports came in overnight", "?view=reports"] : [null, null];
  return words ? `Helpr: ${words}. Look here: ${appUrl.replace(/\/+$/, "")}/admin${view}` : null;
}

/** The reply to HELP (sent as TwiML by twilio-inbound). */
export const SMS_HELP_REPLY =
  "Louisiana Helpr alerts: help at louisianahelpr.com/support or admin@louisianahelpr.com. Msg & data rates may apply. Reply STOP to opt out.";

/**
 * The reply to a confirmed opt-in ("YES <code>" that sms_inbound_keyword accepted). Twilio's A2P campaign review
 * requires an opt-in confirmation auto-reply (owner, 2026-10-23). One GSM-7 segment (<= 160).
 * Guard: src/test/smsPolicy.test.ts, src/test/edge/sms-alerts.test.ts.
 */
export const SMS_OPTED_IN_REPLY =
  "Louisiana Helpr: You're now signed up for job alert texts. Msg frequency varies. Msg & data rates may apply. Reply HELP for help. Reply STOP to opt out.";

export type InboundAction = "stop" | "start" | "help" | null;

// The CTIA / Twilio standard keyword sets. Matched on the whole trimmed body,
// case-insensitive, so "stop" opts out but "please don't stop" does not.
const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES", "OPTIN"]);
const HELP_WORDS = new Set(["HELP", "INFO"]);

export function classifyInboundKeyword(body: unknown): InboundAction {
  if (typeof body !== "string") return null;
  // "YES 4821": the keyword with the confirmation code (parseConfirmCode).
  const word = body.trim().replace(/[.!]+$/, "").replace(/\s+\d{4}$/, "").toUpperCase();
  if (STOP_WORDS.has(word)) return "stop";
  if (START_WORDS.has(word)) return "start";
  if (HELP_WORDS.has(word)) return "help";
  return null;
}

/** All three secrets present (the owner pastes them in Supabase > Edge Functions > Secrets). */
export function twilioConfig(get: (k: string) => string | undefined): {
  accountSid: string;
  authToken: string;
  messagingServiceSid: string;
} | null {
  const accountSid = get("TWILIO_ACCOUNT_SID")?.trim() ?? "";
  const authToken = get("TWILIO_AUTH_TOKEN")?.trim() ?? "";
  const messagingServiceSid = get("TWILIO_MESSAGING_SERVICE_SID")?.trim() ?? "";
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid) || !authToken || !/^MG[0-9a-f]{32}$/i.test(messagingServiceSid)) {
    return null;
  }
  return { accountSid, authToken, messagingServiceSid };
}

/**
 * Twilio's webhook signature: base64(HMAC-SHA1(authToken, url + each POST
 * param name+value, names sorted)). https://www.twilio.com/docs/usage/security
 */
export async function twilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
): Promise<string> {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  let bin = "";
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Escape text placed inside a TwiML <Message>. */
function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function twiml(message?: string): string {
  return message
    ? `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${xmlEscape(message)}</Message></Response>`
    : `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
}
