import type { MsgKey } from "@/lib/i18n/en";

/**
 * FTU-1443: Stripe Identity's last_error.code (saved by stripe-idv-webhook in profiles.idv_failure_code) for the
 * failures a retake can fix, mapped to one plain line (docs.stripe.com/api/identity/verification_sessions/object).
 * Any other code (or none) returns null and the sheet keeps its "with our team" words.
 */
const MISS: Record<string, MsgKey> = {
  document_unverified_other: "idv.miss.document",
  document_expired: "idv.miss.expired",
  document_type_not_supported: "idv.miss.docType",
  selfie_face_mismatch: "idv.miss.selfieMatch",
  selfie_unverified_other: "idv.miss.selfie",
};

export function idvMissLine(code: string | null | undefined): MsgKey | null {
  if (!code) return null;
  return Object.prototype.hasOwnProperty.call(MISS, code) ? MISS[code] : null;
}
