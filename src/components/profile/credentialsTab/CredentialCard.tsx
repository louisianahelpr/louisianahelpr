import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Input } from "@/components/ui/input";
import { Upload, FileText, X, AlertTriangle } from "lucide-react";
import CredentialBadge from "@/components/CredentialBadge";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { formatShortDate } from "@/lib/format";
import { CREDENTIAL_REVIEW_WINDOW, CREDENTIAL_REVIEW_WINDOW_ES } from "@/lib/reviewSla";
import { formatBytes, kindNoun, type CredState, type Draft, type Kind } from "./credentialKinds";

/**
 * One credential's card on Licensed & Insured (license or insurance), moved out of CredentialsTab.tsx unchanged
 * (Q806, the god-component ratchet). CredentialsTab owns every state and handler; the card renders them.
 */
export function CredentialCard({
  kind,
  url,
  expiresAt = null,
  reason,
  state,
  draft,
  on,
  removing,
  addInputRefs,
  attachDoc,
  setIntent,
  discardDraft,
  openDoc,
  setPullBack,
}: {
  kind: Kind;
  url: string | null;
  /** The reviewer's expiry date for this document (profiles.<kind>_expires_at), shown once it is verified. */
  expiresAt?: string | null;
  reason: string | null;
  state: CredState;
  draft: Draft | undefined;
  on: boolean;
  removing: boolean;
  addInputRefs: MutableRefObject<Partial<Record<Kind, HTMLInputElement | null>>>;
  attachDoc: (file: File, kind: Kind) => boolean;
  setIntent: Dispatch<SetStateAction<Partial<Record<Kind, boolean>>>>;
  discardDraft: (kind: Kind) => void;
  openDoc: (path: string) => void;
  setPullBack: (kind: Kind) => void;
}) {
  const noun = kindNoun(kind);

  return (
    <div className="rounded-[20px] liquid-glass p-card space-y-4">
      <div className="min-w-0">
        {/* Status eyebrow removed (owner, 2026-08-29: "delete globally"). */}
        <h3
          className="font-sans font-bold leading-tight text-headline-card"
          style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
        >
          {kind === "license" ? wordInLang("jt.cred.professionalLicense", "Professional license") : wordInLang("jt.cred.insurance", "Insurance")}
        </h3>
        <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-credential-state-line={state}>
          {/* FTU-0657 (fix queue 12-3 Q3-03): with no eyebrow, this line says where a SENT document stands. */}
          {on && !draft && url && state === "review"
            ? wordInLang("cred.inReview", `Sent. In review. We usually check it ${CREDENTIAL_REVIEW_WINDOW}.`, { sla: getLang() === "es" ? CREDENTIAL_REVIEW_WINDOW_ES : CREDENTIAL_REVIEW_WINDOW })
            : on && !draft && url && state === "expired"
              ? wordInLang("cred.expiredOn", `Expired ${formatShortDate(expiresAt)}, so the badge is off your profile. Send the new one and it goes back up once we've checked it.`, { date: formatShortDate(expiresAt, getLang() === "es" ? "es-US" : "en-US") })
            : on && !draft && url && state === "verified"
              ? expiresAt
                ? kind === "insurance"
                  // FTU-0657 (Q3-03 review 4): insurance alone opens no job, so its line says "with your license".
                  ? wordInLang("cred.verifiedUntilInsurance", `Verified. With your license, it counts for licensed and insured jobs until ${formatShortDate(expiresAt)}.`, { date: formatShortDate(expiresAt) })
                  : wordInLang("cred.verifiedUntil", `Verified. It counts for licensed jobs until ${formatShortDate(expiresAt)}.`, { date: formatShortDate(expiresAt) })
                : wordInLang("cred.verified", "Verified. Your badge shows on your profile.")
              : !on
            // V-342 (fix queue 12-3 Q3-28): which license counts, which insurance, and that a photo or PDF works.
            ? kind === "license"
              ? wordInLang("cred.licenseIntro", "For trade work like electrical, plumbing, HVAC, roofing or contracting. For example, a Louisiana contractor or trade license. A driver's license doesn't count. Add a photo or PDF.")
              : wordInLang("cred.insuranceIntro", "General liability insurance: the one-page certificate your insurance agent can email you. Add a photo or PDF.")
            : kind === "license"
              ? wordInLang("cred.licenseAttach", "Attach your trade license as a photo or PDF, then send it for review to earn the badge.")
              : wordInLang("cred.insuranceAttach", "Attach your general liability certificate as a photo or PDF, then send it for review to earn the badge.")}
        </p>
        {/* V-343: show the badge being earned and what it gets you. The search has no licensed filter, so the line
            says only what is true: people hiring see it on your profile. */}
        {state !== "verified" && state !== "expired" && (
          <div className="mt-2 flex flex-wrap items-center gap-2" data-testid={`credential-badge-preview-${kind}`}>
            <CredentialBadge credentials={kind === "license" ? { is_licensed: true, license_status: "verified" } : { is_insured: true, insurance_status: "verified" }} />
            <span className="font-sans text-ds-12 text-muted-foreground">{wordInLang("cred.badgeBenefit", "People hiring see this badge on your profile.")}</span>
          </div>
        )}
      </div>

      {/* THE "ADD" BUTTON (owner, 2026-09-23, MORNING QUESTIONS 6 option b,
          Q142). This was an "I Am Licensed" / "I Am Insured" SWITCH, which
          looked like it set the badge. It never could: `is_licensed` /
          `is_insured` are server-owned (`prevent_self_escalation()` puts a
          member's write back, measured on prod 2026-09-23, Q99), and
          `trg_auto_pending_credentials` turns them on only when a document
          is SENT. So the control now says what it does: it opens the file
          picker, straight into the existing attach -> "Send for review"
          flow, and writes nothing itself.

          It is also where withdrawing a sent document leaves you (Q111):
          taking a copy back resets the row to is_<kind> = false, so the card
          returns here with the way to add a new one on screen, as the
          withdraw dialog promises. */}
      {!on && (
        <>
          <Button
            variant="outline"
            size="sm"
            className="w-full rounded-full"
            onClick={() => addInputRefs.current[kind]?.click()}
          >
            <Upload className="w-4 h-4" />
            {kind === "license" ? wordInLang("jt.cred.addLicense", "Add license") : wordInLang("jt.cred.addInsurance", "Add insurance")}
          </Button>
          <Input
            ref={(el) => { addInputRefs.current[kind] = el; }}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            data-credential-add={kind}
            aria-label={kind === "license" ? wordInLang("jt.cred.chooseYourLicenseDocument", "Choose your license document") : wordInLang("jt.cred.chooseYourInsuranceDocument", "Choose your insurance document")}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f || !attachDoc(f, kind)) return;
              // Local only, like every attached draft: the card opens on the
              // file you picked, and nothing reaches the server until Send.
              setIntent((prev) => ({ ...prev, [kind]: true }));
            }}
          />
        </>
      )}

      {on && (
        <div className="space-y-3">
          {draft ? (
            // ── Attached, NOT sent ──────────────────────────────────────
            <div
              className="flex items-center gap-3 rounded-ds-md p-3"
              style={{
                background: "hsl(var(--ivory-sand) / 0.55)",
                border: "0.5px dashed hsl(var(--bark) / 0.45)",
              }}
            >
              {draft.previewUrl ? (
                <img
                  src={draft.previewUrl}
                  alt={wordInLang("jt.cred.previewOfTheYouAttached", `Preview of the ${noun} you attached`, { noun })}
                  className="w-10 h-10 rounded-ds-sm object-cover shrink-0"
                  style={{ border: "0.5px solid hsl(var(--olivewood) / 0.16)" }}
                />
              ) : (
                <FileText className="w-5 h-5 text-primary shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-ds-13 font-medium text-foreground truncate">{draft.file.name}</p>
                <p className="text-ds-11 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                  {formatBytes(draft.file.size)} {wordInLang("jt.cred.onThisDeviceOnlyNot", "· on this device only — not sent yet")}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => discardDraft(kind)}
                aria-label={wordInLang("jt.cred.removeTheYouAttachedIt", `Remove the ${noun} you attached — it hasn't been sent`, { noun })}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ) : url ? (
            // ── Sent ────────────────────────────────────────────────────
            <div className="flex items-center gap-3 rounded-ds-md bg-card p-3">
              <FileText className="w-5 h-5 text-primary shrink-0" />
              <InlineTextButton
                onClick={() => openDoc(url)}
                className="flex-1 min-w-0 text-left text-ds-13 text-primary underline break-words"
              >
                {wordInLang("jt.cred.viewTheYouSent", `View the ${noun} you sent`, { noun })}
              </InlineTextButton>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setPullBack(kind)}
                disabled={removing}
                aria-label={
                  state === "review"
                    ? wordInLang("jt.cred.takeYourOutOfThe", `Take your ${noun} out of the review queue`, { noun })
                    : state === "verified"
                      ? wordInLang("jt.cred.removeYourVerifiedAndIts", `Remove your verified ${noun} and its badge`, { noun })
                      : wordInLang("jt.cred.removeTheWeCouldntVerify", `Remove the ${noun} we couldn't verify`, { noun })
                }
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ) : null}

          {/* Attach / replace. A rejected document keeps its row above (so
              the user can see what we looked at) AND gets a fresh picker,
              rather than forcing a delete-then-upload dance. */}
          {!draft && (!url || state === "rejected" || state === "expired") && (
            <label className="glass-field flex items-center justify-center gap-2 rounded-ds-md border-2 border-dashed border-[hsl(var(--border)/0.6)] px-4 py-6 cursor-pointer hover:border-primary/40 transition-colors">
              <Upload className="w-5 h-5 text-muted-foreground" />
              <span className="text-ds-13 font-medium">
                {state === "rejected" || state === "expired"
                  ? wordInLang("jt.cred.attachANewImageOr", `Attach a new ${noun} (image or PDF)`, { noun })
                  : wordInLang("jt.cred.attachImageOrPdf", `Attach ${noun} (image or PDF)`, { noun })}
              </span>
              <Input
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) attachDoc(f, kind);
                  e.target.value = "";
                }}
              />
            </label>
          )}

          {/* Only the REASON, never a second copy of the status word: the rejected banner above names the state
              (the eyebrow is gone, owner 2026-08-29). */}
          {state === "rejected" && reason && (
            <p className="inline-flex items-start gap-1.5 text-ds-11 text-[hsl(var(--destructive-ink))]/90">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{reason}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
