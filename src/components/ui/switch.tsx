import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { hapticLight } from "@/lib/haptics";

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, onCheckedChange, ...props }, ref) => {
  const handleCheckedChange = React.useCallback(
    (checked: boolean) => {
      // Light haptic tick on every toggle — no-ops silently on web.
      void hapticLight();
      onCheckedChange?.(checked);
    },
    [onCheckedChange],
  );

  return (
    <SwitchPrimitives.Root
      className={cn(
        // iOS-style track: 31×51 px, pill shape, smooth transition.
        // `group`: the thumb's check glyph reads this root's data-state (F484).
        "group peer inline-flex h-[31px] w-[51px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent",
        // 44px hit area WITHOUT touching the 31px visual. Apple's own switch
        // is 31pt tall and still satisfies the 44pt minimum, because UIKit
        // gives it a hit region larger than its artwork — this reproduces
        // that. The ::after overlay is invisible, participates in hit-testing
        // on this element's behalf, and is absolutely positioned so it adds no
        // layout. The track is already 51px wide, so only height needs help.
        //
        // STATE THE HEIGHT, DON'T DERIVE IT. This was `-inset-y-[7px]` with a
        // comment claiming "31 + 2×7 = 45px". It measured 41px. `inset` is
        // resolved against the *padding* box, and `border-2 border-transparent`
        // under `box-sizing: border-box` makes that 31 − 4 = 27px, so the real
        // sum was 27 + 2×7 = 41. Empirically a tap 6px above or below the track
        // did not toggle — on every Switch in the app, including the Simple
        // Mode toggle on /accessibility, i.e. a sub-minimum target on the
        // accessibility screen itself.
        //
        // `h-11` + centring states 44px outright, so it stays 44px if the
        // border, height or box-sizing ever change again.
        "relative after:absolute after:content-[''] after:inset-x-0",
        "after:top-1/2 after:h-11 after:-translate-y-1/2",
        // Checked → the olive ACTION colour (spec v2 §1.1: every toggle that is on
        // is olive, board 90, 2026-10-20). It was --olivewood, the near-black ink.
        "data-[state=checked]:bg-[hsl(var(--bark))]",
        // Dark mode swaps --olivewood to a warm near-white, so the ON track
        // turned cream under a white thumb: the two read as one pale lozenge
        // and ON was hard to tell from OFF at a glance (Availability day rows,
        // 2026-09-07). --bark in dark is the mid olive the FAB wears — a white
        // thumb on it has the same figure/ground relationship light mode has.
        "dark:data-[state=checked]:bg-[hsl(var(--bark))]",
        "data-[state=unchecked]:bg-[hsl(var(--ink-deep)/0.18)]",
        // V-326 (fix queue 1203): the OFF track was a pale pill on white, barely there beside the olive ON switches.
        // Its 2px edge is drawn at half ink (about 3.2:1 on white, the non-text contrast bar), so OFF reads as a control.
        "data-[state=unchecked]:border-[hsl(var(--ink-deep)/0.5)]",
        // Inner shadow gives the sunken-track feel iOS uses.
        "shadow-inner",
        // Smooth color + focus transitions.
        "transition-colors duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--olivewood))] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      onCheckedChange={handleCheckedChange}
      {...props}
      ref={ref}
    >
      <SwitchPrimitives.Thumb
        className={cn(
          // Thumb: white pill, subtle drop shadow, iOS-precise dimensions.
          "pointer-events-none block h-[27px] w-[27px] rounded-full bg-white",
          "shadow-[0_2px_4px_rgba(0,0,0,0.20),0_1px_2px_rgba(0,0,0,0.12)]",
          "ring-0 transition-transform duration-200 ease-in-out",
          "data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0",
          // The glyph below is centred in the thumb.
          "flex items-center justify-center",
        )}
      >
        {/* F484 (whole-app audit 11-10, dark mode): ON and OFF differed only by knob side and track tint, hard to
            read at a glance on the dark notification rows. A small olive check inside the thumb shows while the
            switch is on, so the state has a glyph as well as a colour. Decorative: the control's aria-checked is
            the state. Guard: src/test/switchOnStateShowsACheck.test.tsx. */}
        <Check
          aria-hidden="true"
          className="h-3.5 w-3.5 text-[hsl(var(--bark))] opacity-0 transition-opacity duration-200 group-data-[state=checked]:opacity-100"
        />
      </SwitchPrimitives.Thumb>
    </SwitchPrimitives.Root>
  );
});
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
