import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

/** How long someone can stop typing before a complete time is saved (they may still be on the minutes). */
export const QUIET_TIME_SAVE_AFTER_MS = 1500;

/**
 * One end of the quiet-hours window: a labelled time input. The shared Input at its standard height (lead decision
 * 10-31 for the shared-control sweep, B44): it was a hand-made 11px pill. Only the width is its own (`w-auto`, the
 * time's natural width), so From and to still sit side by side.
 *
 * SET-03: on a computer the browser reports a full time after the first digit ("1" of 11 is 01:00), and that used to be
 * saved at once and lock the box: typing 11 PM saved 1 PM. What is typed stays here now, and is saved when the person
 * leaves the box or stops for a moment. An empty time is never saved; leaving the box empty brings the saved time back.
 */
export function QuietTimeInput({ label, ariaLabel, value, onSave, disabled }: {
  label: string;
  ariaLabel: string;
  value: string;
  onSave: (value: string) => void;
  disabled: boolean;
}) {
  const [typed, setTyped] = useState(value);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<string | null>(null);
  const save = useRef(onSave);
  save.current = onSave;

  // A new saved time (this save landing, or one from another device) shows, unless something typed is still waiting.
  useEffect(() => {
    if (pending.current === null) setTyped(value);
  }, [value]);

  const flush = () => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    pending.current = null;
    if (next) save.current(next);
  };
  // Leaving the page inside the pause still saves what was typed.
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    if (pending.current) save.current(pending.current);
    pending.current = null;
  }, []);

  const type = (next: string) => {
    setTyped(next);
    window.clearTimeout(timer.current);
    pending.current = next === value ? null : next;
    if (pending.current) timer.current = window.setTimeout(flush, QUIET_TIME_SAVE_AFTER_MS);
  };

  return (
    <label className="inline-flex items-center gap-1.5 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
      <span className="font-sans">{label}</span>
      <Input
        type="time"
        value={typed}
        onChange={(e) => type(e.target.value)}
        onBlur={() => { flush(); setTyped((cur) => cur || value); }}
        disabled={disabled}
        aria-label={`${label}: ${ariaLabel}`}
        className="w-auto min-w-0 font-mono tabular-nums"
      />
    </label>
  );
}
