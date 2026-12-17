import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { APPLICANTS_ID_NOTE, APPLICANTS_ID_NOTE_WITH_POSTER } from "@/lib/awardGate";
import { usePosterIdComesFirst } from "@/lib/posterIdAtOffer";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The applicants list's "verify their ID with Stripe after they accept, before they head out" line (JOB-175), shown only while the ID check is on and at least
 * one applicant is not ID-verified yet. ONCE above the list (Jobs audit 11-21, G10): it was repeated on every
 * unverified card ("Andre verifies their ID with Stripe before heading out."), the same words down the whole list.
 * FTU-1701 (audit 12-03): a poster whose own ID is not verified yet reads that they verify too, at their first offer
 * (owner 2026-11-20), so the Hire refusal is never the first they hear of it. In Spanish once it has loaded.
 */
export function ApplicantIdNote({ anyUnverified }: { anyUnverified: boolean }) {
  const idOn = useIdentityCheckOnStore();
  const posterToo = usePosterIdComesFirst(idOn && anyUnverified);
  if (!idOn || !anyUnverified) return null;
  return (
    <p className="mb-3 text-ds-13 font-sans" style={{ color: "hsl(var(--olivewood))" }} data-applicant-id-note={posterToo ? "poster-too" : ""}>
      {posterToo ? wordInLang("jp.idNoteWithPoster", APPLICANTS_ID_NOTE_WITH_POSTER) : wordInLang("jp.idNoteHelprs", APPLICANTS_ID_NOTE)}
    </p>
  );
}
