/**
 * Small shared pieces of the 25 Days sponsor page sections (Sections.tsx), split out so that file stays under the
 * componentSizeRatchet line limit: the placeholder preview switch, Txt, scrollToId and SectionTitle.
 */
import { createContext, useContext, type ReactNode } from "react";
import { hasPlaceholder, placeholderRuns } from "@/lib/sponsor/placeholders";
import { prefersReducedMotion } from "./confetti";
import { StarRule } from "./Decor";

/** Dev preview only: show [placeholders] highlighted instead of hiding them. */
export const PlaceholderPreview = createContext(false);

/** Renders text, or (preview only) text with its [placeholders] highlighted; null when hidden. */
export function useShow(text: string | null | undefined): boolean {
  const preview = useContext(PlaceholderPreview);
  return preview || !hasPlaceholder(text);
}

export function Txt({ text }: { text: string }) {
  const preview = useContext(PlaceholderPreview);
  if (!preview || !hasPlaceholder(text)) return <>{text}</>;
  return (
    <>
      {placeholderRuns(text).map((r, i) => (r.placeholder ? <mark key={i} className="lh25-ph">{r.text}</mark> : <span key={i}>{r.text}</span>))}
    </>
  );
}

export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
}

export function SectionTitle({ children, kicker }: { children: ReactNode; kicker?: ReactNode }) {
  return (
    <div className="lh25-section-title">
      {kicker ? <div className="lh25-kicker">{kicker}</div> : null}
      <h2>{children}</h2>
      <StarRule className="lh25-title-rule" />
    </div>
  );
}
