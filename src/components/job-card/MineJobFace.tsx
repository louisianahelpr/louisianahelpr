/**
 * The face of a "mine" job card (boards 14 and 21, spec §3 "Mine card"):
 * a 44px photo thumb, the title, its one details row (JobFaceMeta), ONE status line, the money on
 * the right in rust, and ONE button. Tapping the face opens the job page
 * (/jobs/:id); the button does the card's real next step.
 *
 * Shared by the poster's Posted card and the Helpr's Working card so the two
 * tabs of one screen draw one card (spec §1.3, "one of each").
 */
import { wordInLang } from "@/lib/i18n/inLang";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Briefcase, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonLabel } from "@/components/ui/pairLabel";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { getCategoryIcon } from "@/lib/categoryIcons";
import { JobProgress } from "@/components/tracker/JobProgress";
import type { JobProgressState } from "@/components/tracker/jobProgressState";

/** The card's one button: the real next step, or the quiet fallback that opens the card's controls. */
export interface MineFaceAction {
  label: string;
  onClick: () => void;
  /** "primary" for a real next step; "secondary" for the fallback (spec §3 buttons). */
  tone: "primary" | "secondary";
  /** A Helpr tracker step this button takes (helperFaceNextStep's key): the 8-step bar reads it (cardBar). */
  step?: string;
  /** A waiting card's quiet second control, drawn as a small text link ("Manage job"). */
  also?: { label: string; onClick: () => void };
  /** A visible text button under the button: the step's other answer (A3-8: "Something's not right" under Approve). */
  under?: { label: string; onClick: () => void };
  /** A small outline chip beside the one primary: the face's usual button stepped down (lead 11-05: a proposed new day
   *  takes the primary and Message becomes this chip). */
  chip?: { label: string; onClick: () => void };
  disabled?: boolean;
  /** Why a greyed button is greyed, on the line under it (the 30-minute wait on Mark it done), or what a live button
   *  does (V-127 Share my job, V-129 Report no-show). */
  note?: string;
}

/**
 * A face button's words in the reader's language (audit 11-30 High #4: "Message E2E", "Manage job" and "Open the
 * dispute" stayed English under Español). Display only: the labels stay English as data, because pairLabel,
 * hiredHelprFace and the guards read them. English is returned as written.
 */
const FACE_WORDS: Record<string, string> = {
  "Manage job": "jh.face.manage",
  "Open the dispute": "jh.face.dispute",
  "Leave a review": "jh.face.review",
  "View application": "jh.face.application",
  Confirm: "jh.face.confirm",
  "More options": "jh.face.moreOptions",
};
export function faceWords(label: string): string {
  if (FACE_WORDS[label]) return wordInLang(FACE_WORDS[label], label);
  const m = /^Message (.+)$/.exec(label);
  return m ? wordInLang("jh.face.message", label, { name: m[1] }) : label;
}

/** The line under a greyed face button: the card's face and the job page draw one note. */
export function MineFaceNote({ note, className = "" }: { note?: string; className?: string }) {
  if (!note) return null;
  return (
    <p data-mine-face-note="" className={`font-sans text-center text-ds-11 ${className}`} style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
      {note}
    </p>
  );
}

export function MineJobFace({
  jobId,
  title,
  category,
  photo,
  when,
  meta,
  status,
  money,
  moneyVoid,
  action,
  extra,
  progress,
  onCollapse,
}: {
  jobId: string;
  title: string;
  category: string | null;
  /** The job's first photo; absent, the category icon on its tint (spec §9.33 stress cases). */
  photo: string | null;
  when: string;
  /** The one-line details row (JobFaceMeta: category, place, day, time); drawn in place of `when`, which still names the face for a screen reader. */
  meta?: ReactNode;
  /** The one status line (JobStatusStrip, line variant). */
  status: ReactNode;
  /** Pre-formatted, with its "$". Null hides it (spec §1.5). */
  money: string | null;
  /** FTU-1750 (fix queue 12-03): a cancelled job's price is struck through in muted text, with this word beside it
   *  ("Not paid"); an empty string strikes it with no word (a cancellation fee line says what is paid). */
  moneyVoid?: string | null;
  /** Null when the card is open: its own step row carries the action then. */
  action: MineFaceAction | null;
  /** Under the face, above the button, OUTSIDE the link (it may hold controls):
   *  a hired Helpr's street address row (owner, 2026-09-19 en-route carve-out). */
  extra?: ReactNode;
  /** THE one tracker's bar on a collapsed card (owner, 2026-10-22: the 8 steps ON the job cards); the status
   *  line above already says what happens next. Null/absent, or off the path, draws nothing. */
  progress?: JobProgressState | null;
  /** The card is open: a small chevron beside the title shuts it (owner, 2026-10-21: no "Close" link). */
  onCollapse?: () => void;
}) {
  const Icon =
    category === "other" || !category ? Briefcase : getCategoryIcon(category);
  const navigate = useNavigate();
  const onOpen = () => navigate(`/jobs/${encodeURIComponent(jobId)}`);
  const chipFaceLabel = action?.chip ? buttonLabel(action.label) : null;
  const actionNode = action?.also ? (
        // A waiting card (owner, 2026-10-23, card critique item 13): its one button is "Message <name>", and the
        // card's controls are a small text link beside it, not a second full-width pill.
        <div className="order-3 mt-2 flex items-center gap-3 md:order-none md:mt-0 md:shrink-0">
          <Button
            type="button"
            variant="outline"
            data-mine-face-action={action.tone}
            size="sm"
            className="min-w-0 flex-1 rounded-full font-semibold md:min-w-40 md:flex-none md:px-6"
            onClick={(e) => {
              e.stopPropagation();
              action.onClick();
            }}
          >
            {faceWords(action.label)}
          </Button>
          <Button
            type="button"
            variant="link"
            size="sm"
            data-mine-face-also=""
            className="shrink-0 px-0 text-ds-13 text-muted-foreground"
            onClick={(e) => {
              e.stopPropagation();
              action.also?.onClick();
            }}
          >
            {faceWords(action.also.label)}
          </Button>
        </div>
      ) : action?.chip ? (
        // One primary with the face's usual button stepped down to a chip beside it (lead 11-05, a proposed new day).
        <div className="order-3 mt-2 flex items-center gap-2 md:order-none md:mt-0 md:shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-mine-face-chip=""
            className="shrink-0 rounded-full px-4 font-semibold"
            onClick={(e) => {
              e.stopPropagation();
              action.chip?.onClick();
            }}
          >
            {faceWords(action.chip.label)}
          </Button>
          <Button
            type="button"
            variant={action.tone === "primary" ? "primary" : "outline"}
            disabled={action.disabled}
            data-mine-face-action={action.tone}
            size="sm"
            className="min-w-0 flex-1 rounded-full font-semibold md:min-w-40 md:flex-none md:px-6"
            aria-label={buttonLabel(action.label) !== action.label ? action.label : undefined}
            onClick={(e) => {
              e.stopPropagation();
              action.onClick();
            }}
          >
            {chipFaceLabel && faceWords(chipFaceLabel)}
          </Button>
        </div>
      ) : action && (
        <Button
          type="button"
          variant={action.tone === "primary" ? "primary" : "outline"}
          disabled={action.disabled}
          data-mine-face-action={action.tone}
          size="sm"
          className="order-3 mt-2 w-full rounded-full font-semibold md:mt-0 md:w-auto md:min-w-40 md:px-6 md:shrink-0 md:order-none"
          aria-label={buttonLabel(action.label) !== action.label ? action.label : undefined}
          onClick={(e) => {
            e.stopPropagation();
            action.onClick();
          }}
        >
          {/* Owner 11-01: every confirm reads just "Confirm" (pairLabel.ts buttonLabel); the full words are its name. */}
          {faceWords(buttonLabel(action.label))}
        </Button>
      );
  const underNode = action?.under && (
        <Button
          type="button"
          variant="link"
          size="sm"
          data-mine-face-under-action=""
          className="mt-1 w-full px-0 text-ds-14 font-semibold md:w-auto md:justify-end"
          onClick={(e) => {
            e.stopPropagation();
            action.under?.onClick();
          }}
        >
          {faceWords(action.under.label)}
        </Button>
      );
  return (
    <div data-mine-face="" className="flex flex-col px-3.5 py-3 md:flex-row md:flex-wrap md:items-center md:gap-x-6 md:gap-y-2">
      {/* Tight like Browse's card (owner 2026-10-25, "polish these cards, kind of a lot of spacing"): 14px sides, 12px
          top and bottom, a 44px thumb, 8px between the face, its tracker and its button. Guard: src/test/jobsSearchIsAnIcon.test.tsx. */}
      {/* From 768px the one button sits to the right of the face, not across a 1500px card. */}
      {/* data-mine-face-col (design audit 11-17 #12): from 768px the 44px thumb stops setting the title row's
          height, so the address line sits right under a one-line title (index.css). */}
      <div className="order-1 min-w-0 md:order-none md:flex-1" data-mine-face-col="">
        <div className="flex items-start gap-1">
        <Link
          to={`/jobs/${encodeURIComponent(jobId)}`}
          data-mine-face-open=""
          // WCAG 2.5.3 (axe label-content-name-mismatch, Q1816): the name holds every word the face shows, in order.
          aria-label={[`Open ${title}`, money, when].filter(Boolean).join(", ")}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className="h-11 w-11 shrink-0 overflow-hidden rounded-xl"
            data-mine-face-thumb=""
          >
            {photo ? (
              <img
                loading="lazy"
                src={photo}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <PhotoPlaceholder
                icon={Icon}
                seed={category}
                warm
                className="h-full w-full"
                iconClassName="h-5 w-5"
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            {/* From 768px the price sits beside the title, not ~800px away at the far edge (owner, 2026-10-23,
                card critique item 14). */}
            <span className="flex items-start justify-between gap-3 md:justify-start md:gap-4">
              <span
                data-mine-face-title=""
                className="line-clamp-2 min-w-0 text-ds-16 font-bold leading-snug text-foreground [overflow-wrap:anywhere]"
              >
                {title}
              </span>
              {money && (
                <span className="shrink-0 text-right" data-mine-face-money="">
                  {moneyVoid != null ? (
                    <span className="block text-ds-14 leading-snug" data-mine-face-money-void="">
                      <span className="tabular-nums text-muted-foreground line-through">{money}</span>
                      {moneyVoid && <span className="ml-1 font-semibold text-muted-foreground">{moneyVoid}</span>}
                    </span>
                  ) : (
                  <span className="block text-ds-17 font-bold leading-snug tabular-nums text-[hsl(var(--ink-deep))]">
                    {money}
                  </span>
                  )}
                  {/* Owner 2026-11-27 (polish audit #1): the price stands alone, no "after fees". */}
                </span>
              )}
            </span>
            {when && " "}
            {/* Audit 11-30 High #5 (owner 11-27: category · location · day · time on ONE line): the face draws the
                Browse row's details line (JobFaceMeta) when the card hands one; the plain date string is the fallback. */}
            {meta ? (
              <span className="mt-0.5 block text-ds-12 text-muted-foreground" data-mine-face-meta="">
                {meta}
              </span>
            ) : when && (
              <span className="mt-0.5 block text-ds-13 text-muted-foreground">
                {when}
              </span>
            )}
          </span>
        </Link>
        {onCollapse && (
          <Button
            type="button"
            variant="ghost"
            size="iconCompact"
            data-mine-close=""
            aria-label={`Close ${title}`}
            onClick={onCollapse}
            className="-mr-2 -mt-2.5 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <ChevronUp aria-hidden="true" />
          </Button>
        )}
        </div>
        {/* Under the title column (44px thumb + 12px gap), outside the link: the
          address row holds its own press-to-map control. A tap here opens the
          job like the face does (pointer only; the link above is the keyboard
          path). The address sits above the status line (enRouteAddressVisible). */}
        {(extra || status) && (
          <div
            className="space-y-1 pl-[56px] pt-1"
            data-mine-face-under=""
            onClick={onOpen}
          >
            {extra && <div data-mine-face-extra="">{extra}</div>}
            {status && <div>{status}</div>}
          </div>
        )}
      </div>
      {/* F275a (audit 11-10): from 768px the step's other answer ("Something's not right") sat on its own row ~60px
          under the button it belongs to. The button and its answer are one right-aligned column. */}
      {action?.under ? (
        <div data-mine-face-action-group="" className="order-3 flex flex-col md:order-none md:mt-0 md:shrink-0 md:items-end">
          {actionNode}
          {underNode}
        </div>
      ) : actionNode}
      <MineFaceNote note={action?.note} className="order-3 mt-1 md:order-none md:basis-full md:mt-0 md:text-right" />
      {/* The tracker under the face, above the button on phone (order); from 768px a full-width row of its own under face + button, so the
          eight full step names fit beside the rail. */}
      {/* A2-L19 (2026-10-29): no bar for a cancelled (or refunded) card. Its "cancelled" tone is eight empty grey
          segments under the word "Cancelled", and the status line above already says "Cancelled": it said it twice. */}
      {/* Polish audit 11-27 #111: nor once every step is done (stage 8, jobProgressState): a full bar under the status
          line's "Finished Fri, Nov 27 at 9:22 AM" said it twice too. */}
      {progress && progress.stage !== null && progress.tone !== "cancelled" && progress.stage < 8 && (
        <div className="order-2 pt-2 md:order-none md:basis-full md:pt-0" data-mine-face-progress="" onClick={onOpen}>
          <JobProgress progress={progress} barOnly />
        </div>
      )}
    </div>
  );
}

/**
 * The top of an OPEN mine card: the full meta row (the poster's own address,
 * a hired Helpr's street address, expiry, series). Nothing may go after the
 * step row (Q1567); the way back is the chevron beside the title (MineJobFace
 * onCollapse). A tap on the row opens the job, like the face; holding the
 * address opens the map.
 */
export function MineOpenMeta({ jobId, meta }: { jobId: string; meta: ReactNode }) {
  const navigate = useNavigate();
  if (!meta) return null;
  return (
    <div className="px-4 pb-1" data-mine-expanded-meta="">
      <div className="min-w-0" onClick={() => navigate(`/jobs/${encodeURIComponent(jobId)}`)}>
        {meta}
      </div>
    </div>
  );
}
