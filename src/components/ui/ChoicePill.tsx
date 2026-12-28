import { useLayoutEffect, useRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { moveRovingRadio, syncRovingRadios } from "./rovingRadios";

/**
 * The app's choice pill: one option of a single-choice row (auto-tip amounts,
 * Declutter's sell-step ChipGroup since 2026-11-06). `role="radio"` with `aria-checked`, so the
 * parent is a `role="radiogroup"`.
 *
 * SELECTED wears `btn-grad-primary`, the shared glossy primary surface, never a
 * flat tint (`glossyPrimaryInvariant.test.ts`), with its ink declared inline so
 * the gradInkContrast resolver can rebuild it. `min-h-11` is declared because
 * the global `button { min-height: 44px }` EXCLUDES `[role="radio"]`. The focus
 * ring's offset is the page colour (`ring-offset-background`), never the white
 * Tailwind default (ringOffsetIsThePageNotWhite.test.ts).
 *
 * UNSELECTED (audit 1110 F408): the order card's "Leave it at my door" pill sat on a card with a hairline
 * `border-border` edge, so on a card (and with Bigger text on) it read as plain text, while the outline buttons
 * beside it kept a 1.5px `border-foreground/70` edge. The pill takes that same edge now, in every text size.
 */
export function ChoicePill({
  selected,
  className,
  children,
  onKeyDown,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  // After every draw: which pill is chosen, and which are on screen, can both have changed.
  useLayoutEffect(() => syncRovingRadios(ref.current));
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={selected}
      {...props}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (!e.defaultPrevented && moveRovingRadio(e.currentTarget, e.key)) e.preventDefault();
      }}
      className={cn(
        "flex min-h-11 items-center rounded-full px-4 font-sans text-ds-13 font-semibold transition-all",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
        selected ? "btn-grad-primary !text-[hsl(var(--parchment))]" : "border-[1.5px] border-foreground/70 bg-card text-foreground",
        className,
      )}
    >
      {/* Written out, not left in the props spread, so the gradInkContrast resolver sees the label it scores. */}
      {children}
    </button>
  );
}
