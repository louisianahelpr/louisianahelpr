import * as React from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { plainAmount } from "@/lib/moneyInput";

/**
 * Strips formatting characters ($, whitespace) from a value and reads its
 * comma or point (DSE-15, src/lib/moneyInput.ts: "8,50" is 8.50, "1,000" is
 * 1000). Leaves digits, a single decimal point and a leading minus sign.
 * Callers should still `parseFloat` the result.
 */
function stripFormatting(value: string): string {
  // With a comma the amount is read or refused, never guessed: "0,125" is not $125.
  if (value.includes(",")) return plainAmount(value) ?? "";
  // Remove every char that isn't a digit, decimal, or leading minus.
  const cleaned = value.replace(/[^0-9.-]/g, "");
  // Keep only the first decimal point — `1.2.3` → `1.23`.
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  return (
    cleaned.slice(0, firstDot + 1) +
    cleaned.slice(firstDot + 1).replace(/\./g, "")
  );
}

/**
 * Formats a number as `1,234.50` (en-US, always 2 decimals; the "$" is the field prefix). Returns
 * an empty string for `undefined`, `NaN`, or non-finite inputs so the field
 * shows the placeholder instead of "$NaN".
 */
function formatUsd(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "";
  // NO currency symbol: the field draws its own "$" prefix (the span below),
  // so a "$" here showed as "$ $40.00" on every blurred field (Cowork design
  // audit 2026-10-20, J2). currencyInputOneDollarSign.test.tsx.
  return new Intl.NumberFormat("en-US", {
    style: "decimal",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** The hero field's form: `120` for a whole amount, `120.50` otherwise (the big number reads like a price tag). */
function formatUsdHero(value: number | undefined): string {
  const full = formatUsd(value);
  return full.endsWith(".00") ? full.slice(0, -3) : full;
}

/**
 * Renders the raw editable digits for an in-progress edit — e.g. `1234.5`.
 * Returns an empty string for `undefined` so the placeholder shows on focus.
 */
function toEditableString(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "";
  // Use toString (not toFixed) so the user can keep editing the trailing
  // digit they just typed — `1234.5` stays `1234.5`, not `1234.50`.
  return value.toString();
}

/**
 * Whether two field values are the same amount. Empty, NaN and 0 count as one:
 * callers map "0" to `undefined` (`parseFloat(x) || undefined`), so a typed 0
 * echoes back as undefined and must not be mistaken for an outside change that
 * wipes the "0." the user is half-way through typing.
 */
function sameAmount(a: number | undefined, b: number | undefined): boolean {
  const n = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? 0 : v);
  return n(a) === n(b);
}

interface CurrencyInputProps
  extends Omit<
    React.ComponentProps<"input">,
    "value" | "onChange" | "type" | "defaultValue"
  > {
  /**
   * Current price in dollars. `undefined` shows the placeholder; any number
   * is rendered as `X,XXX.XX` after the "$" prefix when the field is not focused.
   */
  value: number | undefined;
  /**
   * Called whenever the user changes the value. Receives `undefined` when
   * the field is cleared so consumers can distinguish "unset" from `0`.
   */
  onChange: (value: number | undefined) => void;
  /**
   * Optional minimum (in dollars). Values below this are still accepted
   * during typing but get clamped on blur.
   */
  min?: number;
  /**
   * Optional maximum (in dollars). Values above this are still accepted
   * during typing but get clamped on blur.
   */
  max?: number;
  /**
   * The screen's big number (Post a job's budget, audit 11-01 JA-43): the field IS the large centred price,
   * with the "$" drawn the same size beside it and no box, so the screen has one budget control, not a big
   * read-out plus a second small field for the same value.
   */
  hero?: boolean;
}

/**
 * CurrencyInput — a USD-price input that auto-formats on blur.
 *
 * Displays raw editable digits while focused (`1234.5`), then formats to
 * `$1,234.50` (en-US, always 2 decimal places, the `$` drawn once as a prefix, and
 * thousands commas) when the field loses focus. Re-focusing strips the
 * formatting back to plain digits so the value stays editable.
 *
 * Pasting a fully-formatted value like `$1,234.50` works too — the input
 * strips the `$` and commas and parses the underlying number.
 *
 * Visually matches the shadcn `Input` (same border, padding, focus ring) so
 * it drops into existing forms without re-styling.
 */
const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  (
    {
      value,
      onChange,
      onFocus,
      onBlur,
      onPaste,
      min,
      max,
      className,
      placeholder,
      inputMode = "decimal",
      hero = false,
      ...props
    },
    ref,
  ) => {
    // `display` is the string the input shows. It's the source of truth
    // while focused (so partial entries like `12.` work), and is rewritten
    // from the parent `value` prop on blur and when the prop changes
    // externally while not focused.
    const fmt = hero ? formatUsdHero : formatUsd;
    const [display, setDisplay] = React.useState<string>(() =>
      fmt(value),
    );
    const [focused, setFocused] = React.useState(false);
    // The last value this field itself reported. A prop that differs from it
    // came from OUTSIDE (a "Use $55" chip, a preset), not from the keystroke
    // being typed.
    const emitted = React.useRef<number | undefined>(value);
    const emit = (next: number | undefined) => {
      emitted.current = next;
      onChange(next);
    };

    // Sync from the parent when the prop changes externally (controlled
    // mode). While focused, only a value the field did not emit itself is
    // taken: on iOS tapping a "Use $55" chip does not blur the input, so the
    // old focused-only guard kept showing the typed 65 and then wrote 65 back
    // over the 55 on blur (owner, 2026-10-01).
    React.useEffect(() => {
      if (!focused) {
        setDisplay(fmt(value));
      } else if (!sameAmount(value, emitted.current)) {
        setDisplay(toEditableString(value));
      }
      emitted.current = value;
    }, [value, focused]);

    const handleFocus = (event: React.FocusEvent<HTMLInputElement>) => {
      setFocused(true);
      emitted.current = value;
      setDisplay(toEditableString(value));
      onFocus?.(event);
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      setFocused(false);
      const raw = stripFormatting(display);
      if (raw === "" || raw === "-" || raw === ".") {
        setDisplay("");
        emit(undefined);
      } else {
        let parsed = parseFloat(raw);
        if (!Number.isFinite(parsed)) {
          setDisplay("");
          emit(undefined);
        } else {
          if (typeof min === "number" && parsed < min) parsed = min;
          if (typeof max === "number" && parsed > max) parsed = max;
          setDisplay(fmt(parsed));
          emit(parsed);
        }
      }
      onBlur?.(event);
    };

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      // The box keeps a comma while it is typed ("8," on the way to "8,50"); the amount is read from it.
      setDisplay(event.target.value.replace(/[^0-9.,-]/g, ""));
      const next = stripFormatting(event.target.value);
      if (next === "" || next === "-" || next === ".") {
        emit(undefined);
        return;
      }
      const parsed = parseFloat(next);
      emit(Number.isFinite(parsed) ? parsed : undefined);
    };

    const handlePaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
      // Intercept the paste so we can strip `$` and commas before they
      // hit the field — otherwise `$1,234.50` would briefly look invalid
      // and parse as `NaN`.
      const pasted = event.clipboardData.getData("text");
      const stripped = stripFormatting(pasted);
      if (stripped === pasted) {
        onPaste?.(event);
        return;
      }
      event.preventDefault();
      setDisplay(stripped);
      if (stripped === "" || stripped === "-" || stripped === ".") {
        emit(undefined);
      } else {
        const parsed = parseFloat(stripped);
        emit(Number.isFinite(parsed) ? parsed : undefined);
      }
      onPaste?.(event);
    };

    if (hero) {
      return (
        // Deep audit 11-22 #9: text-ds-40 on the wrapper too. On a phone the anti-zoom rule (index.css, pointer: coarse)
        // sets every input to max(16px, 1em), and 1em is the PARENT's size, so the digits fell to 16px beside a 28px "$".
        <div className={cn("flex items-center justify-center gap-0.5 rounded-ds-md px-2 text-ds-40 focus-within:ring-2 focus-within:ring-[hsl(var(--olivewood)/0.35)]", className)}>
          {/* Design audit r2 #2: the "$" is the number's size, muted; the digits are the text colour. */}
          <span aria-hidden="true" className="font-sans text-ds-40 font-bold text-muted-foreground">
            $
          </span>
          <Input
            ref={ref}
            type="text"
            inputMode={inputMode}
            value={display}
            onChange={handleChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onPaste={handlePaste}
            placeholder={placeholder ?? "0"}
            // Sized to its digits (ch) so "$" and the number sit together centred; a 44px-plus tap target.
            // look="bare" (design audit r2 #2): the shared field surface drew a 15px pill around the digits and its
            // text-ds-15 beat this text-ds-40. Bare: no box when idle, the number at the scale's top size; the wrapper rings on focus.
            look="bare"
            style={{ width: `${Math.max(3, (display || placeholder || "0").length) + 0.5}ch` }}
            className="h-auto min-h-[56px] min-w-[3ch] max-w-[9ch] border-0 bg-transparent p-0 text-left font-sans text-ds-40 font-bold tabular-nums text-foreground placeholder:text-muted-foreground"
            {...props}
          />
        </div>
      );
    }

    return (
      <div className={cn("relative", className)}>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ds-15 font-semibold text-[hsl(var(--bark))]"
        >
          $
        </span>
        <Input
          ref={ref}
          // type="text" (not number) so the formatted value (with commas
          // and a leading "$") renders without browser validation pushing
          // it back to a raw number. inputMode="decimal" still gives the
          // mobile numeric keyboard.
          type="text"
          inputMode={inputMode}
          value={focused ? display : display === "" ? "" : display}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPaste={handlePaste}
          placeholder={placeholder ?? "0.00"}
          className="pl-8 tabular-nums"
          {...props}
        />
      </div>
    );
  },
);
CurrencyInput.displayName = "CurrencyInput";

export { CurrencyInput };
