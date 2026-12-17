import { Check } from "lucide-react";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";
import { POST_JOB_STEPS, POST_JOB_SCREEN_COUNT as POST_JOB_STEP_COUNT, screenNumber, type PostJobScreen } from "./postJobScreens";

interface Props {
  /** Which screen this is; its number comes from POST_JOB_SCREENS (one source). */
  screen: PostJobScreen;
  /** The one question this screen asks (Bodoni: a flow question, spec §1.2). */
  question: string;
  /** One muted line under the question. */
  helper: string;
  /** Reopen a step already passed (the same rule as the desktop PostJobStepRail). Absent: the bar is display only. */
  onPick?: (s: PostJobScreen) => void;
  /** Which passed screens can be reopened from here. */
  canPick?: (s: PostJobScreen) => boolean;
  /** A screen with no desktop step rail (EntryChoice): the bar shows at every width (audit 11-21 P26). */
  barAtEveryWidth?: boolean;
  /** FTU-0306: the form's autosave has written the draft this visit: a quiet "Saved" by the step count. */
  saved?: boolean;
}

/**
 * The head of every Post a Job screen (boards 23, 44, 3, 45, 46; step 0 and 1b since 2026-10-21): a segmented
 * progress bar with "n of 7", then the screen's question and one helper line.
 */
export function PostJobStepHeader({ screen, question, helper, onPick, canPick, barAtEveryWidth = false, saved = false }: Props) {
  // Owner 11-20: three steps; Review (the Post screen, step 4) shows the bar full with "Ready to post".
  const rawStep = screenNumber(screen);
  const ready = rawStep > POST_JOB_STEP_COUNT;
  const step = Math.min(rawStep, POST_JOB_STEP_COUNT);
  // Post a job in Spanish (A3-3): re-renders when the language or its words arrive.
  const { t } = useLanguage();
  return (
    <header className="space-y-4">
      {/* Desktop shows the step rail instead (board 166, PostJobStepRail). A screen with no rail (the first screen, the
          job groups) keeps this bar at every width: audit 11-21 P26 found no step indicator there at 1440. */}
      <div className={`flex items-center gap-3${barAtEveryWidth ? "" : " lg:hidden"}`} data-step-bar="">
        <div className="min-w-0 flex-1 space-y-1">
        <div
          role="progressbar"
          aria-label={t("postJob.progress")}
          aria-valuemin={1}
          aria-valuemax={POST_JOB_STEP_COUNT}
          aria-valuenow={step}
          aria-valuetext={ready ? t("postJob.readyToPost") : t("postJob.stepOfLong", { step, count: POST_JOB_STEP_COUNT })}
          className="flex flex-1 gap-1.5"
        >
          {Array.from({ length: POST_JOB_STEP_COUNT }, (_, i) => {
            const seg = <span className={`block h-1 w-full rounded-full ${i < step ? "bg-primary" : "bg-border"}`} />;
            const key = POST_JOB_STEPS[i]?.first;
            // A step already passed is tappable on the phone too (owner 2026-10-25: "make the stepper
            // clickable to go back"), like the desktop rail. Back keeps what was typed. The button's 44px
            // height is the tap target; the visible segment stays the thin bar.
            return i + 1 < rawStep && key && onPick && (canPick?.(key) ?? true) ? (
              <button
                key={i}
                type="button"
                data-done=""
                data-step-pick={key}
                aria-label={t("postJob.goBackToStep", { step: i + 1 })}
                onClick={() => onPick(key)}
                className="flex-1 basis-0 -my-5 flex min-h-[44px] !min-w-0 items-center p-0"
              >
                {seg}
              </button>
            ) : (
              <span key={i} data-done={i < step ? "" : undefined} className="flex-1 basis-0 flex items-center">
                {seg}
              </span>
            );
          })}
        </div>
        {/* V-118: the bar names its three steps, so a newcomer can see nothing else (sign-up, payment) is hidden in it. */}
        <div className="flex gap-1.5" aria-hidden data-step-names="">
          {POST_JOB_STEPS.slice(0, POST_JOB_STEP_COUNT).map((s, i) => (
            <span
              key={s.key}
              className={`flex-1 basis-0 font-sans text-ds-13 leading-tight ${i + 1 === step && !ready ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
              {t(`postJob.rail.${s.key}`)}
            </span>
          ))}
        </div>
        </div>
        <span className="shrink-0 font-sans text-ds-13 font-semibold tabular-nums text-muted-foreground" aria-hidden>
          {ready ? t("postJob.readyShort") : t("postJob.stepOf", { step, count: POST_JOB_STEP_COUNT })}
        </span>
      </div>
      {saved && (
        <p data-draft-saved="" className="-mt-2 flex items-center gap-1 font-sans text-ds-12 text-muted-foreground" role="status">
          <Check className="h-3.5 w-3.5" aria-hidden /> {t("postJob.draftSaved")}
        </p>
      )}
      <div className="space-y-1.5">
        {/* Design audit r2 #4: the app bar's "Post a job" is the page's 28px title; the step question one step down
            (20px semibold), so two 28px bold headings no longer stack within 90px. */}
        <h2 className="font-display font-moment text-ds-20 font-semibold text-foreground">{question}</h2>
        <p className="font-sans text-ds-15 text-muted-foreground">{helper}</p>
      </div>
    </header>
  );
}
