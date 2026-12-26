import { Suspense, useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { LATEST_TERMS_VERSION, requiredTermsVersion, termsAcceptanceIsCurrent } from "@/lib/consent";

import { optionalLazy } from "@/lib/optionalLazy";
import { listenForTermsRequests, settleTermsRequest } from "@/lib/termsGate";

// Mounted beside the routes (App.tsx), outside every route boundary: a failed chunk draws nothing (reported as a
// warning) instead of replacing the whole app with "Something went sideways" (Q1816). It asks again on the next load.
const TermsReconsentDialog = optionalLazy(
  () => import("@/components/TermsReconsentDialog").then((m) => ({ default: m.TermsReconsentDialog })),
  "TermsReconsentDialog",
  // A server refusal waiting on this dialog (src/lib/termsGate.ts) must not wait on a chunk that is not coming.
  () => settleTermsRequest(false),
);

/**
 * Who may be asked to re-agree: a confirmed email (an unconfirmed one sits on
 * /signup-pending and is not double-gated), a loaded profile, not banned.
 * `ban_status` is NEVER empty (the column defaults to 'active', verified in
 * prod 2026-09-07), so the banned states are named.
 */
export function termsReconsentEligible(
  user: Pick<User, "id" | "email_confirmed_at"> | null | undefined,
  profile: { ban_status?: string | null } | null | undefined,
): boolean {
  return (
    !!user?.id &&
    !!user.email_confirmed_at &&
    !!profile &&
    !["temp_banned", "permanently_banned", "banned"].includes(profile.ban_status ?? "")
  );
}

/**
 * What App.tsx mounts beside every signed-in page for the Terms re-consent
 * dialog (B83, 11-01). The dialog's code is ~101 KB gzip past boot (the shared
 * dialog shell and what it pulls), and it was fetched ~2.6 s into every /home
 * on Slow 4G for a dialog that is closed for everyone who is current, which is
 * nearly everyone.
 *
 * This part reads the one column the dialog decides on from the signed-in
 * profile row (useCurrentUser reads profiles select=* from the server on every
 * load, never from the device) and fetches the dialog only when that version
 * is behind LATEST_TERMS_VERSION. It sent its own profiles read until
 * 2026-11-01: one more request on every signed-in page (Q104 budget, release
 * gate). The dialog then does its own read and opens (it stays the one place
 * the rule and the write live). No profile yet fetches nothing: the same
 * fail-closed choice the dialog makes. Once fetched it stays mounted, so it
 * can close by itself after I agree.
 *
 * The server also refuses a commitment from a member behind on the Terms
 * (20261108154435_terms_accepted_before_commitments). While the member may be
 * asked, this listens for those refusals (src/lib/termsGate.ts): one fetches
 * and opens the dialog even when the profile read here looked current, and
 * the refused request is sent again once they agree.
 *
 * Guard: src/test/chromeWaitsOnlyForItsOwnCode.test.tsx, src/test/termsGate.test.ts.
 */
export function TermsReconsentMount() {
  const { user, profile } = useCurrentUser();
  const eligible = termsReconsentEligible(user, profile);
  const accepted = (profile as { terms_version_accepted?: string | null } | null)?.terms_version_accepted ?? "";
  const [behind, setBehind] = useState(false);
  // Bumped by each server refusal, so the dialog reads the column again.
  const [requestSeq, setRequestSeq] = useState(0);
  // This build's version, or the newer one a refusal named (an iPhone not yet updated, IOS-01).
  const [required, setRequired] = useState(LATEST_TERMS_VERSION);

  useEffect(() => {
    if (!eligible) return;
    return listenForTermsRequests((version) => {
      setRequired(requiredTermsVersion(version));
      setBehind(true);
      setRequestSeq((n) => n + 1);
    });
  }, [eligible]);

  useEffect(() => {
    if (!eligible || behind) return;
    if (!termsAcceptanceIsCurrent(accepted, LATEST_TERMS_VERSION)) setBehind(true);
  }, [eligible, accepted, behind]);

  if (!behind) return null;
  return (
    <Suspense fallback={null}>
      <TermsReconsentDialog requestSeq={requestSeq} required={required} />
    </Suspense>
  );
}
