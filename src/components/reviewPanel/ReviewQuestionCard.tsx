import type { ReactNode } from "react";
import { Textarea } from "@/components/ui/textarea";
import { StarRow } from "./StarRow";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * THE review block (boards 35/36): one question, five stars, the one-tap tags
 * and an optional few words, on one card. Both review surfaces render it:
 * the Job done screen right after release (CompletionPrompts) and the
 * completed card's Review (ReviewForm), in both directions, so a poster rating
 * a Helpr and a Helpr rating a poster see the same layout with their own tags.
 *
 * Tags are toggled into the free text as "A, B" (the shape both writers have
 * always stored in `reviews.feedback`).
 */
/** reviews_feedback_length (20261217005500). */
export const REVIEW_TEXT_MAX = 1000;

export function ReviewQuestionCard({
  question,
  rating,
  onRating,
  tags,
  feedback,
  onFeedback,
  otherName,
  children,
}: {
  question: string;
  rating: number;
  onRating: (v: number) => void;
  tags: readonly string[];
  feedback: string;
  onFeedback: (next: string) => void;
  /** FTU-0421: the person being reviewed (first name), for the "won't see it until" line. */
  otherName?: string;
  /** Extra inputs under the text box (ReviewForm's photo row). */
  children?: ReactNode;
}) {
  const selected = (tag: string) => feedback.split(", ").includes(tag);
  const toggle = (tag: string) => {
    const parts = feedback.split(", ").filter(Boolean);
    onFeedback(parts.includes(tag) ? parts.filter((p) => p !== tag).join(", ") : [...parts, tag].join(", "));
  };
  return (
    <div
      className="rounded-ds-lg p-4 space-y-3 min-w-0"
      style={{ background: "hsl(var(--card))", boxShadow: "0 4px 18px rgba(32,30,26,0.06)" }}
    >
      <p className="font-sans font-bold text-ds-15 text-center" style={{ color: "hsl(var(--ink-deep))" }}>
        {question}
      </p>
      <StarRow value={rating} onChange={onRating} label={question} />
      <div role="group" aria-label="Quick review tags" className="flex flex-wrap justify-center gap-2">
        {tags.map((tag) => {
          const on = selected(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(tag)}
              // SELECTED = GLOSSY (CLAUDE.md: primary and selected controls
              // wear btn-grad-primary); unselected is the plain outlined pill.
              className={`min-h-11 px-4 rounded-full font-sans font-semibold text-ds-13 transition-all active:scale-[0.97] ${on ? "btn-grad-primary" : ""}`}
              style={
                on
                  ? { color: "hsl(var(--parchment))" }
                  : { background: "hsl(var(--card))", color: "hsl(var(--ink-deep))", border: "1px solid hsl(var(--olivewood) / 0.22)" }
              }
            >
              {tag}
            </button>
          );
        })}
      </div>
      <Textarea
        aria-label="A few words (optional)"
        placeholder={wordInLang("rv.placeholderPublic", "Add a few words (shown on their profile)")}
        value={feedback}
        onChange={(e) => onFeedback(e.target.value)}
        // JOB-396: the server caps review text at 1,000 characters (reviews_feedback_length).
        maxLength={REVIEW_TEXT_MAX}
        rows={2}
        className="rounded-ds-md font-sans text-ds-16"
      />
      {/* FTU-0421 (fix queue 12-03 Q3-23): before sending, say it's public, held until both review, and final. */}
      <p className="text-ds-13 text-muted-foreground" data-review-rules="">
        {otherName
          ? wordInLang("rv.rulesNamed", `${otherName} won't see your review until they leave theirs, or after 14 days. You can't change it once it's sent.`, { name: otherName })
          : wordInLang("rv.rules", "They won't see your review until they leave theirs, or after 14 days. You can't change it once it's sent.")}
      </p>
      {children}
    </div>
  );
}
