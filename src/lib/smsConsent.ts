/**
 * SMS alerts consent (owner, 2026-10-20). The exact wording next to the
 * unticked box, and the version the SERVER stamps on every opt-in
 * (public.set_sms_consent writes consent_text_version = 'sms-v2'; v1 offered nearby-job texts, dropped by the
 * owner 2026-10-23, migration 20261023181442).
 *
 * Changing the wording means a new version here AND in the migration
 * (src/test/smsAlerts.test.ts keeps them equal), and the same text is what the
 * owner submitted to Twilio's toll-free verification.
 */
export const SMS_CONSENT_TEXT_VERSION = "sms-v2";

/**
 * Q2870: the version the server stamps on an opt-in made from the SPANISH sentence below
 * (SMS_CONSENT_TEXT_BEFORE_LINKS_ES). The client sends set_sms_consent's p_lang ('es' or 'en'); the server
 * (migration 20261201083040) maps it to this name, so the record says which words the member agreed to.
 */
export const SMS_CONSENT_TEXT_VERSION_ES = "sms-v2-es";

/** The consent sentence, split so the two legal links can be real links. */
export const SMS_CONSENT_TEXT_BEFORE_LINKS =
  "Text me alerts from Louisiana Helpr about my jobs, offers and new messages at this number. Message frequency varies. Msg & data rates may apply. Reply STOP to cancel, HELP for help. Consent is not a condition of using Louisiana Helpr. See our";

/**
 * Audit 11-30 High #8: the SAME consent, sentence for sentence, for a member reading the app in Spanish (the box in
 * Notifications only; the public /sms-opt-in page Twilio reviewed keeps the English). Every legal element is kept:
 * who sends, what about, to this number, frequency varies, msg & data rates, the carrier keywords STOP and HELP
 * (left in English, the words the carriers act on), consent not a condition of use, and the Terms and Privacy links.
 * src/test/smsConsentSpanish.test.ts holds each element. The server stamps SMS_CONSENT_TEXT_VERSION_ES on it (Q2870).
 */
export const SMS_CONSENT_TEXT_BEFORE_LINKS_ES =
  "Envíenme alertas por texto de Louisiana Helpr sobre mis trabajos, ofertas y mensajes nuevos a este número. La frecuencia de los mensajes varía. Pueden aplicarse tarifas de mensajes y datos. Responda STOP para cancelar, HELP para obtener ayuda. El consentimiento no es una condición para usar Louisiana Helpr. Consulte nuestros";

/** The consent's three link words, by language: [Terms, "and", Privacy Policy]. */
export const SMS_CONSENT_LINK_WORDS = {
  en: ["Terms", "and", "Privacy Policy"],
  es: ["Términos", "y", "Política de privacidad"],
} as const;

/** The consent sentence before the links in the member's language. */
export function smsConsentBeforeLinks(lang: "en" | "es"): string {
  return lang === "es" ? SMS_CONSENT_TEXT_BEFORE_LINKS_ES : SMS_CONSENT_TEXT_BEFORE_LINKS;
}

export interface SmsConsent {
  phone_e164: string | null;
  sms_opt_in: boolean;
  opted_in_at: string | null;
  opted_out_at: string | null;
  opt_out_source: string | null;
  /** Asked for in the last 24 h and waiting for the phone to reply YES. */
  pending_phone: string | null;
  pending_since: string | null;
}

/** How long the card keeps re-reading a waiting confirmation (lead 2026-10-28: capped at 10 min; window focus still re-reads after). */
const SMS_CONFIRM_POLL_CAP_MS = 10 * 60_000;

/** A confirmation text is waiting (not yet YES) and was sent under 10 minutes ago. */
export function smsConfirmWaitingFresh(c: SmsConsent | undefined, now: number = Date.now()): boolean {
  // SET-05: also while texts are on and a new number is waiting (a member moving them to another phone).
  return !!c?.pending_phone && !!c.pending_since && now - Date.parse(c.pending_since) < SMS_CONFIRM_POLL_CAP_MS;
}

/** SET-05: /profile?tab=notifications&text_number=change opens the Text alerts card at "Change number". */
export const CHANGE_TEXT_NUMBER_PARAM = "text_number";

/** US numbers only, mirroring public.sms_normalize_phone. Null when invalid. */
export function normalizeUsPhone(input: string): string | null {
  const d = input.replace(/\D/g, "");
  const e = d.length === 10 ? `+1${d}` : d.length === 11 && d.startsWith("1") ? `+${d}` : null;
  return e && /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(e) ? e : null;
}

/** "+12255550123" -> "(225) 555-0123". */
export function formatUsPhone(e164: string | null): string {
  const m = e164?.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : "";
}

/**
 * A stored phone, as typed, shown the way people read one: "5045550199" ->
 * "(504) 555-0199" (app audit A3-L5, 2026-10-29). Display only: what is stored
 * is never rewritten. Anything that is not a valid US number (a half-typed
 * one, a foreign one) is shown exactly as it is.
 */
export function displayUsPhone(raw: string | null | undefined): string {
  const text = raw ?? "";
  return formatUsPhone(normalizeUsPhone(text)) || text;
}

/** Two phone strings name the same number (digits compared; "(504) 555-0199" = "5045550199"). */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = (a ?? "").replace(/\D/g, "");
  const db = (b ?? "").replace(/\D/g, "");
  return da === db;
}

export function parseSmsConsent(data: unknown): SmsConsent {
  const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    phone_e164: str(o.phone_e164),
    sms_opt_in: o.sms_opt_in === true,
    opted_in_at: str(o.opted_in_at),
    opted_out_at: str(o.opted_out_at),
    opt_out_source: str(o.opt_out_source),
    pending_phone: str(o.pending_phone),
    pending_since: str(o.pending_since),
  };
}
