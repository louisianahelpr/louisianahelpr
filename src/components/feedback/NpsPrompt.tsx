import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetHero,
  SheetFooter,
  SheetSecondaryAction,
  SheetPrimaryAction,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { hapticLight, hapticSuccess, hapticError } from "@/lib/haptics";
import { track } from "@/lib/analytics";
import {
  checkNpsEligibility,
  submitNps,
  setNpsLocalCooldown,
  type NpsRole,
} from "@/lib/nps";
import { userFacingError } from "@/lib/userFacingError";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/**
 * NpsPrompt — bottom-sheet Net Promoter Score survey.
 *
 * Self-gating: pass `userId` and the prompt internally checks
 * `checkNpsEligibility` before opening. Mount it once high up in a flow
 * (CompletionPrompts → onDone) and it'll either show or stay silent.
 *
 * UX rules:
 *   - Never blocking — bottom sheet, dismissible via Maybe later / overlay tap.
 *   - 0..10 picker. The "Send" button only enables once a score is chosen.
 *   - Optional free-text comment, revealed only after a score is selected.
 *   - "Maybe later" sets the 90-day localStorage cooldown.
 *   - "Send" persists to nps_responses + fires `nps_submitted` analytics.
 */
export interface NpsPromptProps {
  userId: string;
  /**
   * Called when the prompt closes (either submitted, dismissed, or never
   * shown because the user was ineligible). The parent uses this to chain
   * any follow-up state cleanup.
   */
  onClose?: () => void;
}

type LoadState =
  | { stage: "checking" }
  | { stage: "hidden"; reason: string }
  | { stage: "visible"; role: NpsRole; jobsCompleted: number };

const ANCHORS = ["Not likely", "Very likely"] as const;

export function NpsPrompt({ userId, onClose }: NpsPromptProps) {
  const [state, setState] = useState<LoadState>({ stage: "checking" });
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [open, setOpen] = useState(false);

  // NOT once on mount, despite what this used to say: the deps include
  // `onClose`, and the sole caller passes a fresh inline arrow every render
  // (CompletionPrompts.tsx), which is not memoized. So every re-render while
  // this sheet is open re-runs checkNpsEligibility AND re-fires the
  // nps_prompt_shown event, inflating the survey's denominator. Memoizing
  // the caller's onClose is the fix; not made in this comment-only pass. If the user qualifies, the
  // sheet opens; otherwise we silently call onClose so the parent can
  // move on without a flash of an empty prompt.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await checkNpsEligibility(userId);
        if (cancelled) return;
        if (result.eligible) {
          setState({
            stage: "visible",
            role: result.role,
            jobsCompleted: result.jobsCompleted,
          });
          setOpen(true);
          track("nps_prompt_shown", { role: result.role, jobs_completed: result.jobsCompleted });
        } else {
          setState({ stage: "hidden", reason: result.reason });
          onClose?.();
        }
      } catch {
        // Treat any unexpected failure as "not eligible" — analytics surveys
        // must never block a job-completion flow.
        if (cancelled) return;
        setState({ stage: "hidden", reason: "error" });
        onClose?.();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, onClose]);

  const dismiss = (reason: "maybe-later" | "overlay") => {
    setNpsLocalCooldown();
    track("nps_prompt_dismissed", { reason, has_score: score !== null });
    setOpen(false);
    onClose?.();
  };

  const handleSend = async () => {
    if (state.stage !== "visible" || score === null) return;
    setSubmitting(true);
    try {
      await submitNps({
        userId,
        score,
        comment,
        role: state.role,
        jobsCompleted: state.jobsCompleted,
      });
      hapticSuccess();
      track("nps_submitted", {
        score,
        has_comment: Boolean(comment.trim()),
        role: state.role,
      });
      // Set the local cooldown too — server lookup is the canonical guard
      // but the local one keeps us silent during the 100ms before the row
      // becomes readable through the API.
      setNpsLocalCooldown();
      setOpen(false);
      onClose?.();
    } catch (err) {
      hapticError();
      const message = userFacingError(err, "Couldn't send your feedback — try again?");
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (state.stage !== "visible") return null;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss("overlay");
      }}
    >
      {/* No bespoke ground or border. `.glass-modal` is THE popup surface —
          0.95 alpha over a 40px blur with a white hairline — and this sheet
          was painting an opaque parchment card with an olive border over it,
          so it read as a different material from every dialog and every other
          sheet. */}
      <SheetContent side="bottom">
        {/* FTU-0094: the anchors ("Not likely" / "Very likely") answer this question, so the title asks it. */}
        <SheetHero title={wl("nps.title", "How likely are you to recommend Louisiana Helpr to a friend?")} />

        <div className="mt-5 space-y-4">
          {/* 0..10 row. On narrow viewports the row stays one line because
              each button is `min-w-0 flex-1` and the parent uses `flex` (no
              wrap). text-ds-10 keeps the digits legible at the smallest
              iPhone widths. */}
          <div
            className="flex w-full gap-1"
            role="radiogroup"
            aria-label={wl("nps.scaleAria", "1 is not likely, 5 is very likely")}
          >
            {/* 1-5, not the NPS standard 0-10 (owner, 2026-09-02). Eleven targets
                on a phone row were 30px each; five are wide enough to hit, and a
                5-point scale is the one people already know from every other
                rating in the app — this product's own reviews are 5-star, so
                asking 0-10 here taught users a second scale for no benefit.
                The nps_responses.score CHECK is (0..10), so 1..5 still writes
                cleanly and no migration gates this change; the constraint is
                now looser than the UI and worth tightening separately. */}
            {Array.from({ length: 5 }, (_, i) => i + 1).map((n) => {
              const selected = score === n;
              return (
                <ChoicePill
                  key={n}
                  selected={selected}
                  aria-label={`Score ${n}`}
                  onClick={() => {
                    hapticLight();
                    setScore(n);
                  }}
                  // The selected pill keeps a transparent 1px border so all five stay the same width.
                  className={selected ? "flex-1 min-w-0 justify-center px-0 border border-transparent" : "flex-1 min-w-0 justify-center px-0"}
                >
                  {n}
                </ChoicePill>
              );
            })}
          </div>

          <div className="flex justify-between text-ds-11 text-[hsl(var(--olivewood)/0.8)] px-1">
            <span>{ANCHORS[0]}</span>
            <span>{ANCHORS[1]}</span>
          </div>

          {/* Comment textarea appears only after a score is chosen so the
              prompt feels lightweight to anyone who just wants to tap a
              number and dismiss. */}
          {score !== null && (
            <div className="space-y-2 animate-in fade-in duration-200">
              <label
                htmlFor="nps-comment"
                className="text-ds-11 font-medium text-[hsl(var(--olivewood)/0.8)]"
              >
                Anything you'd like to share? (optional)
              </label>
              <Textarea
                id="nps-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="bg-[hsl(var(--parchment))] border-[hsl(var(--bark)/0.25)] focus-visible:ring-[hsl(var(--bark))]"
                maxLength={500}
              />
            </div>
          )}

          {/* THE SHARED FOOTER, not a hand-rolled row.
              This was `justify-between` with a ghost button hard-left and a
              `px-6` primary hard-right — the pre-2026-09-02 grammar, kept alive
              here because the row was written by hand and so never picked up
              the change that moved ~30 dialogs to a 1:3 row. Beside any other
              popup it read as a different app: a 44px dismiss against a 56px
              commit, floated apart instead of ranked by width.
              `dismiss("maybe-later")` keeps its name — it is the stored reason
              string in `nps_responses`, and renaming it would orphan every row
              already written. Only the LABEL changes; see below. */}
          <SheetFooter>
            {/* "Skip", not "Maybe Later". The app has exactly two dismiss words
                — Cancel where the secondary abandons, Skip where it advances
                past an optional step — and this is the second kind. "Maybe
                Later" was a third word for the same gesture, and the owner
                settled that list on 2026-09-02. */}
            <SheetSecondaryAction
              onClick={() => dismiss("maybe-later")}
              disabled={submitting}
            >
              Skip
            </SheetSecondaryAction>
            <SheetPrimaryAction
              onClick={handleSend}
              disabled={submitting || score === null}
            >
              {submitting ? "Sending…" : "Send"}
            </SheetPrimaryAction>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default NpsPrompt;
