import { contactLeakRejectionMessage } from "@/lib/contactLeakField";
import { credentialExpired, credentialLive } from "@/lib/credentialDates";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isBrowserImagePath, isStorageObjectPath, openableDocumentUrl, safeDocumentUrl } from "@/lib/storagePath";
import { useSinglePhotoViewer } from "@/components/useInAppPhotoViewer";
import { useDocumentViewer } from "@/components/documents/useDocumentViewer";
import { documentName } from "@/lib/documentKind";
import { unwrapMutationRow, mutationErrorMessage } from "@/lib/mutationResult";
import { unwrap } from "@/lib/supabaseResult";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { Lock } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { queryKeys } from "@/lib/queryKeys";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { CredentialsLoadFailed, CredentialsLoading, credentialsTitle } from "@/components/profile/credentialsTab/CredentialsLoadFailed";
import { userFacingError } from "@/lib/userFacingError";
import { CredentialCard } from "@/components/profile/credentialsTab/CredentialCard";
import { CredentialsSummaryCard, ReverifyBanner, SendForReviewBar } from "@/components/profile/credentialsTab/CredentialsNotices";
import { CREDENTIAL_REVIEW_WINDOW } from "@/lib/reviewSla";
import { ExpiringSoonNotice } from "@/components/profile/credentialsTab/ExpiringSoonNotice";
import { kindNoun, type CredState, type Draft, type Kind } from "@/components/profile/credentialsTab/credentialKinds";

interface CredentialFields {
  is_licensed: boolean;
  is_insured: boolean;
  license_url: string | null;
  insurance_url: string | null;
  license_status: string;
  insurance_status: string;
  license_rejection_reason: string | null;
  insurance_rejection_reason: string | null;
  business_name: string | null; // Optional company name off the licence / COI. Public only once verified.
  license_expires_at?: string | null; insurance_expires_at?: string | null; // FTU-0657: the card's "until {date}"
}

const MAX_BUSINESS_NAME = 80;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const DOC_EXT_BY_TYPE: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const MAX_SIZE = 5 * 1024 * 1024;
const SELECT_COLS =
  "is_licensed,is_insured,license_url,insurance_url,license_status,insurance_status,license_rejection_reason,insurance_rejection_reason,business_name,license_expires_at,insurance_expires_at";

const EMPTY: CredentialFields = {
  is_licensed: false,
  is_insured: false,
  license_url: null,
  insurance_url: null,
  license_status: "none",
  insurance_status: "none",
  license_rejection_reason: null,
  insurance_rejection_reason: null,
  business_name: null,
};

export function CredentialsTab({ userId, onBack }: { userId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const photoViewer = useSinglePhotoViewer();
  const docs = useDocumentViewer();
  const [removing, setRemoving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Documents picked on this device and not yet sent.
  const [drafts, setDrafts] = useState<Partial<Record<Kind, Draft>>>({});
  // Which SENT document the user is asking to pull back (drives the confirm).
  const [pullBack, setPullBack] = useState<Kind | null>(null);
  // Business name — same draft-then-send shape as the documents: typing is
  // local, nothing reaches the row until Save. `null` = not yet seeded from
  // the server row (the query is still in flight or the user hasn't typed).
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [renameConfirm, setRenameConfirm] = useState(false);

  // React Query cache — renders instantly on revisit, refetches in background.
  const { data: fetched, isError: loadFailed, refetch } = useQuery({
    queryKey: queryKeys.credentials.byUser(userId),
    queryFn: async () => {
      const result = await supabase
        .from("profiles")
        .select(SELECT_COLS)
        .eq("user_id", userId)
        .maybeSingle();
      const row = unwrap(result);
      return (row as CredentialFields) ?? EMPTY;
    },
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });

  // Render the form immediately with empty defaults; no full-page spinner.
  const data: CredentialFields = fetched ?? EMPTY;
  // `?? false`, not the raw column. Both are nullable, so before the row loads
  // `checked` was `undefined` — which makes Radix's Switch UNCONTROLLED — and
  // then became a boolean once data arrived, flipping it to controlled. React
  // warns on that switch ("Switch is changing from controlled to uncontrolled")
  // and, more practically, an uncontrolled toggle silently keeps its own state,
  // so a fast tap during load could disagree with the server.
  // The switch is ON when the ROW says so, or when the user has switched it on
  // in this visit to reach the attach area (`intent`, never persisted). The
  // row's `is_licensed` / `is_insured` are server-owned: the BEFORE UPDATE
  // trigger `prevent_self_escalation()` puts them back for every non-admin
  // (Q99, measured on prod 2026-09-23: `PATCH {is_licensed:true}` returned 200
  // with `is_licensed:false`). They turn true only when a document is sent —
  // `trg_auto_pending_credentials` stamps them with the 'pending' status. So
  // switching on saves nothing, and after a reload the switch shows what the
  // row holds, never a value the database refused.
  const [intent, setIntent] = useState<Partial<Record<Kind, boolean>>>({});
  // The hidden file inputs behind the "Add license" / "Add insurance" buttons.
  const addInputRefs = useRef<Partial<Record<Kind, HTMLInputElement | null>>>({});
  const licensedOn = (data.is_licensed ?? false) || !!intent.license;
  const insuredOn = (data.is_insured ?? false) || !!intent.insurance;

  /** Put the row the database RETURNED into the cache — never the request. */
  const setFromRow = (row: CredentialFields) => {
    qc.setQueryData<CredentialFields>(queryKeys.credentials.byUser(userId), row);
  };

  const fieldsFor = (kind: Kind) =>
    kind === "license"
      ? { on: licensedOn, url: data.license_url, status: data.license_status, reason: data.license_rejection_reason, expires: data.license_expires_at }
      : { on: insuredOn, url: data.insurance_url, status: data.insurance_status, reason: data.insurance_rejection_reason, expires: data.insurance_expires_at };

  const stateOf = (kind: Kind): CredState => {
    const { on, url, status, expires } = fieldsFor(kind);
    if (!on) return "off";
    if (drafts[kind]) return "attached";
    if (!url) return "empty";
    if (status === "verified") return credentialExpired(status, expires) ? "expired" : "verified";
    if (status === "rejected") return "rejected";
    // A document IS on the row, so "empty" is never true from here down. The
    // old fallthrough returned "empty" for any status the client hadn't seen
    // yet (including the brief 'none' window before `trg_auto_pending_
    // credentials` stamps 'pending'), which printed "Not added yet" directly
    // above the "View the license you sent" link on the very same card.
    return "review";
  };

  // ── Attach (local only) ────────────────────────────────────────────────
  const validate = (file: File, label: string): boolean => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error(wordInLang("jt.cred.mustBeJpgPngWebp", `${label}: must be JPG, PNG, WEBP, or PDF.`, { doc: label }));
      return false;
    }
    if (file.size > MAX_SIZE) {
      toast.error(wordInLang("jt.cred.mustBeUnder5Mb", `${label}: must be under 5 MB.`, { doc: label }));
      return false;
    }
    return true;
  };

  const attachDoc = (file: File, kind: Kind): boolean => {
    if (!validate(file, kind === "license" ? wordInLang("jt.cred.license", "License") : wordInLang("jt.cred.insurance", "Insurance"))) return false;
    setDrafts((prev) => {
      const existing = prev[kind];
      if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl);
      return {
        ...prev,
        [kind]: {
          file,
          previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
        },
      };
    });
    return true;
  };

  const discardDraft = (kind: Kind) => {
    setDrafts((prev) => {
      const existing = prev[kind];
      if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl);
      const next = { ...prev };
      delete next[kind];
      return next;
    });
  };

  // Object URLs outlive the component unless revoked, so a user who attaches a
  // few photos and leaves would leak them for the life of the tab.
  const draftsRef = useRef(drafts);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  useEffect(
    () => () => {
      Object.values(draftsRef.current).forEach((d) => {
        if (d?.previewUrl) URL.revokeObjectURL(d.previewUrl);
      });
    },
    [],
  );

  const draftKinds = useMemo(
    () => (["license", "insurance"] as Kind[]).filter((k) => !!drafts[k]),
    [drafts],
  );

  // ── Send for review (the only thing that touches the server) ───────────
  const submitForReview = async () => {
    if (draftKinds.length === 0 || submitting) return;
    setSubmitting(true);
    const uploaded: { kind: Kind; path: string }[] = [];
    let linked = false;
    try {
      for (const kind of draftKinds) {
        const draft = drafts[kind]!;
        // The extension comes from the (already validated) MIME type, never the
        // file name: auto_pending_credentials() refuses any path that is not
        // `<uid>/credentials/<kind>-<13 digits>.<pdf|png|jpg|jpeg|webp|heic>`
        // (Q127), and a file named "scan" or "id.pdf.exe" would not match.
        const ext = DOC_EXT_BY_TYPE[draft.file.type] ?? "pdf";
        const path = `${userId}/credentials/${kind}-${Date.now()}.${ext}`;
        // Store the storage PATH (not a signed URL) — user-documents is a
        // private bucket as of 2026-05-05; signed URLs are minted on demand
        // at view time via openDoc() below.
        const { error: upErr } = await supabase.storage
          .from("user-documents")
          .upload(path, draft.file, { upsert: true, contentType: draft.file.type, cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL });
        if (upErr) throw upErr;
        uploaded.push({ kind, path });
      }

      // ONE update carrying every attached document, so a helper who has both
      // lands in the admin queue as a single submission rather than two
      // staggered reviews.
      // Only the document paths. `is_licensed` / `is_insured` and the status
      // columns are server-owned (`prevent_self_escalation()` resets them for
      // a member); `trg_auto_pending_credentials` sets `is_<kind> = true` and
      // `<kind>_status = 'pending'` itself when the path changes — measured on
      // prod 2026-09-23 with helper-e2e.
      const update: Partial<CredentialFields> = {};
      uploaded.forEach(({ kind, path }) => {
        if (kind === "license") update.license_url = path;
        else update.insurance_url = path;
      });
      // The file is already in storage by this point — this is the write that
      // actually submits it for review. A zero-row update returns
      // error === null, so the returned row is required, and it is what the
      // card shows: the status the triggers stamped, not a local guess.
      const saved = unwrapMutationRow<CredentialFields>(
        await supabase.from("profiles").update(update).eq("user_id", userId).select(SELECT_COLS),
        {
          action: wordInLang("jt.cred.submitYourCredentials", "submit your credentials"),
          rejectedMessage: wordInLang("jt.cred.yourDocumentsUploadedButThey", "Your documents uploaded, but they couldn't be submitted for review — please try again."),
          context: { userId },
        },
      );
      linked = true;
      setFromRow(saved);
      draftKinds.forEach(discardDraft);
      void qc.invalidateQueries({ queryKey: queryKeys.credentials.byUser(userId) });
      hapticSuccess();
    } catch (err) {
      hapticError();
      toast.error(userFacingError(err, wordInLang("jt.cred.couldntSendYourDocumentsTry", "Couldn’t send your documents. Try again.")));
      // Objects we uploaded but couldn't attach to the profile are
      // unreferenced. Clear them so a failed send doesn't litter the private
      // bucket; the drafts stay put so the retry works.
      if (!linked && uploaded.length > 0) {
        await supabase.storage.from("user-documents").remove(uploaded.map((u) => u.path));
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Generate a 5-minute signed URL on demand so the user can view a document
  // they already sent. Bucket is private; clients can't construct the URL
  // themselves. RLS lets owners read their own paths.
  const openDoc = async (path: string) => {
    // A photo of the document opens in the app's own viewer (owner 2026-11-15: "when I click a picture it takes me out
    // of the website into Supabase").
    if (isBrowserImagePath(path)) {
      if (!isStorageObjectPath(path)) {
        const safe = safeDocumentUrl(path);
        if (safe) photoViewer.show(safe, wordInLang("jt.cred.yourDocument", "Your document"));
        else toast.error(wordInLang("jt.cred.thisDocumentLinkIsntOne", "This document link isn’t one we can open."));
        return;
      }
      await photoViewer.showSigned(async () => {
        const { data, error } = await supabase.storage.from("user-documents").createSignedUrl(path, 300);
        return error || !data ? null : data.signedUrl;
      }, wordInLang("jt.cred.yourDocument", "Your document"), () => toast.error(wordInLang("jt.cred.couldntGenerateAViewLink", "Couldn’t generate a view link.")));
      return;
    }
    // A PDF, Word file or HEIC opens in the app's own document viewer (owner 2026-11-15). Only a storage path is
    // signed; any other value opens only if it passes safeDocumentUrl; a data: document opens as blob: (Q295).
    const label = documentName(path);
    if (!isStorageObjectPath(path)) {
      const safe = openableDocumentUrl(path);
      if (safe) docs.show(safe, label);
      else toast.error(wordInLang("jt.cred.thisDocumentLinkIsntOne", "This document link isn’t one we can open."));
      return;
    }
    const { data: signed, error } = await supabase.storage
      .from("user-documents")
      .createSignedUrl(path, 300);
    if (error || !signed) {
      toast.error(wordInLang("jt.cred.couldntGenerateAViewLink", "Couldn’t generate a view link."));
      return;
    }
    docs.show(signed.signedUrl, label);
  };

  /**
   * Pull a SENT document back. This is real, not cosmetic: clearing
   * `<kind>_url` fires `trg_auto_pending_credentials`, which resets the status
   * to 'none' and `is_<kind>` to false, so the row drops out of
   * `get_pending_credentials()` and any live badge disappears. That is exactly
   * why it now goes through a confirm — the old bare × gave no clue whether it
   * retracted anything.
   */
  const removeSentDoc = async (kind: Kind) => {
    setRemoving(true);
    // Only the path. Clearing it makes `trg_auto_pending_credentials` set
    // `is_<kind> = false` and `<kind>_status = 'none'`; the protected columns
    // this used to send too were reset by `prevent_self_escalation()` anyway.
    const update: Partial<CredentialFields> =
      kind === "license" ? { license_url: null } : { insurance_url: null };
    // A withdrawal that matches zero rows returns error === null, and the badge
    // would disappear locally while the document stayed live on the profile —
    // so the row is required, and the card shows what it says.
    let saved: CredentialFields;
    try {
      saved = unwrapMutationRow<CredentialFields>(
        await supabase.from("profiles").update(update).eq("user_id", userId).select(SELECT_COLS),
        {
          action: wordInLang("jt.cred.withdrawThisDocument", "withdraw this document"),
          rejectedMessage: wordInLang("jt.cred.weCouldntWithdrawThatDocument", "We couldn't withdraw that document — please refresh and try again."),
          context: { userId, kind },
        },
      );
    } catch (err) {
      setRemoving(false);
      hapticError();
      toast.error(mutationErrorMessage(err, wordInLang("jt.cred.weCouldntUpdateYourCredentials", "Couldn’t update your credentials. Try again.")));
      return;
    }
    setRemoving(false);
    setIntent((prev) => ({ ...prev, [kind]: false }));
    setFromRow(saved);
    void qc.invalidateQueries({ queryKey: queryKeys.credentials.byUser(userId) });
  };

  // Re-verify reminder: a credential came back rejected. The 30-day expiry warning is ExpiringSoonNotice (FTU-0658).
  const licRejected = data.license_status === "rejected";
  const insRejected = data.insurance_status === "rejected";
  const showReverifyBanner = licRejected || insRejected;
  const reverifyKind = licRejected && insRejected ? "both" : licRejected ? "license" : "insurance";
  // FTU-0660: "fixes the reason below" only when a rejected document actually carries a reason.
  const reverifyHasReason = (licRejected && !!data.license_rejection_reason?.trim()) || (insRejected && !!data.insurance_rejection_reason?.trim());

  // Confirm copy is state-specific: withdrawing something nobody has looked at
  // yet is not the same act as pulling a live badge off your profile.
  const pullBackState = pullBack ? stateOf(pullBack) : null;
  const pullBackNoun = pullBack ? kindNoun(pullBack) : "";

  const licVerified = data.is_licensed && credentialLive(data.license_status, data.license_expires_at);
  const insVerified = data.is_insured && credentialLive(data.insurance_status, data.insurance_expires_at);
  const anyVerified = licVerified || insVerified;

  // ── Business name ──────────────────────────────────────────────────────
  // Offered only to someone who has claimed a credential: a sole trader with no
  // licence and no COI has no company to name.
  const savedName = data.business_name ?? "";
  const nameValue = nameDraft ?? savedName;
  const trimmedName = nameValue.trim();
  const nameTooLong = trimmedName.length > MAX_BUSINESS_NAME;
  const nameDirty = trimmedName !== savedName.trim();
  // Saving a NEW name over a live badge re-opens review — the same thing that
  // happens when the document changes (`trg_auto_pending_credentials`). Warn
  // before it happens rather than after the badge disappears.
  const renameCostsBadge = nameDirty && anyVerified;

  const saveBusinessName = async () => {
    if (!nameDirty || nameTooLong || savingName) return;
    setSavingName(true);
    const next = trimmedName === "" ? null : trimmedName;
    // A rename that matches zero rows (stale id, RLS) returns error === null,
    // and "Saved." would show for a write that never happened — so the row is
    // required, same as the rest of this file since 2a1964cc5.
    let saved: CredentialFields;
    try {
      saved = unwrapMutationRow<CredentialFields>(
        await supabase.from("profiles").update({ business_name: next }).eq("user_id", userId).select(SELECT_COLS),
        {
          action: wordInLang("jt.cred.saveYourBusinessName", "save your business name"),
          rejectedMessage: wordInLang("jt.cred.weCouldntSaveYourBusiness", "Couldn’t save your business name. Try again."),
          context: { userId },
        },
      );
    } catch (err) {
      setSavingName(false);
      hapticError();
      toast.error(contactLeakRejectionMessage(err) ?? mutationErrorMessage(err, wordInLang("jt.cred.weCouldntSaveYourBusiness", "Couldn’t save your business name. Try again.")));
      return;
    }
    setSavingName(false);
    // The server's own row, so the badge doesn't look verified for a beat
    // after the trigger already sent it back to review.
    setFromRow(saved);
    setNameDraft(null);
    void qc.invalidateQueries({ queryKey: queryKeys.credentials.byUser(userId) });
    hapticSuccess();
    // FTU-0660 / FTU-1405: toast.success with no action is a no-op app-wide (toastPolicy), so this never showed.
    // A badge going back to review is news; a plain save stays quiet, the field already shows it.
    if (anyVerified) toast(wordInLang("cred.savedReview", "Saved. Your badge is back in review while we check the new name."));
  };

  // FTU-1404 (Q4-09) / FTU-0659 (Q3-03): a failed or unfinished read is unknown, never the empty "Add license" cards.
  if (!fetched) return loadFailed ? <CredentialsLoadFailed onBack={onBack} onRetry={() => { void refetch(); }} /> : <CredentialsLoading onBack={onBack} />;

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={credentialsTitle()} onBack={onBack} />
      <WhoItsFor tab="credentials" />
      {photoViewer.viewer}
      {docs.viewer}

      <BrandConfirmDialog
        open={pullBack !== null}
        onOpenChange={(open) => { if (!open) setPullBack(null); }}
        title={
          pullBackState === "verified"
            ? wordInLang("jt.cred.removeYourVerified", `Remove your verified ${pullBackNoun}?`, { noun: pullBackNoun })
            : pullBackState === "review"
              ? wordInLang("jt.cred.takeThisOutOfReview", "Take this out of review?")
              : wordInLang("jt.cred.removeThisDocument", "Remove this document?")
        }
        description={
          pullBackState === "verified"
            ? wordInLang("jt.cred.yourBadgeComesOff", `Your badge comes off your profile straight away. A new ${pullBackNoun} would have to be reviewed again before it comes back.`, { noun: pullBackNoun })
            : pullBackState === "review"
              ? wordInLang("jt.cred.wellPullYour", `We'll pull your ${pullBackNoun} out of the review queue. Nothing has been verified yet, so nothing you've earned is lost — you can attach a new copy any time.`, { noun: pullBackNoun })
              : wordInLang("jt.cred.wellClearThe", `We'll clear the ${pullBackNoun} we couldn't verify so you can attach a new one.`, { noun: pullBackNoun })
        }
        primaryLabel={pullBackState === "review" ? wordInLang("jt.cred.takeItBack", "Take it back") : wordInLang("jt.cred.remove", "Remove")}
        primaryTone={pullBackState === "verified" ? "sienna" : "bark"}
        primaryHaptic={pullBackState === "verified" ? "warning" : "medium"}
        primaryDisabled={removing}
        onPrimary={() => {
          const kind = pullBack;
          setPullBack(null);
          if (kind) void removeSentDoc(kind);
        }}
        secondaryLabel={wordInLang("jt.cred.cancel", "Cancel")}
      />

      {showReverifyBanner && <ReverifyBanner kind={reverifyKind} hasReason={reverifyHasReason} />}
      <ExpiringSoonNotice licenseExpiresAt={data.license_expires_at ?? null} insuranceExpiresAt={data.insurance_expires_at ?? null} licVerified={licVerified} insVerified={insVerified} />

      <CredentialsSummaryCard anyVerified={anyVerified} licVerified={licVerified} insVerified={insVerified} businessName={data.business_name} />

      {/* V-344: the line that makes uploading feel safe sits up top at body size, not small and grey at the bottom. */}
      <div className="flex items-start gap-2.5 px-1" data-testid="credentials-privacy">
        <Lock className="w-4 h-4 shrink-0 mt-0.5 text-foreground" aria-hidden />
        <p className="font-sans leading-snug text-ds-14 text-foreground">
          {wordInLang("cred.privacy", "Only the Louisiana Helpr team sees your documents. They're never shown on your profile.")}
        </p>
      </div>

      <CredentialCard
            kind="license"
            url={fieldsFor("license").url} expiresAt={data.license_expires_at ?? null}
            reason={fieldsFor("license").reason}
            state={stateOf("license")}
            draft={drafts.license}
            on={licensedOn}
            removing={removing}
            addInputRefs={addInputRefs}
            attachDoc={attachDoc}
            setIntent={setIntent}
            discardDraft={discardDraft}
            openDoc={openDoc}
            setPullBack={setPullBack}
          />
      <CredentialCard
            kind="insurance"
            url={fieldsFor("insurance").url} expiresAt={data.insurance_expires_at ?? null}
            reason={fieldsFor("insurance").reason}
            state={stateOf("insurance")}
            draft={drafts.insurance}
            on={insuredOn}
            removing={removing}
            addInputRefs={addInputRefs}
            attachDoc={attachDoc}
            setIntent={setIntent}
            discardDraft={discardDraft}
            openDoc={openDoc}
            setPullBack={setPullBack}
          />

      {/* Business name — offered ONLY once a credential is claimed. The name
          on a licence or COI is part of what the admin verifies, so it lives
          on this screen with the documents rather than in general profile
          settings, and it re-enters review when it changes. */}
      {(licensedOn || insuredOn) && (
        <div className="rounded-[20px] liquid-glass p-card space-y-3">
          <div>
            {/* Small-caps "Optional" eyebrow removed at the owner's direction
                (2026-08-27). The field is not required anywhere and the
                Business Name label below is its own heading. */}
            <Label
              htmlFor="business-name"
              className="font-sans font-bold leading-tight cursor-pointer text-headline-card"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              {wordInLang("jt.cred.businessName", "Business name")}
            </Label>
            <p className="font-sans mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {anyVerified
                ? wordInLang("jt.cred.shownBesideYourVerifiedBadge", "Shown beside your verified badge, so people hiring see who's licensed — not just that someone is.")
                : wordInLang("jt.cred.ifYourLicenseOrInsurance", "If your license or insurance is issued to a company, add the name exactly as it appears on the document.")}
            </p>
          </div>

          <Input
            id="business-name"
            type="text"
            inputMode="text"
            autoComplete="organization"
            placeholder={wordInLang("jt.cred.eGBayouPlumbingLlc", "e.g. Bayou Plumbing LLC")}
            maxLength={MAX_BUSINESS_NAME}
            value={nameValue}
            onChange={(e) => setNameDraft(e.target.value)}
            aria-describedby="business-name-help"
          />

          <p
            id="business-name-help"
            className="font-sans leading-snug text-ds-11"
            style={{ color: nameTooLong ? "hsl(var(--destructive-ink))" : "hsl(var(--olivewood) / 0.8)" }}
          >
            {nameTooLong
              ? wordInLang("jt.cred.thatsABitLongPlease", `That's a bit long — please keep it under ${MAX_BUSINESS_NAME} characters.`, { n: MAX_BUSINESS_NAME })
              : renameCostsBadge
                ? wordInLang("jt.cred.changingThisSendsYourBadge", "Changing this sends your badge back to review — we check the new name against your document, same as we would a new copy.")
                : wordInLang("jt.cred.itHasToMatchThe", "It has to match the name on the document you send us.")}
          </p>

          {nameDirty && (
            <Button
              variant="primary"
              size="sm"
              className="w-full rounded-full"
              disabled={savingName || nameTooLong}
              onClick={() => {
                if (renameCostsBadge) {
                  setRenameConfirm(true);
                  return;
                }
                void saveBusinessName();
              }}
            >
              {savingName ? wordInLang("jt.cred.saving", "Saving…") : trimmedName === "" ? wordInLang("jt.cred.removeBusinessName", "Remove business name") : wordInLang("jt.cred.saveBusinessName", "Save business name")}
            </Button>
          )}
        </div>
      )}

      <BrandConfirmDialog
        open={renameConfirm}
        onOpenChange={(open) => { if (!open) setRenameConfirm(false); }}
        title={wordInLang("jt.cred.sendYourBadgeBackTo", "Send your badge back to review?")}
        description={
          trimmedName === ""
            ? `Your badge comes off your profile while we re-check your documents without a business name. It comes back once we've looked, usually ${CREDENTIAL_REVIEW_WINDOW}.`
            : `Your badge comes off your profile while we check “${trimmedName}” against the documents you sent. It comes back once we've looked, usually ${CREDENTIAL_REVIEW_WINDOW}.`
        }
        primaryLabel={wordInLang("jt.cred.saveIt", "Save it")}
        primaryTone="sienna"
        primaryHaptic="warning"
        primaryDisabled={savingName}
        onPrimary={() => {
          setRenameConfirm(false);
          void saveBusinessName();
        }}
        secondaryLabel={wordInLang("jt.cred.cancel", "Cancel")}
      />

      {draftKinds.length > 0 && <SendForReviewBar draftKinds={draftKinds} submitting={submitting} onSend={submitForReview} />}

    </ProfileTabBody>
  );
}

export default CredentialsTab;
