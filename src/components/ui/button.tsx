import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// ─────────────────────────────────────────────────────────────────────────────
// Elevation system — TestFlight #2 feedback "buttons look flat next to cards"
//
// Four cumulative depth treatments, applied selectively per variant so the
// hierarchy stays legible (a ghost button and a primary CTA must NOT read at
// the same elevation):
//
//   1. ELEVATION  — 3-layer drop shadow: tight 1px contact shadow + a medium
//      2px/6px ambient + a very soft 8px halo. Three layers prevent the
//      "single hard line" pasted-on look and give the button real lift.
//   2. HIGHLIGHT  — inner 1px top-edge cream highlight (cream for filled,
//      white for outline), picking up light from above so the button feels
//      embossed / lit rather than painted flat.
//   3. PRESS      — on `:active`, scale 0.97 (crisper than translate alone)
//      AND collapse the ambient + halo shadows so the button physically
//      depresses under the finger. Spring easing bounces back cleanly.
//   4. GRADIENT   — barely-perceptible 0% → 92% vertical gradient on the
//      bark PRIMARY CTA only. Just enough that the surface reads as
//      "solid + lit from above" instead of a flat fill.
//
// Brand tokens live as raw HSL CSS vars (NOT in tailwind.config.ts), so they
// MUST be referenced as `hsl(var(--token) / alpha)` — `bg-ink-deep` is a
// no-op class.
// ─────────────────────────────────────────────────────────────────────────────
// Nearly flat (owner, 2026-10-18, option 3B): one small soft shadow, no inner
// top highlight (that "shine" is what made the olive read as glossy).
const ELEV_FILLED =
  "shadow-[0_1px_2px_hsl(var(--ink-deep)/0.10),0_2px_6px_-2px_hsl(var(--ink-deep)/0.12)] " +
  "active:scale-[0.97] active:shadow-[0_1px_1px_hsl(var(--ink-deep)/0.14)]";
// Flat (design audit 11-08 B §4.4 [shared], owner picks 11-08): an outline button has NO shadow, only its outline and
// the press. Three or four raised outlines side by side read as noise; Vinted, Depop and Mercari use flat outlines.
const ELEV_OUTLINE = "shadow-none active:scale-[0.97]";

// Hover shared by ALL green primary CTAs. `hover:brightness-110` and nothing
// else — the filled-surface arm of the one interaction treatment (see "THE ONE
// INTERACTION TREATMENT" in src/index.css). A gradient fill cannot take a
// `bg-*` utility without being overwritten, so brightening it is the only way
// to tint it; that is the whole reason two mechanisms exist.
//
// WHAT THIS USED TO BE, and why it is gone (owner, 2026-09-19: "some back
// buttons or any button moves on hover, some has a square grey background on
// hover, etc. all of these need to be consistent"):
//
//   hover:-translate-y-px  — REMOVED. This is the single most-rendered control
//     in the app, so it was the largest source of the complaint. A control
//     that lifts moves the target out from under a cursor still arriving at
//     it: a Fitts's-law regression, worse on a trackpad, and in a stacked
//     footer it nudges the button you were aiming at. It also made the primary
//     the ONLY variant that moved — ghost, outline and secondary swapped a
//     background and held still — which is precisely the inconsistency named.
//
//   hover:shadow-[...bark glow...]  — REMOVED. A second, competing treatment
//     on the same gesture: the primary grew a glow while every other variant
//     did not. The resting 3-layer ELEV_FILLED shadow already says "this is
//     raised"; restating it louder on hover said nothing new.
//
// The `active:` press (scale + shadow collapse) from ELEV_FILLED is untouched
// and still wins on tap, because Tailwind orders `active` after `hover`.
const GREEN_CTA_HOVER = "hover:brightness-110";

const buttonVariants = cva(
  // transition covers transform + box-shadow so the press collapse and
  // spring-back animate together, plus `filter` (the filled-surface hover
  // tint) and `background-color` (the unfilled-surface hover tint, applied by
  // `.ctl-tint` on ghost/outline). All four are named here because this
  // utility overrides `.ctl-tint`'s own transition — see the note beside
  // `.ctl-tint` in src/index.css. duration-150 on the press (fast, snappy)
  // and the spring easing bounces back on release without needing two
  // separate durations — `ease-ds-spring` (--ease-spring) is our brand spring.
  //
  // PILL SHAPE (owner, 2026-10-29: "should all be pill shaped", sent with the
  // Home empty feed's rounded-rectangle "Post a job"). Every button is
  // `rounded-full`; a call site never restates or overrides the radius.
  // `squircle` left this base at the same time: it is a no-op marker (see the
  // note at `.squircle` in src/index.css) and the CSS rule still survives the
  // purge through its other call sites. Guarded by
  // src/test/buttonsArePills.test.ts.
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-ds-15 font-bold tracking-[-0.01em] ring-offset-background transition-[transform,box-shadow,filter,background-color] duration-[150ms] ease-ds-spring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Primary CTA. `text-primary-foreground` nominally resolves to the
        // light parchment cream via a two-hop token chain
        // (text-primary-foreground -> --primary-foreground -> --parchment),
        // but that chain has repeatedly lost the cascade in the Capacitor
        // WebView and rendered dark-on-olive (reported multiple times). Pin
        // the cream explicitly with `!text-[...]` plus a descendant `[&_*]`
        // rule so an `asChild` <a> child can't inherit a darker color
        // either — independent of variant token resolution.
        //
        // Depth: all 4 treatments (filled primary CTA).
        //
        // ONE primary button (C2). `default`, `bark` and `hero` were three
        // names for the same thing: all three applied btn-grad-primary, the
        // pinned cream text, GREEN_CTA_HOVER and ELEV_FILLED. `bark` added a
        // border and re-declared Montserrat (already the global sans); `hero`
        // added a shimmer sweep. Three names meant a reviewer could not tell
        // from a diff whether a CTA had changed importance.
        //
        // `primary` is the name; `default` is kept as the cva fallback so a
        // <Button> with no variant still works, and points at the same string.
        primary:
          "btn-grad-primary !text-[hsl(var(--parchment))] [&_*]:!text-[hsl(var(--parchment))] " +
          GREEN_CTA_HOVER + " " +
          ELEV_FILLED,
        default:
          "btn-grad-primary !text-[hsl(var(--parchment))] [&_*]:!text-[hsl(var(--parchment))] " +
          GREEN_CTA_HOVER + " " +
          ELEV_FILLED,
        // Destructive: shadow + highlight + press, NO gradient — keep red
        // flat-looking so it doesn't get accidentally pressed.
        destructive:
          "bg-[hsl(var(--alert))] !text-[hsl(var(--destructive-foreground))] [&_*]:!text-[hsl(var(--destructive-foreground))] hover:brightness-110 " + ELEV_FILLED,
        // Outline: shadow #1 ONLY — outlines stay clean and minimal, no
        // inner highlight, no gradient.
        //
        // Hover was `hover:bg-secondary hover:text-secondary-foreground` — a
        // SOLID sand fill that replaced the translucent background outright,
        // which is the "square grey background on hover" the owner reported.
        // `.ctl-tint` is the unfilled-surface arm of the one treatment: an
        // 8% olivewood wash, the same wash every other unfilled control in
        // the app now gets. The text colour no longer changes with it — an
        // outline button inherits its ink and had no reason to restate it.
        outline:
          "ctl-tint border-[1.5px] border-foreground/70 bg-background/70 backdrop-blur-md " +
          ELEV_OUTLINE,
        // Secondary / parchment-tint: shadow + highlight + press, no gradient.
        //
        // This one is FILLED (sand), so it takes the filled arm — a tint by
        // filter, because a `bg-*` on hover would swap the fill rather than
        // tint it. `brightness-95` darkens, where the old `hover:bg-secondary/80`
        // went more transparent and therefore LIGHTER over the parchment page.
        // Darker is the direction every unfilled control moves under
        // `.ctl-tint`, so this is what makes secondary agree with ghost and
        // outline rather than reading as a different species of button.
        secondary:
          "bg-secondary text-secondary-foreground hover:brightness-95 " + ELEV_FILLED,
        // Ghost / link: intentionally FLAT. No elevation — these read as
        // tertiary affordances and must not compete with filled CTAs.
        // Same `.ctl-tint` wash as outline: a ghost and an outline button side
        // by side must not hover differently, and they used to.
        ghost: "ctl-tint",
        link: "link-standard text-primary shadow-none",
      },
      size: {
        default: "h-14 px-6 py-2 text-ds-16",
        // `default` that grows instead of clipping: a long label at 320 in
        // Senior mode wraps to a second line (senior-mode-no-silent-cut).
        wrap: "h-auto min-h-14 px-6 py-2 text-ds-16 whitespace-normal text-center",
        sm: "h-11 px-4 text-ds-14",
        // `sm` that grows instead of clipping: a row-like pill whose label carries user text (Handover's "Add porch
        // pickup to {title}", Q2709 11-05) wraps to a second line at 375 instead of running past the edge.
        wrapSm: "h-auto min-h-11 px-4 py-2 text-ds-14 whitespace-normal",
        // `wrap` that is 44px on a phone (under 640) and 56px wider: the Declutter item page's fixed bottom bar (owner 11-14,
        // Depop/Vinted audit item 9: "44px buttons"), so the bar stays slim on a phone.
        wrapBar: "h-auto min-h-11 px-6 py-1 text-ds-16 whitespace-normal text-center sm:min-h-14 sm:py-2",
        // 48px: between `sm` (44) and `default` (56), for a full-width secondary pill such as You's "Log out"
        // (lead decision 11-01, B91). A named size so no call site hand-sets h-12 (no-button-height-override).
        // Text-sized: a "more" / "less" toggle that sits inside a line of copy (the phone profile bio, owner 11-14 Depop
        // profile). No height floor and no padding, so the line keeps its height; the call site gives the 44px hit area
        // (a ::before or .tap-44), as .link-standard does.
        inline: "h-auto min-h-0 min-w-0 p-0",
        // `inline` that keeps the 44px tap height on its own box: a text link standing alone in a row (the gift-guide
        // printables' "12x18 print ›  Wide banner ›  Print at Walgreens ›", owner 11-22 #15). Its class says the 44px it
        // renders, so the sweep's button-geometry check reads no ignored size (a11y-webkit-prod 46052894433, Q1816).
        inlineTap: "h-auto min-h-11 min-w-0 p-0",
        md: "h-12 px-5 text-ds-16",
        // `default` from lg (900px) up, `sm` below it: the public profile's phone action row (Hire me | Share, owner
        // 11-14 Depop review item 10) is 44px on a phone and stays the 56px desktop button. A named size so no call site
        // hand-sets max-lg:h-11 (no-button-height-override).
        phoneSm: "h-14 px-6 py-2 text-ds-16 max-lg:h-11 max-lg:px-4 max-lg:py-0 max-lg:text-ds-14",
        lg: "h-[60px] px-8 text-ds-17",
        // Phone audit 11-25 #10: the auth screens' main button (Log in, Create account) is `lg` (60px) from 480px up and
        // 48px on a phone, where the card's frame is dropped too (.auth-card). A named size, never a hand-set height.
        authMain: "h-12 px-8 text-ds-16", // audit 11-30 Medium #13: 48px at every width, every auth screen
        xl: "h-16 px-10 text-ds-18",
        icon: "h-14 w-14",
        // A 48px icon disc beside a large value (Post a job's budget - / + steppers, Q2709 11-04): over the 44px tap minimum,
        // a 20px glyph.
        iconMd: "h-12 w-12 [&_svg]:size-5",
        // A 40px visual circle inside a 44px tap area (lead decision 10-31, B41 handoff): the HIT AREA is padded, not the
        // visual. The 2px transparent border keeps the box (and the tap target) at 44 while `bg-clip-padding` paints
        // the fill, and an inset ring, inside it, at 40. For quiet toolbar icons (`variant="ghost"`): an outline
        // variant's own border and a filled variant's outer shadow would sit on the 44 edge, so they do not use it.
        // Guard: src/test/iconCompactButton.test.ts.
        iconCompact: "h-11 w-11 border-2 border-transparent bg-clip-padding [&_svg]:size-5",
        // The dock's raised create disc (HELPR-DESIGN-SPEC §3: 60px, a 28px glyph). Its one call site is MobileNav (B85 11-01).
        iconLarge: "h-[60px] w-[60px] [&_svg]:size-7",
        // NOTE: an "icon-sm" size (h-9 w-9 = 36px) used to live here. It was a
        // 36×36 tap target — under Apple's 44pt and Android's 48dp minimums —
        // sitting in the shared primitive where it was the variant most likely
        // to spread. It had ZERO call sites, so it was deleted rather than
        // resized: nothing rendered smaller, and the trap is gone.
        //
        // If you need a smaller-LOOKING icon button, do NOT re-add a smaller
        // box. Keep the 44px target and shrink the glyph inside it — the hit
        // area is the accessibility contract, the glyph is just paint.
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Marketing shimmer sweep — the only thing the old `hero` variant added
   *  over the primary CTA. A prop rather than a variant, so "is this the
   *  primary action?" and "does it sparkle?" stay separate questions. */
  shimmer?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, shimmer = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const SHIMMER =
      "relative overflow-hidden before:absolute before:inset-0 before:bg-gradient-to-r " +
      "before:from-transparent before:via-white/25 before:to-transparent before:-translate-x-full " +
      "hover:before:translate-x-full before:transition-transform before:duration-700 before:ease-out";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }), shimmer && SHIMMER)}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
