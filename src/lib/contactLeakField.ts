// Contact-leak guard for the PUBLIC text fields — job title, job description,
// profile bio. Since 20260913020635 the database REJECTS a write to any of
// them that carries a phone number, email, payment app or off-platform
// phrase (check_violation 23514 from reject_contact_leak_in_job /
// _in_profile). Messages get hidden; a post or a bio has no recipient to
// hide it from, so it never lands at all.
//
// The client runs the same scanner (scanMessage, advisory) BEFORE submit so
// the user sees an inline field error and a fix, instead of a failed save.
// When the server still says no, its message is shown VERBATIM — it names
// the class and the field, and it is the authority.
import { wordInLang } from "@/lib/i18n/inLang";
import { scanMessage } from "./messageScanner";

export type ContactLeakField = "job title" | "job description" | "bio" | "materials note" | "access and parking notes" | "what you help with" | "area" | "business name" | "name";

/** The fields on a member's own profile (PRO-13, audit 12-27): the same words the server uses for them. */
const PROFILE_WHERE: Partial<Record<ContactLeakField, string>> = { bio: "your bio", "what you help with": "what you help with", area: "your area", "business name": "your business name", name: "your name" };

/** Inline error for a public text field, or null when it is clean. */
export function contactLeakFieldError(text: string, field: ContactLeakField): string | null {
  // A person can be called Zelle: in a name only a phone number or an email counts (the server's rule too, 20261228063354).
  const hits = scanMessage(text ?? "").filter((h) => field !== "name" || h.type === "phone_number" || h.type === "email");
  if (hits.length === 0) return null;
  const where = PROFILE_WHERE[field] ?? `the ${field}`;
  const fix = PROFILE_WHERE[field]
    ? "Keep contact details and payment off your profile; hiring and payment happen in the app."
    : "Keep contact details and payment off the post; hiring and payment happen in the app.";
  // JOB-059: the same sentence in Spanish; the label's words are keyed by the scanner's own type.
  const { label, match, type } = hits[0];
  return wordInLang("pjs.leak", `${label} in ${where} ("${match}"). ${fix}`, {
    label: wordInLang(label === "Asking to call" ? "pjs.leak.label.call" : `pjs.leak.label.${type}`, label),
    where: wordInLang(`pjs.leak.where.${field}`, where),
    match,
    fix: wordInLang(PROFILE_WHERE[field] ? "pjs.leak.fixBio" : "pjs.leak.fixPost", fix),
  });
}

/**
 * JOB-072: the two When-and-where notes the server scans too (reject_contact_leak_in_job reads materials_note; the
 * job_access_notes scan reads the access notes). The first one carrying contact details, with its field id and the
 * inline words, or null. The materials note counts only while "I'll provide materials" is on (else it isn't posted).
 */
export function notesContactLeak(notes: { includeMaterials?: boolean; materialsNote?: string; specialRequirements: string }): { id: "materials-note" | "requirements"; message: string } | null {
  const access = contactLeakFieldError(notes.specialRequirements, "access and parking notes");
  if (access) return { id: "requirements", message: access };
  const materials = notes.includeMaterials ? contactLeakFieldError(notes.materialsNote ?? "", "materials note") : null;
  return materials ? { id: "materials-note", message: materials } : null;
}

/** PRO-13: every public word on Edit profile. The first field carrying contact details, or null (the server refuses the same ones). */
export function profileContactLeak(p: { bio: string; skills: string; location: string; name: string; savedName?: string | null }): string | null {
  return contactLeakFieldError(p.bio, "bio") ?? contactLeakFieldError(p.skills, "what you help with") ?? contactLeakFieldError(p.location, "area")
    ?? (p.name === p.savedName ? null : contactLeakFieldError(p.name, "name")); // a name they aren't changing never blocks the save
}

/**
 * The server's own rejection message when a write was refused by the
 * contact-leak trigger; null for any other error. `code` is PostgREST's
 * SQLSTATE passthrough; the message text is the trigger's, user-readable.
 */
export function contactLeakRejectionMessage(err: unknown): string | null {
  const e = err as { code?: unknown; message?: unknown } | null | undefined;
  if (!e || e.code !== "23514" || typeof e.message !== "string") return null;
  // Q1461: the materials note and the access and parking notes are scanned too.
  return /(detected|mentioned) in (the job|your (bio|area|business name|name)|what you help with|the materials note|the access and parking notes)/i.test(e.message) ? e.message : null;
}
