import { ListRow } from "@/components/ui/ListRow";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { Button } from "@/components/ui/button";
import { Bookmark, MessageSquare, ChevronRight, ShieldCheck, Check } from "lucide-react";
import { IconActionButton } from "../IconActionButton";
import type { EnrichedJob } from "../types";
import { signupUrlFor, rememberPendingSave } from "@/lib/jobIntent";
import { askQuestionCounterpart } from "./askQuestionCounterpart";
import { useAgeGate } from "@/hooks/useAgeGate";
import { wordInLang } from "@/lib/i18n/inLang";
import { closedCardLabel } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";
import type { ViewerApplication } from "./useJobDetailData";

interface JobDetailFooterProps {
  job: EnrichedJob;
  guest: boolean;
  onApply: (jobId: string) => void | boolean | Promise<void | boolean>;
  navigate: (to: string) => void;
  viewerUserId: string | null;
  viewerAppPosition: number | null;
  /** JOB-149 (12-03): the viewer's own application's status, so a declined one never reads as a green "Applied". */
  viewerApp?: ViewerApplication | null;
  viewerTier: number;
  onAskQuestion: () => void;
}

/* Footer actions — Message · Apply, and that's it. Flag / Save / Share
   moved up to JobDetailDialog's corner actions (see the note there) — this
   row is now just the one decision that matters and, for the few people
   entitled to it, the option to message the poster first.
   Guests get a single sign-up CTA instead — apply/message all require an
   account, so we surface one clear next step. */
export const JobDetailFooter = ({
  job, guest, onApply, navigate,
  viewerUserId, viewerAppPosition, viewerApp = null, viewerTier, onAskQuestion,
}: JobDetailFooterProps) => {
  // Q1586(c): a saved birthday under 18 greys Apply now out; the tap says why.
  const { gate, gatedProps } = useAgeGate();
  if (guest) {
    // Instant Book was dropped (20260904034410, dead-feature cut) — the CTA
    // always names the real action now, applying. (A third "Sign up to bid"
    // branch went away earlier with bidding — zero production usage.)
    const guestCtaLabel = wordInLang("jh.s.signUpApply", "Sign up to apply");
    return (
      <div className="flex gap-1.5 pt-0.5 items-stretch">
      {/* Guest save — the strongest interest signal a guest can give
          shouldn't dead-end (owner, 2026-08-24). Remembers the job as a
          PENDING SAVE (tracked storage, survives the email round-trip) and
          walks them into signup; the authed bounce consumes it, saves the
          job, and says so. */}
      <RoundIconButton
        aria-label={wordInLang("jh.s.saveGuest", "Save this job — sign up to keep it")}
        onClick={() => {
          rememberPendingSave(job.id);
          navigate(signupUrlFor(`/jobs/${job.id}`));
        }}
        className="sm:h-12 sm:w-12 btn-press"
        style={{
          background: "hsl(var(--bark) / 0.08)",
          border: "0.5px solid hsl(var(--bark) / 0.28)",
          color: "hsl(var(--bark))",
        }}
      >
        <Bookmark className="w-4 h-4" />
      </RoundIconButton>
      <Button
        size="lg"
        // See the note on `Get verified` below: navigate() alone, never
        // navigate() + onClose().
        //
        // The job rides along as `?redirect=/jobs/<id>` so the visitor is
        // returned to it once the account is admitted, instead of having to
        // find it again on a generic dashboard. Done HERE rather than via
        // `onApply` because all three guest surfaces render this footer and
        // only one of them wires a real `onApply` (Jobs.tsx and JobDetail.tsx
        // pass a noop and rely on this button navigating itself).
        onClick={() => navigate(signupUrlFor(`/jobs/${job.id}`))}
        /* Surface, elevation, hover and press all come from <Button>'s primary
           variant — see the note on the authenticated commit below. The guest
           sign-up CTA is the same decision wearing a different verb, so it
           cannot wear a different paint. */
        className="w-full h-11 sm:h-12 px-3 group"
      >
        <span className="inline-flex items-center justify-center gap-2 min-w-0">
          <span className="truncate">{guestCtaLabel}</span>
          <ChevronRight
            className="w-4 h-4 shrink-0 transition-transform duration-300 group-hover:translate-x-1"
          />
        </span>
      </Button>
      </div>
    );
  }

  return (
    /* ONE full-width CTA (owner, 2026-08-30). Flag / Save / Share used to
       sit on this row at the same visual tier as Apply Now, so the single
       most important action on the screen competed with three icon buttons
       for the same strip of thumb space. Those three moved up beside the
       dialog's X (see JobDetailDialog's corner actions) — they're chrome,
       not decisions. Message stays here: it IS a decision, and it only
       renders for the few people entitled to send one. */
    <div className="flex gap-1.5 pt-0.5">
      {/* Message the poster — gated to people with a real reason to
          reach them: the poster themselves, or a helper who's been offered
          or hired onto the job. Applicants do NOT get it (owner, 2026-09-14,
          VN-2: "they can [not] message the poster unless they have been
          offered/accepted") — this reverses the earlier rule that let anyone
          with an application ask a question. UI only; the backend
          poster-first rule still governs the actual send. */}
      {/* `viewerUserId != null` guard is load-bearing, not defensive noise.
          It starts null (the auth look-up in useJobDetailData resolves a beat
          after the dialog opens) and `job.helper_id` is null on every unclaimed
          job — so `viewerUserId === job.helper_id` was `null === null`, i.e.
          TRUE, and this button rendered for one frame on every open before
          vanishing. Measured as the footer row losing a child (5 → 4) ~900ms
          after open. A null viewer matches nobody. */}
      {viewerUserId != null &&
      (viewerUserId === job.customer_id ||
        viewerUserId === (job as { offered_to_helper_id?: string | null }).offered_to_helper_id ||
        viewerUserId === (job as { helper_id?: string | null }).helper_id) &&
      // DH-002: a poster with nobody hired or offered has no one to ask —
      // the thread would be with themselves.
      askQuestionCounterpart(job, viewerUserId) != null && (
      <IconActionButton
        ariaLabel={wordInLang("jh.s.ask", "Ask a question")}
        onClick={onAskQuestion}
        hoverGlow="inset 0 1px 1px 0 rgba(255, 255, 255, 0.55), 0 4px 12px -2px hsl(var(--bark) / 0.22), 0 0 0 3px hsl(var(--bark) / 0.08)"
        hoverColor="hsl(var(--bark))"
        icon={
          /* Message glides forward on hover — like sending */
          <MessageSquare className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-0.5" />
        }
      />
      )}
      {/* Own-job guard — a poster can reach their own job via a shared
          link or Quick Apply toast, so swap the Apply CTA for a plain
          "your post" marker. The Dashboard apply handler also rejects
          self-applications, but hiding the button avoids the dead-end tap. */}
      {viewerUserId === job.customer_id ? (
        <div
          className="flex-1 rounded-ds-md h-11 sm:h-12 px-3 flex items-center justify-center gap-2 text-center"
          style={{
            background: "hsl(var(--bark) / 0.06)",
            border: "0.5px solid hsl(var(--bark) / 0.18)",
          }}
        >
          <span
            className="font-sans font-semibold text-ds-14"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {wordInLang("jh.s.yourPost", "This is your post")}
          </span>
        </div>
      ) : viewerAppPosition !== null && viewerApp && (viewerApp.status === "rejected" || viewerApp.closed_reason) ? (
        // JOB-149 (12-03): declined, expired or cancelled. A muted pill in the words the Working tab uses, never green.
        <div
          className="flex-1 rounded-ds-md h-11 sm:h-12 px-3 flex items-center justify-center bg-muted"
          data-viewer-app-closed=""
        >
          <span className="font-sans font-semibold text-ds-14 text-muted-foreground">{closedCardLabel(viewerApp)}</span>
        </div>
      ) : viewerAppPosition !== null && viewerApp ? (
        // JOB-149 (12-03): still open. One tap to the application, where Withdraw lives (the job page's own target).
        <Button
          variant="outline"
          size="sm"
          className="flex-1 min-w-0 h-11 sm:h-12 px-3"
          onClick={() => navigate(`/jobs?tab=working&job=${encodeURIComponent(job.id)}&open=1`)}
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{wordInLang("jh.s.appliedView", "Applied · View application")}</span>
        </Button>
      ) : viewerAppPosition !== null ? (
        <div
          className="flex-1 rounded-ds-md h-11 sm:h-12 px-3 flex items-center justify-center gap-2"
          style={{
            background: "hsl(var(--success-tint))",
            border: "0.5px solid hsl(var(--success-border) / 0.35)",
          }}
        >
          <Check
            className="w-4 h-4 shrink-0"
            style={{ color: "hsl(var(--success-ink))" }}
          />
          <span
            className="font-sans font-semibold text-ds-14"
            style={{ color: "hsl(var(--success-ink-deep))" }}
          >
            {/* NO position number. This used to read "Applied — #{n}", where n
                came from findIndex() over a fetch of `applications` filtered to
                this job — but RLS returns a helper exactly ONE row, their own,
                so the index was always 0 and every helper on every job was told
                they were #1. Proven live: the 3rd of 4 applicants on a real job
                saw count 1. The viewer's true queue position is not derivable
                client-side at all (the poster's applicant list is theirs alone),
                so the honest surface is the fact of having applied. */}
            {wordInLang("jh.s.applied", "Applied")}
          </span>
        </div>
      ) : (job.credential_tier ?? 0) > 0 && viewerTier < (job.credential_tier ?? 0) ? (
        // CREDENTIAL GATE — deliberately the SAME `h-11 sm:h-12` single row as
        // every other branch of this CTA slot (Apply / Applied / your-post).
        //
        // It used to be a `p-3` three-line block (shield glyph over a title over
        // a subtitle over a "Get verified →" link) measuring 197px where every
        // sibling branch occupies 44px. `viewerTier` comes from a useQuery
        // destructured with a `= 0` default, so while that RPC is in flight EVERY
        // tier-gated job renders THIS branch first and then collapses to the
        // Apply button once the real tier lands: measured, the dialog's content
        // height went 880px → 746px about a second after opening. That is
        // exactly the "it opens bigger then gets smaller" the owner reported.
        //
        // Equal-height branches make the swap free — whichever branch wins, and
        // however late the tier resolves, the slot is the same box. Do not give
        // any branch of this slot a height of its own.
        <ListRow variant="flush"
          // Navigating AWAY unmounts this dialog with the route, so onClose() must NOT
          // follow. It used to. The close handler on the guest feed clears ?job= via
          // setSearchParams(..., { replace: true }), and setSearchParams acts on the
          // CURRENT location — so it replaced the entry navigate() had just pushed and
          // dropped the visitor back on the guest feed.
          // Area 04 #11 (11-18): straight to Licenses & insurance, not the You landing.
          onClick={() => navigate("/profile?tab=credentials")}
          className="w-auto min-h-11 py-0 text-center flex-1 min-w-0 rounded-full h-11 sm:h-12 px-3 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          style={{
            background: "hsl(var(--bark) / 0.08)",
            border: "0.5px solid hsl(var(--bark) / 0.2)",
          }}
        >
          <ShieldCheck
            className="w-4 h-4 shrink-0"
            style={{ color: "hsl(var(--burnt-sienna))" }}
          />
          <span
            className="font-sans font-semibold text-ds-14 truncate"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {(job.credential_tier ?? 0) === 2 ? wordInLang("jh.s.licensedPros", "Licensed pros only") : wordInLang("jh.s.licensedInsured", "Licensed & insured only")}
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" style={{ color: "hsl(var(--burnt-sienna))" }} />
        </ListRow>
      ) : (
        <Button
          size="lg"
          /* NO onClose() here any more. The dialog decides what happens next:
             on the feed it swaps its own body to the apply step in place, so
             closing from inside the footer would tear the sheet down and make
             the apply surface fade in at the middle of an empty screen — the
             exact position jump this flow was rebuilt to remove (owner,
             2026-08-28). Guests never reach this branch; the guest footer
             above navigates on its own. */
          onClick={gate("apply", () => onApply(job.id))}
          {...gatedProps("apply")}
          /* THE PAINT IS THE VARIANT'S, NOT THIS FILE'S.
             This used to carry an inline `background: linear-gradient(180deg,
             bark → bark/0.86)`, plus a bark border, a re-declared Montserrat,
             a hand-rolled box-shadow and a white/text-shadow label — the
             surface of the `bark` <Button> variant, kept alive by hand after
             that variant was folded into `primary` (button.tsx: "`default`,
             `bark` and `hero` were three names for the same thing").
             An INLINE `background` beats `.btn-grad-primary`, so the variant
             resolved to the glossy radial and this element then repainted it
             flat: measured computed background-image was
             `linear-gradient(rgb(95,101,67) 0%, rgba(95,101,67,0.86) 100%)`
             where every other primary CTA reads
             `radial-gradient(125% 125% at 32% 22%, …)`. The class list said
             `btn-grad-primary` the whole time, which is why reading it proved
             nothing (CLAUDE.md: read the COMPUTED background-image).
             The hand-rolled box-shadow also outranked ELEV_FILLED's
             `active:` collapse, so the press had no depth either.
             ONLY the geometry stays local: `h-11 sm:h-12` is shared with the
             three non-commit branches of this slot on purpose (see the
             credential-gate note above) and must not move. */
          className="flex-1 min-w-0 h-11 sm:h-12 px-3 group"
        >
          <span className="inline-flex items-center justify-center gap-2 min-w-0">
            {/* Invisible leading spacer the same width as the trailing chevron,
                so the label sits at the button's true optical center instead of
                being pushed left by the chevron. */}
            <span aria-hidden className="w-4 h-4 shrink-0" />
            {/* "Apply now" again (owner, 2026-09-09). It read "Continue" from
                2026-08-30 while applying was a SECOND STEP of this sheet and
                this button only revealed it. The two steps are collapsed —
                the note field and the real "Apply now" render on the detail
                sheet itself now — so this branch is what is left when the
                inline form is withheld: the transient frame before the
                viewer's own id resolves on a job they posted. Naming it
                "Continue" pointed at a step that no longer exists. */}
            <span className="truncate">{wordInLang("jh.s.applyNow", "Apply now")}</span>
            <ChevronRight
              className="w-4 h-4 shrink-0 transition-transform duration-300 group-hover:translate-x-1"
            />
          </span>
        </Button>
      )}
    </div>
  );
};
