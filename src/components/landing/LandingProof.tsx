/**
 * The landing's proof (owner, 2026-10-23, landing option B): one real finished job, plus the money rule and either
 * how a job works for the Helpr or the ID rule.
 *
 * Owner 11-09 (10:31 PM, screenshot at 375): the "Just finished / You pick who helps · Paid when it's done" block took
 * up space as a block of its own above "Open jobs near you". It is no longer a block: the finished job is the FIRST
 * CARD of the Jobs section's card grid (LiveJobsSection.tsx), the same shape as a job card, and the two facts are the
 * section's one line under its heading (proofLine, drawn by LandingBrowseShell).
 *
 * Every line is true today, checked on prod 2026-10-23:
 *   - "Just finished": job 7c6deb77 "Mow two lawns", Iberia, status completed,
 *     a $20 tip with payment_status paid, and a 5-star review. The photo is the
 *     owner's own picture of that job (owner: "you can use this on the job picture").
 *     It is a dated record, not a live count: replace it with the next real one.
 *   - Photo ID: identity_is_verified gates a member's first posted job and a
 *     Helpr heading out (20261021081258). Browsing and applying are not gated,
 *     so the line says "before anyone hires or heads out", never "every member".
 *     While the ID check is off (switch `identity_check`, owner 2026-10-23:
 *     "just remove the verify id entirely") the ID line is not shown: it would
 *     be false.
 *   - Money: held until the poster approves (or the auto-release window), the
 *     same rule the money band below states with the cron's own hours.
 *   - "Apply, get picked, and get paid" (V-055, visual audit 12-21): the section lists open jobs, so its line speaks to
 *     the person looking for work, not the one hiring ("You pick who helps"). A poster picks among everyone who applied.
 *     It takes the ID line's place while the ID check is off.
 */
import { useEffect, useState } from "react";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useIdentityCheckLastAnswerStore } from "@/lib/identityCheckSwitch";
import { loadModule, untilReload } from "@/lib/loadModule";
import { useGuestSpanish } from "./useGuestSpanish";

/**
 * FTU-0041: the day the finished job above was checked on prod (job 7c6deb77). The card says "Done on Helpr · Oct 2026"
 * (landing.proof.doneOn), so it goes stale; the nightly staleness watch (scripts/check-staleness.mjs) goes red 14 days before it is 90 days
 * old. Swap in the newest real reviewed job, then update this date and landing.proof.doneOn in enLanding and esLanding.
 */
export const PROOF_RECORDED_AT = "2026-10-23";

/** The Jobs section's one line under its heading: the two facts, ID first while the ID check is on. */
export function proofLine(idOn: boolean): string {
  return idOn
    ? "Photo ID checked before anyone hires or heads out. Helprs get paid when it’s done."
    : "Jobs your neighbors posted. Apply, get picked, and get paid when it’s done.";
}

// Loaded alone, read outside Vite's import wrapper (src/test/dynamicImportThenDoesNoWork.test.ts).
const guestIdCheckAnswerModule = () => loadModule(() => import("@/lib/guestIdCheckAnswer"));

/**
 * FTU-1449: the viewer's answer, so a signed-out visitor (no IdentityCheckMount) reads the guest answer, not "off".
 * The rule is useIdCheckOnForViewer's (off until an answer, a member's own switch, a guest's server read); the guest
 * read is loaded on demand so it stays off /'s critical path (Q178 budget).
 */
export function useProofLine(): string {
  const memberAnswer = useIdentityCheckLastAnswerStore();
  const { user, isReady } = useAuthReady();
  const [guestAnswer, setGuestAnswer] = useState<boolean | null>(null);
  const guest = isReady && !user;
  useEffect(() => {
    if (!guest) return;
    let live = true;
    void guestIdCheckAnswerModule()
      .then((m) => (m ? m.readGuestIdCheckAnswer() : untilReload()))
      .then((v) => {
        if (live) setGuestAnswer(v);
      })
      // No answer (a failed read, or no stale-chunk reload followed): the line keeps ID_CHECK_BEFORE_ANSWER.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [guest]);
  // false = useIdCheckOnForViewer's ID_CHECK_BEFORE_ANSWER (not imported: that module would ride onto /'s path).
  const on = !isReady ? false : guest ? (guestAnswer ?? false) : (memberAnswer ?? false);
  return proofLine(on);
}

/** The finished job, as the first card of the Jobs grid: photo beside the words at every width, so from lg it fits the row's 176px like the job cards (a column was 203px tall and the row's other card 176px, 11-10 screenshot). */
export function LandingProof() {
  // F260q (owner 11-11): Spanish when the visitor's language is Spanish (enLanding.ts / esLanding.ts).
  const es = useGuestSpanish();
  const w = (key: string, english: string) => es?.[key] ?? english;
  return (
    <div
      data-testid="landing-proof"
      className="h-full rounded-2xl p-4 lg:p-6 flex items-center gap-3 lg:gap-4 min-w-0"
      style={{ background: "var(--lp-ground)", color: "var(--lp-ink)" }}
    >
      <img
        loading="lazy"
        src="/landing/new-iberia-yard.jpg"
        alt={w("landing.proof.photoAlt", "A freshly mowed yard in New Iberia")}
        width={72}
        height={72}
        decoding="async"
        className="w-14 h-14 lg:w-[72px] lg:h-[72px] shrink-0 rounded-xl object-cover"
      />
      <div className="flex flex-col gap-0.5 lg:gap-1 min-w-0">
        {/* D015 (landing design audit 11-10): sentence case, not a tracked-out JUST FINISHED template label.
            FTU-0041: dated ("Done on Helpr · Oct 2026") and checked, so it reads as a past job, not an open one. */}
        <span className="text-ds-13 font-semibold" style={{ color: "var(--lp-action-strong)" }}>
          {w("landing.proof.doneOn", "Done on Helpr · Oct 2026")}
        </span>
        <span className="text-ds-15 lg:text-ds-16 font-semibold" style={{ color: "var(--lp-ink)" }}>
          <span aria-hidden="true">✓ </span>{w("landing.proof.yards", "Mowed 2 yards in New Iberia")}
        </span>
        <span className="text-ds-13 lg:text-ds-14" style={{ color: "var(--lp-body)" }}>
          <span role="img" aria-label={w("landing.proof.stars", "5 stars")} style={{ color: "var(--lp-money)" }}>★★★★★</span> · {w("landing.proof.tip", "$20 tip")}
        </span>
      </div>
    </div>
  );
}
