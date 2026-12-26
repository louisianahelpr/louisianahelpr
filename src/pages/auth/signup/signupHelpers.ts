// Pure helpers extracted from src/pages/auth/Signup.tsx as the first step of
// breaking that 1267-line file apart. Nothing here touches React state —
// each function is a deterministic transform that can be unit-tested.
//
// Keep this file React-free so it can be imported by any sub-component
// (Step1/Step2/Step3) once those land in follow-up PRs.

import { toast } from "sonner";
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { editDistance } from "@/lib/editDistance";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export const SIGNUP_COOLDOWN_MS = 60_000; // 1 minute between attempts
export const SIGNUP_COOLDOWN_KEY = "helpr_signup_last";

/**
 * Validates a file against an allowlist of MIME types and the global
 * file-size cap. Surfaces a toast on failure (matches existing UX).
 * Returns true on pass, false on fail — caller bails out of the upload.
 */
export function validateFile(
  file: File,
  allowedTypes: string[],
  label: string,
): boolean {
  if (!allowedTypes.includes(file.type)) {
    toast.error(t("upload.fileType", { label }));
    return false;
  }
  if (file.size > MAX_FILE_SIZE) {
    toast.error(t("upload.fileSize", { label }));
    return false;
  }
  return true;
}

/**
 * Format a 10-digit US phone number into "(XXX) XXX-XXXX" as the user
 * types. Drops everything past the 10th digit; partial-input friendly so
 * `(504` and `(504) 555` both render correctly mid-typing.
 *
 * If the raw input has 11 digits starting with 1 (e.g. user pasted
 * "+1 (504) 555-1234"), drops the leading country-code 1 first so the
 * result is the local 10-digit number rather than a mis-grouped 10
 * digits including the country code.
 */
export function formatPhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  }
  digits = digits.slice(0, 10);
  if (digits.length === 0) return "";
  if (digits.length < 4) return `(${digits}`;
  if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/**
 * Read a File as base64 (without the `data:...,` prefix). Used to ship
 * file payloads through the complete-signup edge function which expects
 * raw base64 strings.
 */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    // FileReader has three terminal events; without onabort an aborted read
    // settles nothing and signup hangs after the account exists (CC-006).
    reader.onabort = () => reject(new Error("File read aborted"));
    reader.readAsDataURL(file);
  });
}

/**
 * Free-email domains we check signup addresses against. A mistyped domain
 * means the verification email never arrives — the single biggest silent
 * killer of activations — so we offer a one-tap correction.
 */
const POPULAR_EMAIL_DOMAINS = [
  "gmail.com",
  "yahoo.com",
  "hotmail.com",
  "outlook.com",
  "icloud.com",
  "aol.com",
  "live.com",
  "msn.com",
  "comcast.net",
  "att.net",
];

// Levenshtein edit distance: src/lib/editDistance.ts (shared with the 404's "Did you mean", FTU-1123).

/**
 * Real mail domains that sit within two edits of a popular provider and must
 * never be "corrected" (ymail.com is one edit from gmail.com, me.com two from
 * msn.com). Measured on prod 2026-10-25: rocketmail.com and
 * privaterelay.appleid.com addresses signed up and confirmed.
 */
export const KNOWN_EMAIL_DOMAINS = [
  "ymail.com",
  "rocketmail.com",
  "me.com",
  "mac.com",
  "googlemail.com",
  "sbcglobal.net",
  "bellsouth.net",
  "cox.net",
  "charter.net",
  "verizon.net",
  "protonmail.com",
  "proton.me",
  "privaterelay.appleid.com",
];

/**
 * If the email's domain looks like a near-miss of a popular provider
 * (e.g. "gmial.com" → "gmail.com"), return the corrected full address;
 * otherwise null. Suggests only for edit distance 1–2, and never when the
 * domain already matches a known provider exactly — legitimate custom
 * domains (further than 2 edits from any provider) are left untouched.
 */
export function suggestEmailCorrection(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).toLowerCase();
  if (!domain.includes(".") || POPULAR_EMAIL_DOMAINS.includes(domain) || KNOWN_EMAIL_DOMAINS.includes(domain)) return null;

  let best: string | null = null;
  let bestDist = Infinity;
  for (const candidate of POPULAR_EMAIL_DOMAINS) {
    const d = editDistance(domain, candidate);
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return best && bestDist >= 1 && bestDist <= 2 ? `${local}@${best}` : null;
}

/**
 * The typo check Continue must answer (lead, 2026-10-25: gmai.com and
 * icloud.con signed up past the old one-line hint, which sat under a green
 * check and was easy to miss; each made an account that never confirmed).
 * Returns the suggested address while the poster has neither taken it nor
 * said "keep it" for THIS exact address; null lets Continue go on.
 */
export function pendingEmailTypo(email: string, keptEmail: string | null): string | null {
  const suggestion = suggestEmailCorrection(email.trim());
  if (!suggestion) return null;
  return keptEmail !== null && keptEmail.trim().toLowerCase() === email.trim().toLowerCase() ? null : suggestion;
}

/**
 * The one password rule: 12 characters or more (owner 2026-12-22, FTU-1695 "passwords need length only").
 *
 * The Supabase project's own policy must say the same: Auth settings, minimum length 12, required characters NONE. It
 * cannot be read from this repo; it can be measured, because GoTrue refuses a short password with its rules in plain
 * text and creates nothing: POST /auth/v1/signup {"password":"a"} answers 422 weak_password and lists every rule. While
 * the project still asks for more, its refusal is restated under the password field (weakPasswordWords, authErrors.ts).
 *
 * Only a NEW password is held to this. Log in never checks it, so a member with an older password signs in as before.
 */
export const PASSWORD_MIN_LENGTH = 12;

/** FTU-0018 (audit 12-3): the rule in the form iOS and Chrome read (`passwordrules` on a new-password field). */
export const NEW_PASSWORD_RULES = `minlength: ${PASSWORD_MIN_LENGTH};`;

/**
 * The rule list, in ONE place: the sign-up gate, the reset gate, the list under the field, the strength meter and the
 * error line all read this array, so they cannot disagree with each other.
 *
 * `label` is the chip. `need` is the fragment that composes the sentence "Your password still needs 12 characters or
 * more."
 */
export interface PasswordRule {
  label: string;
  need: string;
  /** The dictionary key of `need`, so passwordProblem() speaks the member's language. */
  needKey: MsgKey;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    label: `${PASSWORD_MIN_LENGTH}+ characters`,
    need: `${PASSWORD_MIN_LENGTH} characters or more`,
    needKey: "pw.needLength",
    test: (p) => p.length >= PASSWORD_MIN_LENGTH,
  },
];

/** Every rule the password does not yet satisfy, in display order. */
export function unmetPasswordRules(password: string): readonly PasswordRule[] {
  return PASSWORD_RULES.filter((r) => !r.test(password));
}

/**
 * One sentence naming everything still missing, or null when the password
 * passes. Lists them rather than surfacing the first failure alone, so the user
 * fixes the password once instead of being walked through five rejections.
 */
export function passwordProblem(password: string): string | null {
  const unmet = unmetPasswordRules(password);
  if (unmet.length === 0) return null;
  const needs = unmet.map((r) => t(r.needKey, { n: PASSWORD_MIN_LENGTH }));
  const joined =
    needs.length === 1
      ? needs[0]
      : `${needs.slice(0, -1).join(", ")} ${t("pw.and")} ${needs[needs.length - 1]}`;
  return t("pw.stillNeeds", { needs: joined });
}

/**
 * Password strength score (0–4) + label for the strength meter. Length is the only rule, so the meter fills with length:
 * the top rung means "long enough" and is reached exactly when every rule passes, never before (the server would refuse
 * it) and never later (a passing password must not read "Weak" beside "Your password is long enough"). NEW-14 (audit
 * 12-25): rung 2 says "Weak" too; it said "Fair" on a 5-letter password the form refuses.
 */
export function passwordStrength(password: string): { score: number; label: string } {
  if (!password) return { score: 0, label: "" };
  const third = PASSWORD_MIN_LENGTH / 3;
  let score = Math.min(3, 1 + Math.floor(password.length / third));
  if (unmetPasswordRules(password).length === 0) score = 4;
  return { score, label: ["", "Weak", "Weak", "Almost", "Strong"][score] };
}

/** GoTrue's "this address already has an account" refusal from signUp. */
export function isAlreadyRegistered(message: string | undefined): boolean {
  return !!message && (message.includes("already registered") || message.includes("already been registered"));
}

/**
 * Hand Login its one-shot neutral note for the already-registered redirect.
 *
 * Privacy-first: signup must never confess whether an email is registered.
 * Cowork audit 2026-07-08 flagged the old "please log in" branch as an
 * enumeration oracle inconsistent with ForgotPassword's generic-success
 * pattern. Both flows now respond identically — an attacker probing signup vs
 * reset can't tell either way whether the address exists. A real logged-out
 * user who stumbles into this path is redirected to /login with the same
 * generic message they'd see on ForgotPassword — set here, read-and-cleared by
 * Login. Without it the user pressed "Create account" and silently arrived on
 * a different screen.
 */
export function noteSignupRedirect(): void {
  try {
    sessionStorage.setItem("helpr_signup_redirect", "1");
  } catch {
    // Silent by design: this only hands Login the one-shot neutral note
    // explaining the redirect. Losing it costs a line of copy — and must
    // never cost the redirect itself, which is the enumeration defence.
  }
}
