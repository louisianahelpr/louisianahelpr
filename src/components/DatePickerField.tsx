import { lazy, Suspense, useState } from "react";
import { Calendar as CalendarIcon, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { parseLocalDate } from "@/lib/dateUtils";

// react-day-picker (the Calendar's dependency) is sizeable and only ever
// renders inside the tap-to-open Popover below — defer its chunk until a
// date picker is actually opened.
const Calendar = lazy(() =>
  import("@/components/ui/calendar").then((m) => ({ default: m.Calendar })),
);
const DateWheelPicker = lazy(() =>
  import("@/components/DateWheelPicker").then((m) => ({ default: m.DateWheelPicker })),
);

interface DatePickerFieldProps {
  /** ISO date string `YYYY-MM-DD` (matches existing form state) */
  value: string;
  onChange: (value: string) => void;
  /** ISO date string `YYYY-MM-DD` — earliest selectable day. Defaults to today. */
  min?: string;
  /**
   * ISO date string `YYYY-MM-DD` — latest selectable day. When set, the
   * caption switches to bounded month/year dropdowns (so a date that may be
   * decades from "today", like a birthday, is reachable without paging the
   * calendar one month at a time) and the popover opens at this month.
   */
  max?: string;
  /** `YYYY-MM-DD`: where the wheel starts, or the month the calendar opens on, when no date is chosen
   *  (SHO-210: a shop whose first open day is next month opens there, not on a month of greyed days). */
  openAt?: string;
  placeholder?: string;
  id?: string;
  className?: string;
  /** Forwarded to the trigger button so a field error (e.g. Signup's
   *  `dob-error`) is announced with the control, not just painted near it. */
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  /**
   * Swap the calendar grid for month/day/year scroll wheels. Opt-in: a grid
   * is right for "which day next week", a wheel is right for a birthday,
   * where the year is the field you actually have to travel in.
   */
  wheel?: boolean;
  /**
   * Swap the trailing calendar glyph for a checkmark once a date is chosen —
   * matches the check-on-valid affordance the surrounding fields already use
   * (e.g. Signup's first/last name/phone). Opt-in: a scheduling picker
   * (job date, dispute deadline) shouldn't read as "done" just because a
   * date is picked, so this defaults to off everywhere else.
   */
  showCompleteCheck?: boolean;
  /**
   * Draw the month calendar always open, filling its column, instead of a
   * pill that pops it over the fields below (owner, 2026-10-08, Post a Job:
   * "leave the calendar popped out same size as the start time box"). The
   * calendar's own selected day is the read-out; `id` lands on its card.
   */
  inline?: boolean;
  /** With `inline`: the id of the visible label naming the calendar. */
  labelledBy?: string;
  /**
   * Extra days that cannot be picked (`YYYY-MM-DD` in, true = greyed out),
   * on top of `min`/`max`: e.g. a shop's closed weekdays and full days.
   * Unlike `max` it does not switch the caption to dropdowns.
   */
  isDateDisabled?: (iso: string) => boolean;
}

/** Day cells spread across the column (seven equal tracks) instead of the
 *  popover's fixed 44px grid, so an inline calendar fills its card. */
const INLINE_GRID = {
  months: "w-full",
  month: "w-full space-y-4",
  weekdays: "grid grid-cols-7",
  weekday: "rounded-md text-center font-sans uppercase text-ds-10 tracking-[0.18em] text-[hsl(var(--accent-ink)/0.9)]",
  week: "grid grid-cols-7 w-full mt-2",
  day: "h-11 flex items-center justify-center text-center text-sm p-0 relative focus-within:relative focus-within:z-20",
};

const toLocalIso = (d: Date) =>
  // Local YYYY-MM-DD (NEVER toISOString → UTC drift)
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * iOS-style date input. Renders a tappable pill that opens a calendar
 * popover. Keeps the form state as `YYYY-MM-DD` so existing validation,
 * Stripe payloads, and Supabase columns continue to work unchanged.
 */
export function DatePickerField({
  value,
  onChange,
  min,
  max,
  openAt,
  placeholder = "Select a date",
  id,
  className,
  wheel = false,
  showCompleteCheck = false,
  inline = false,
  labelledBy,
  isDateDisabled,
  "aria-describedby": ariaDescribedby,
  "aria-invalid": ariaInvalid,
}: DatePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseLocalDate(value) : undefined;
  const minDate = min ? parseLocalDate(min) : new Date();
  // Strip time so today is selectable
  minDate.setHours(0, 0, 0, 0);
  const maxDate = max ? parseLocalDate(max) : undefined;
  maxDate?.setHours(0, 0, 0, 0);

  // Weekday is shown for scheduling ("Thu, June 26" tells you it's a
  // weekday) but is noise on a birthday, where nobody cares which day of
  // the week they were born on.
  const formatted = selected
    ? selected.toLocaleDateString(undefined, {
        ...(wheel ? {} : { weekday: "short" as const }),
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : placeholder;

  if (inline) {
    return (
      <div
        id={id}
        role="group"
        aria-labelledby={labelledBy}
        aria-describedby={ariaDescribedby}
        className={cn("rounded-2xl border border-input glass-field", className)}
      >
        <Suspense fallback={<Skeleton className="h-[22rem] w-full rounded-2xl" aria-hidden />}>
          <Calendar
            mode="single"
            selected={selected}
            onSelect={(d) => d && onChange(toLocalIso(d))}
            disabled={(d) => d < minDate || (maxDate ? d > maxDate : false) || (isDateDisabled ? isDateDisabled(toLocalIso(d)) : false)}
            defaultMonth={selected}
            classNames={INLINE_GRID}
            className="p-3 w-full"
          />
        </Suspense>
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-describedby={ariaDescribedby}
          aria-invalid={ariaInvalid}
          className={cn(
            "flex h-12 w-full items-center justify-between rounded-2xl border border-input glass-field px-4 text-ds-15 text-left ring-offset-background transition-colors",
            // Softer, flush focus ring — the full-strength bark ring reads
            // too bright on the frosted glass fill, so use a half-opacity
            // ring with no offset gap to match the glass-field focus style.
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-0 focus-visible:border-ring/60",
            !selected && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">{formatted}</span>
          {showCompleteCheck && selected ? (
            <Check className="ml-2 h-4 w-4 shrink-0 text-primary" aria-hidden />
          ) : (
            <CalendarIcon className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0 rounded-2xl"
        align="start"
        // Radix Popover content is role="dialog"; without a name a screen
        // reader announces an anonymous dialog on open.
        aria-label="Choose a date"
        sideOffset={8}
        // Radix focuses the first focusable child on open. Inside the wheel
        // that is the topmost month row, and focusing it scrolls the column
        // to the top — so every wheel opened a few rows off its own value.
        onOpenAutoFocus={wheel ? (e) => e.preventDefault() : undefined}
      >
        <Suspense
          fallback={<Skeleton className="h-[19rem] w-[17rem] rounded-2xl" aria-hidden />}
        >
          {wheel && maxDate ? (
            <DateWheelPicker
              value={value}
              onChange={onChange}
              minDate={minDate}
              maxDate={maxDate}
              openAt={openAt ? parseLocalDate(openAt) : undefined}
            />
          ) : (
          <Calendar
            mode="single"
            selected={selected}
            onSelect={(d) => {
              if (!d) return;
              onChange(toLocalIso(d));
              setOpen(false);
            }}
            disabled={(d) => d < minDate || (maxDate ? d > maxDate : false) || (isDateDisabled ? isDateDisabled(toLocalIso(d)) : false)}
            defaultMonth={selected ?? (openAt ? parseLocalDate(openAt) : maxDate)}
            startMonth={maxDate ? minDate : undefined}
            endMonth={maxDate}
            captionLayout={maxDate ? "dropdown" : undefined}
            autoFocus
            className={cn("p-3 pointer-events-auto")}
          />
          )}
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}
