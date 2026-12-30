// TermsReconsentDialog — fires when the current user's row has an outdated
// `terms_version_accepted`. A material Terms change bumps LATEST_TERMS_VERSION
// in src/lib/consent.ts and supabase/functions/_shared/legalVersions.ts,
// which causes the mismatch and triggers this dialog on the user's next
// authed load. Non-dismissible: I agree, or Log out (FTU-0116), and nothing else closes it.
//
// Rollout note: existing users have `terms_version_accepted = ''` (migration
// default), so this dialog will fire once for every current user the first
// time they open the app after this ships. Intended — it's the affirmative
// re-consent event the Cowork audit flagged as missing.

import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogBody, DialogContent, DialogHero, DialogFooter, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useSignOutAction } from "@/hooks/useSignOutAction";
import { termsReconsentEligible } from "@/components/TermsReconsentMount";
import { LATEST_PRIVACY_VERSION, LATEST_TERMS_VERSION, termsAcceptanceIsCurrent } from "@/lib/consent";
import { report } from "@/lib/errorLogger";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import { hapticSuccess, hapticError } from "@/lib/haptics";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { wordInLang, wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { loadModule, untilReload } from "@/lib/loadModule";
import { isNativePlatform } from "@/lib/nativeInit";
import { noteTermsDialogShown, settleTermsRequest, termsRequestPending } from "@/lib/termsGate";

// The dialog's own Terms/Privacy links open these in a new tab, and the dialog
// is mounted app-wide, so without this it covers the very page it asks the
// user to read.
// @two-way src/test/termsReconsentOnBump.test.tsx:exempt path is no longer a route
// /complete-profile (owner 11-14): its consent step IS the agreement, with the 18+ box; the "material update"
// dialog over it asked the same thing twice in the wrong words.
export const RECONSENT_EXEMPT_PATHS = ["/legal", "/terms", "/privacy", "/terms/full", "/privacy/full", "/complete-profile"];

/** The Terms as they are now. An app older than them carries only the text it was built with. */
const WEBSITE_TERMS_URL = "https://www.louisianahelpr.com/terms";

/** In the app: a sheet over this dialog, so reading the Terms does not leave it. */
async function openWebsiteTerms(e: { preventDefault: () => void }): Promise<void> {
  e.preventDefault();
  try {
    const m = (await loadModule(() => import("@/lib/openExternalUrl"))) ?? (await untilReload());
    await m.openExternalUrl(WEBSITE_TERMS_URL);
  } catch (err) {
    report(err, { tags: { source: "TermsReconsentDialog.openTerms" } });
  }
}

/**
 * `requestSeq` changes each time the server refused a commitment for stale
 * Terms (src/lib/termsGate.ts): the accepted version is read again, and the
 * waiting request is answered — sent again after I agree, or handed back
 * refused at once when the member is not behind.
 *
 * `required` is the version to accept: LATEST_TERMS_VERSION, or a newer one
 * the server named that this build has never heard of (IOS-01). This build's
 * own Terms page is then the old text, so the link opens the website's.
 */
export function TermsReconsentDialog({ requestSeq = 0, required = LATEST_TERMS_VERSION }: { requestSeq?: number; required?: string } = {}) {
  useLanguage(); // walk 12-1 #74: re-render when the Spanish dictionary arrives
  const { pathname } = useLocation();
  const { user, profile, refresh } = useCurrentUser();
  const qc = useQueryClient();
  const [acceptedVersion, setAcceptedVersion] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Which refusal the last finished read answers (requestSeq at its start).
  const [loadedSeq, setLoadedSeq] = useState(-1);
  const [submitting, setSubmitting] = useState(false);
  // FTU-0116 (owner 2026-12-03, #20): someone who wants to think it over can leave; the dialog asks again at log in.
  const { signingOut, signOut } = useSignOutAction();

  const userId = user?.id ?? null;
  // Only prompt users who have finished the front door — an unconfirmed
  // email sits on /signup-pending and should not be double-gated. Banned
  // users bounce to /account-banned via ProtectedRoute long before this
  // component matters. A confirmed email is the whole front door (the
  // approval_status check that sat here was retired, Q205b); the profile must
  // have loaded so the ban check below reads a real value.
  const isEligible = termsReconsentEligible(user, profile);

  // Fetch the accepted version off the user's own profile row. Kept
  // separate from useCurrentUser's SharedProfile shape so the shared slice
  // stays lean — this column is only ever needed here.
  useEffect(() => {
    if (!isEligible || !userId) {
      setLoaded(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("terms_version_accepted")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // Fail-closed on read: don't nag the user if the fetch itself is
        // broken. Log so a systemic RLS/schema issue isn't invisible.
        report(error, { tags: { source: "TermsReconsentDialog.load" } });
        setAcceptedVersion(required);
      } else {
        setAcceptedVersion((data?.terms_version_accepted as string | null) ?? "");
      }
      setLoaded(true);
      setLoadedSeq(requestSeq);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [isEligible, userId, requestSeq, required]);

  const isStale = loaded && !termsAcceptanceIsCurrent(acceptedVersion, required);
  const newer = required !== LATEST_TERMS_VERSION;
  const open = !!isEligible && !!isStale && !RECONSENT_EXEMPT_PATHS.includes(pathname);

  // A refused request waits on this dialog: once the column is read, either
  // the dialog is up (wait for I agree) or it will not open for this member
  // here, and the refusal goes back to the screen that asked.
  useEffect(() => {
    if (!loaded || loadedSeq !== requestSeq || !termsRequestPending()) return;
    if (open) noteTermsDialogShown();
    else settleTermsRequest(false);
  }, [loaded, loadedSeq, open, requestSeq]);

  const handleAccept = async () => {
    if (!userId) return;
    setSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      // `.select("user_id")` + `unwrapMutation`, and the ORDER below is now
      // load-bearing. This write used to stop at `if (error) throw error`,
      // which cannot see the failure that actually matters here: an UPDATE
      // matching zero rows returns `{ data: [], error: null }`, so an RLS
      // refusal or a wrong `user_id` fell straight through as success.
      //
      // What the user saw: hapticSuccess(), the non-dismissible gate closing,
      // and no error — then the same modal again on the next cold launch, with
      // no explanation, forever. And because the audit insert below ran
      // REGARDLESS, `legal_acceptances` recorded a consent event for a version
      // `profiles` never pinned: two systems permanently disagreeing about
      // whether this person accepted. On an age-restricted platform that
      // handles money, an unrecorded — or falsely recorded — consent is a
      // compliance exposure, not a UI nit.
      //
      // So the version pin must PROVE it landed before the audit row claims it
      // did. A throw here skips the insert and lands in the catch below.
      unwrapMutation(
        await supabase
          .from("profiles")
          .update({
            terms_version_accepted: required,
            terms_accepted_at: nowIso,
          })
          .eq("user_id", userId)
          .select("user_id"),
        {
          action: "record your acceptance of the updated terms",
          rejectedMessage:
            wl("fd.terms.rejected", "We couldn’t record your acceptance. Please try again, or contact support if it keeps happening."),
          context: { userId, termsVersion: required },
        },
      );
      // Append the re-consent EVENT to the auditable log. Still non-fatal, and
      // now that is a defensible position rather than an accidental one: the
      // pin above is confirmed, so a failure here loses the timestamped trail
      // of this event but cannot make the two systems contradict each other.
      // Reported, never swallowed.
      const { error: legalErr } = await supabase.from("legal_acceptances").insert({
        user_id: userId,
        terms_version: required,
        privacy_version: LATEST_PRIVACY_VERSION,
      });
      if (legalErr) {
        report(legalErr, { tags: { source: "TermsReconsentDialog.legalAcceptances" } });
      }
      hapticSuccess();
      setAcceptedVersion(required);
      // A request the server refused for stale Terms is sent again now.
      settleTermsRequest(true);
      // Refresh so any downstream consumer of the profile sees the change.
      await refresh();
      qc.invalidateQueries({ queryKey: queryKeys.currentUser.byId(userId) });
    } catch (err) {
      hapticError();
      report(err instanceof Error ? err : new Error(String(err)), {
        tags: { source: "TermsReconsentDialog.accept" },
      });
      // `mutationErrorMessage` returns the `rejectedMessage` above for a
      // silent zero-row rejection and the generic line for anything else, so
      // the user is not told "please try again" about a write that will keep
      // being refused.
      toast.error(
        mutationErrorMessage(err, wl("fd.terms.failed", "Couldn’t record your acceptance. Try again.")),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // Deliberately non-dismissible: this is a hard re-consent gate, so there
    // is no `onOpenChange`. `closeDisabled` tells the shared shell that, so
    // the corner ✕ renders inert-and-dimmed instead of looking like a live
    // dismiss that silently does nothing when tapped.
    <Dialog open={open}>
      <DialogContent role="alertdialog" closeDisabled>
        <DialogHero
          title={wl("fd.terms.title", "Our Terms have changed")}
        />
        {/* The dialog has to SAY what is being agreed to. The 2026-07-25
            subtitle sweep stripped this text along with 41 decorative
            subtitles, leaving a consent gate whose entire content was a title
            and an "I agree" button — no mention of Terms, Privacy, or where to
            read them. Same voice as every other popup body (DialogBody), same
            new-tab links as the signup consent line in CompleteProfile.tsx:
            this modal cannot be dismissed, so an in-app <Link> would navigate
            the page BEHIND the scrim and leave the user reading a blur. */}
        <DialogBody>
          <p>
            {wl("fd.terms.bodyLead", "We changed our")}{" "}
            <a href={newer ? WEBSITE_TERMS_URL : "/terms"} onClick={newer && isNativePlatform ? openWebsiteTerms : undefined} target="_blank" rel="noreferrer" className="font-semibold underline" style={{ color: "hsl(var(--bark))" }}>
              {wl("fd.terms.tos", "Terms of Service")}
            </a>
            {wl("fd.terms.bodyTail", ". Please read them. To keep using Louisiana Helpr, choose I agree.")}
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction
            disabled={signingOut}
            onClick={(e) => {
              // The dialog stays up until sign-out finishes, so the press shows its progress.
              e.preventDefault();
              // A request waiting on this dialog is handed back refused: nobody agreed.
              settleTermsRequest(false);
              void signOut({});
            }}
          >
            {signingOut ? wordInLang("fd.terms.loggingOut", "Logging out…") : wl("fd.terms.logOut", "Log out")}
          </DialogSecondaryAction>
          <DialogPrimaryAction
            disabled={submitting || signingOut}
            onClick={(e) => {
              // Keep the dialog on screen while the write runs so a slow
              // network doesn't briefly hide → re-show the modal.
              e.preventDefault();
              void handleAccept();
            }}
          >
            {submitting ? wl("fd.terms.saving", "Saving…") : wl("fd.terms.agree", "I agree")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
