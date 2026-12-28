import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useWheelStep } from "@/hooks/useWheelStep";

const PERIOD_OPTIONS: SegmentedOption<"AM" | "PM">[] = [
  { value: "AM", label: "AM" },
  { value: "PM", label: "PM" },
];

interface TimePickerWheelProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  /** Accessible name for the desktop `<input type="time">` (the phone wheels
   *  label their own Hour / Minute / AM-PM controls). */
  ariaLabel?: string;
  /**
   * Which control to draw.
   *
   * `"auto"` (default, unchanged) swaps to a native `<input type="time">` on
   * the desktop website. That swap exists for ONE reason, recorded below: a
   * wheel stretched across a ~1030px form column becomes a 500px box holding
   * one giant digit, and a mouse cannot spin it.
   *
   * `"wheels"` opts out. The reason it has to exist is that the swap is keyed
   * on the DEVICE and the problem is the CONTAINER — so it also fired inside
   * the 300px "Set hours" popover on Availability, where the wheels were never
   * too wide and the native field is strictly worse: it rendered as the
   * half-filled "05:-- PM" with a clock glyph, and `<input type="time">` draws
   * differently in every browser and in the WKWebView, which breaks the
   * one-surface rule this app holds to. A narrow, fixed-width host passes
   * `"wheels"` and keeps the app's own control on every platform.
   */
  variant?: "auto" | "wheels";
}

const HOUR_OPTIONS = Array.from({ length: 12 }, (_, i) => (i === 0 ? 12 : i));
const MINUTE_OPTIONS = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];
const ITEM_HEIGHT = 44;

function parse24(time: string) {
  if (!time) return null;
  const [hStr, mStr] = time.split(":");
  const h = Number(hStr);
  const m = Number(mStr || 0);
  const period: "AM" | "PM" = h >= 12 ? "PM" : "AM";
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  const snapped = MINUTE_OPTIONS.reduce((prev, curr) =>
    Math.abs(Number(curr) - m) < Math.abs(Number(prev) - m) ? curr : prev,
  );
  return { hour12, minute: snapped, period };
}

function to24(hour12: number, minute: string, period: "AM" | "PM") {
  let h = hour12;
  if (period === "AM" && h === 12) h = 0;
  if (period === "PM" && h !== 12) h += 12;
  return `${String(h).padStart(2, "0")}:${minute}`;
}

interface WheelProps {
  options: (string | number)[];
  value: string | number | null;
  onChange: (v: string) => void;
  ariaLabel: string;
  disabled?: boolean;
}

function Wheel({ options, value, onChange, ariaLabel, disabled }: WheelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEmitted = useRef<string | null>(null);
  // A scroll commits a value ONLY after the person has touched this wheel.
  // WebKit (Safari, and the iOS app's WKWebView) fires trusted scroll events
  // on a freshly mounted snap list (measured on prod 2026-10-12, Playwright
  // WebKit 390x844: Hour and Minute each fired one at scrollTop 1 on mount),
  // and this handler turned that into a pick of the resting rows, 12 and 00.
  // Post a Job then read "Wed, Oct 14 · 12:00 AM" for a poster who never chose
  // a time, and its "Pick a start time to continue" gate never showed (Q1660).
  const touched = useRef(false);
  const markTouched = () => { touched.current = true; };

  useEffect(() => {
    const el = ref.current;
    if (!el || value == null) return;
    const idx = options.findIndex((o) => String(o) === String(value));
    if (idx < 0) return;
    // A value this wheel did not just scroll to itself (a tap, a chip, a draft): the scroll below is ours, not a pick.
    if (lastEmitted.current !== String(value)) touched.current = false;
    el.scrollTo({ top: idx * ITEM_HEIGHT, behavior: "auto" });
    lastEmitted.current = String(value);
  }, [value, options]);

  const handleScroll = () => {
    const el = ref.current;
    if (!el) return;
    if (!touched.current) return;
    // Read NOW, not in the timer. Post a job keeps every screen mounted and only hides it, and a hidden list reads
    // scrollTop 0, so a timer left running by a quick Continue set the FIRST row: 8:50 AM was posted as 8:00 AM
    // (reproduced 2026-12-27, Chromium 390 and 1440; it stopped e2e-journeys at "Review your post").
    const seenTop = el.scrollTop;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const idx = Math.round(seenTop / ITEM_HEIGHT);
      const clamped = Math.max(0, Math.min(options.length - 1, idx));
      const v = String(options[clamped]);
      if (v !== lastEmitted.current) {
        lastEmitted.current = v;
        onChange(v);
      }
    }, 120);
  };

  // A wheel still coming to rest when the poster taps Continue must not fire after it is gone: a removed element reads
  // scrollTop 0, so the late timer set the FIRST row (an 8:50 AM pick became 8:00 AM; e2e-journeys, 2026-12-22).
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  // Mouse wheel / trackpad: one row per notch, slow swipes add up (useWheelStep).
  const currentIndex = () => {
    const known = lastEmitted.current ?? (value == null ? null : String(value));
    const i = known == null ? -1 : options.findIndex((o) => String(o) === known);
    return i >= 0 ? i : Math.round((ref.current?.scrollTop ?? 0) / ITEM_HEIGHT);
  };
  useWheelStep(
    ref,
    (steps) => {
      const next = Math.max(0, Math.min(options.length - 1, currentIndex() + steps));
      pick(String(options[next]));
    },
    (dir) => {
      const i = currentIndex();
      return dir > 0 ? i < options.length - 1 : i > 0;
    },
    disabled,
  );

  // Tap-to-select. The wheel only commits on a scroll event, so the value
  // resting in the band at mount (12 / 00 for an empty field) could not be
  // chosen without scrolling away and back. A tap on any row selects it.
  const pick = (v: string) => {
    if (disabled) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // The list now glides to the tapped row; the rows it passes are not picks.
    touched.current = false;
    lastEmitted.current = v;
    onChange(v);
  };

  return (
    <div
      data-allow-scroll="true"
      className={cn(
        "relative flex-1 overflow-hidden rounded-2xl border border-input bg-background/70 touch-pan-y native-scroll-area",
        disabled && "opacity-50 pointer-events-none",
      )}
      style={{ height: ITEM_HEIGHT * 3 }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-2 rounded-ds-md bg-primary/10 border border-primary/20"
        style={{ top: ITEM_HEIGHT, height: ITEM_HEIGHT }}
      />
      <div
        ref={ref}
        onScroll={handleScroll}
        onPointerDown={markTouched}
        onTouchStart={markTouched}
        onWheel={markTouched}
        onKeyDown={markTouched}
        data-allow-scroll="true"
        // axe `scrollable-region-focusable`: the scrollable element must
        // itself be keyboard-reachable. Move role="listbox" + aria-label
        // onto this div (it's the real listbox region) and expose it as
        // a tab stop so a keyboard user can land on the picker and then
        // arrow-scroll its options.
        role="listbox"
        aria-label={ariaLabel}
        tabIndex={disabled ? -1 : 0}
        className="h-full overflow-y-auto scroll-smooth no-scrollbar snap-y snap-mandatory overscroll-contain touch-pan-y native-scroll-area focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
        style={{
          scrollSnapType: "y mandatory",
          scrollPaddingTop: ITEM_HEIGHT,
          scrollPaddingBottom: ITEM_HEIGHT,
          WebkitOverflowScrolling: "touch",
          // Fade the top + bottom rows so the wheel visibly reads as
          // "scroll for more" — the dimmed adjacent values no longer
          // look like stray labels under the selected number.
          maskImage:
            "linear-gradient(to bottom, transparent 0%, black 32%, black 68%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, black 32%, black 68%, transparent 100%)",
        }}
      >
        <div style={{ height: ITEM_HEIGHT }} aria-hidden />
        {options.map((opt) => {
          const isActive = String(opt) === String(value);
          return (
            <div
              key={String(opt)}
              className={cn(
                "flex items-center justify-center text-ds-17 font-semibold tracking-tight tabular-nums snap-center select-none",
                isActive ? "text-foreground" : "text-muted-foreground",
              )}
              style={{ height: ITEM_HEIGHT }}
              role="option"
              aria-selected={isActive}
              onClick={() => pick(String(opt))}
            >
              {opt}
            </div>
          );
        })}
        <div style={{ height: ITEM_HEIGHT }} aria-hidden />
      </div>
    </div>
  );
}

export function TimePickerWheel({ value, onChange, disabled, className, ariaLabel = "Time", variant = "auto" }: TimePickerWheelProps) {
  // With no value the wheels rest at their first rows — 12 and 00 — so the
  // fallback for the fields a first touch does NOT set must be what is
  // visibly in the band, or tapping "PM" on an empty field would commit an
  // hour the poster never saw.
  const parsed = parse24(value) || { hour12: 12, minute: "00", period: "AM" as const };
  const hasValue = !!value;
  const isWebDesktop = useIsWebDesktop();
  // AM OR PM IS THE POSTER'S CHOICE (owner, 2026-10-14, Q1733: "make them
  // pick AM/PM"). On an empty time, an hour or minute picked before AM/PM is
  // held here and nothing is committed, so the form still reads "no time" and
  // its gate asks for one; the first AM/PM tap commits the whole time. Before,
  // update() filled the missing period with AM: tapping 3 and 30 committed
  // 3:30 AM without the poster ever choosing AM (seen 2026-10-12, WebKit 390).
  const [pending, setPending] = useState<{ hour12?: number; minute?: string }>({});
  useEffect(() => {
    if (value) setPending({});
  }, [value]);

  // Desktop website: a native time field, not the phone wheels. Stretched
  // across a 1030px form column each wheel became a 500px-wide box showing
  // one giant digit, and a mouse has no natural way to spin one. The native
  // control is the desktop convention, reads empty ("--:-- --") until a time
  // is chosen, and is capped to a sensible width. Phones and the native app
  // (never web-desktop, even on iPad) keep the wheels untouched.
  if (isWebDesktop && variant === "auto") {
    return (
      <Input
        type="time"
        step={300}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label={ariaLabel}
        // `color-scheme` follows the theme so Chromium draws the clock glyph (and
        // its popup) light-on-dark in dark mode instead of a black glyph on a
        // dark field. The field is a flex row with the clock pinned to its end.
        className={cn(
          "max-w-[10.5rem] tabular-nums [color-scheme:light] dark:[color-scheme:dark]",
          "[&::-webkit-calendar-picker-indicator]:ml-auto [&::-webkit-calendar-picker-indicator]:cursor-pointer",
          "[&::-webkit-datetime-edit]:flex-none",
          className,
        )}
      />
    );
  }

  const update = (field: "hour" | "minute" | "period", val: string) => {
    if (!hasValue && field !== "period") {
      setPending((cur) => (field === "hour" ? { ...cur, hour12: Number(val) } : { ...cur, minute: val }));
      return;
    }
    const base = hasValue ? parsed : { ...parsed, ...pending };
    const h = field === "hour" ? Number(val) : base.hour12;
    const m = field === "minute" ? val : base.minute;
    const p = (field === "period" ? (val as "AM" | "PM") : parsed.period);
    onChange(to24(h, m, p));
  };
  const awaitingPeriod = !hasValue && (pending.hour12 != null || pending.minute != null);

  return (
    <div data-allow-scroll="true" className={cn("space-y-3 native-scroll-area", className)}>
      <div className="flex items-stretch gap-2">
        <Wheel
          ariaLabel="Hour"
          options={HOUR_OPTIONS}
          value={hasValue ? parsed.hour12 : (pending.hour12 ?? null)}
          onChange={(v) => update("hour", v)}
          disabled={disabled}
        />
        <div className="flex items-center text-ds-24 font-semibold text-muted-foreground">:</div>
        <Wheel
          ariaLabel="Minute"
          options={MINUTE_OPTIONS}
          value={hasValue ? parsed.minute : (pending.minute ?? null)}
          onChange={(v) => update("minute", v)}
          disabled={disabled}
        />
      </div>

      <SegmentedControl
        ariaLabel="AM or PM"
        layout="grid"
        gridClassName="grid-cols-2"
        options={PERIOD_OPTIONS}
        value={hasValue ? parsed.period : null}
        onChange={(v) => update("period", v)}
        disabled={disabled}
      />
      {awaitingPeriod && (
        <p role="status" className="text-ds-13 font-medium text-center" style={{ color: "hsl(var(--burnt-sienna))" }} data-testid="time-pick-period">
          Pick AM or PM
        </p>
      )}
      {/* Audit 11-21 (L33): an empty time rests the wheels on 12 : 00 with neither AM nor PM picked, which read as a
          time that would be saved (noon? midnight?). Nothing is set until the poster picks; this says so. */}
      {!hasValue && !awaitingPeriod && (
        <p className="text-ds-13 text-center text-muted-foreground" data-testid="time-pick-empty">
          No time picked yet
        </p>
      )}
    </div>
  );
}
